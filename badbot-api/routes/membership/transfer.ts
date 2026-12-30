import { Router } from 'express';
import { randomUUID } from 'crypto';
import { redis } from '../../base/redis';
import { sendEmail } from '../../_utils/emails';
import { generate } from '../../_utils/utils';
import { generateTransferHtml } from '../../_utils/generate_email';
import moment from 'moment';
import { User } from '@prisma/client';
import { prisma } from '../../base/prisma';
import { percentOfFloor } from '../../_utils/creditsLedger';

const TransferAccount = Router();

// ── Constants ─────────────────────────────────────────────────────────────────

const LOCK_TTL_S       = 30;      // initial + refreshed lock TTL (seconds)
const HEARTBEAT_MS     = 8_000;   // must be well under LOCK_TTL_S * 1000
const ALLOWED_TIERS: readonly number[] = [1002, 1003];

// ── Validation ────────────────────────────────────────────────────────────────

const SNOWFLAKE_RE = /^\d{17,19}$/;
const OTP_CODE_RE  = /^[A-Za-z0-9]{6}$/;
const EMAIL_RE     = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{1,63}$/;

const validSnowflake = (v: unknown): v is string => typeof v === 'string' && SNOWFLAKE_RE.test(v);
const validCode      = (v: unknown): v is string => typeof v === 'string' && OTP_CODE_RE.test(v);
const validEmail     = (v: unknown): v is string => typeof v === 'string' && EMAIL_RE.test(v);

// Strip to safe chars for use in Redis key suffixes
const safeIp = (ip: string | undefined) => (ip || 'unknown').replace(/[^a-zA-Z0-9.:_-]/g, '');

// ── Lua scripts ───────────────────────────────────────────────────────────────

// Atomic INCR + TTL — no TTL-less key if process crashes between INCR and EXPIRE.
const ATOMIC_INCR_WITH_TTL = `
  local v = redis.call("incr", KEYS[1])
  if v == 1 then redis.call("expire", KEYS[1], ARGV[1]) end
  return v
`;

// Extends a lock only if our token still matches — prevents re-extending after expiry.
const EXTEND_LOCK_LUA = `
  if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("expire", KEYS[1], ARGV[2])
  else
    return 0
  end
`;

// Releases a lock only if our token still matches — prevents releasing another caller's lock.
const RELEASE_LOCK_LUA = `
  if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
  else
    return 0
  end
`;

// ── Helpers ───────────────────────────────────────────────────────────────────

// Refreshes both lock TTLs every HEARTBEAT_MS so a slow DB transaction
// cannot cause the lock to expire mid-operation.
function startLockHeartbeat(keys: string[], tokens: string[]): NodeJS.Timeout {
    return setInterval(async () => {
        try {
            const results = await Promise.all(
                keys.map((key, i) => redis.eval(EXTEND_LOCK_LUA, 1, key, tokens[i], LOCK_TTL_S))
            );
            if (results.some(r => r === 0)) {
                console.error('CRITICAL: transfer lock lost during active operation', { keys });
            }
        } catch (err) {
            console.error('CRITICAL: transfer lock heartbeat error', err);
        }
    }, HEARTBEAT_MS);
}

async function isRateLimited(key: string, max: number, windowSec: number): Promise<boolean> {
    const count = Number(await redis.eval(ATOMIC_INCR_WITH_TTL, 1, key, windowSec));
    return count > max;
}

// ── Routes ────────────────────────────────────────────────────────────────────

TransferAccount.post('/email-verify', async (req, res) => {
    const { oldId, email } = req.body;
    const newUser: User = res.locals.membership;

    if (!validSnowflake(oldId) || !validEmail(email)) {
        return res.status(400).json({ error: true, message: "Invalid input" });
    }

    if (!ALLOWED_TIERS.includes(newUser.membership_tier!)) {
        return res.status(403).json({ error: true, message: "Tier not allowed" });
    }

    // IP limit: 10 requests/hour — throttles bulk enumeration attempts
    if (await isRateLimited(`transfer_email_ip_${safeIp(req.ip)}`, 10, 3600)) {
        return res.status(429).json({ error: true, message: "Ratelimited" });
    }

    const oldUser = await prisma.user.findUnique({ where: { id: oldId } });
    if (!oldUser) {
        return res.status(401).json({ error: true, message: "old user not found" });
    }

    if (oldUser.id === newUser.id) {
        return res.status(403).json({ error: true, message: "old user id can't be as new user id" });
    }

    // Fake success — prevents confirming whether an email belongs to an account
    if (oldUser.email?.toLowerCase() !== email?.toLowerCase()) {
        return res.status(200).json({ error: false, message: "An activation email has been sent..." });
    }

    if (oldUser.moved) {
        return res.status(403).json({ error: true, message: "old user already moved" });
    }
    if (newUser.moved_date && moment().diff(moment(newUser.moved_date), 'days') < 30) {
        return res.status(403).json({ error: true, message: "1 transfer per month allowed" });
    }
    if (oldUser.blacklist) {
        return res.status(403).json({ error: true, message: "old user blacklisted" });
    }

    // Per-user email limit: 3/day
    const emailRateKey = `transfer_email_count_${newUser.id}`;
    const emailCount = Number(await redis.eval(ATOMIC_INCR_WITH_TTL, 1, emailRateKey, 86400));
    if (emailCount > 3) {
        return res.status(403).json({ error: true, message: "You've reached sending emails per day" });
    }

    const randomId = generate(6);
    // Bind OTP to BOTH users — a code issued for (old, new) cannot be replayed
    // by a different authenticated account even if the code leaks.
    await redis.set(`transfercode_${oldUser.id}_${newUser.id}`, randomId, 'EX', 900);

    try {
        await sendEmail(oldUser.email, {
            subject: "Transfer Account Confirmation Code",
            text: `Transfer account confirmation code: ${randomId}`,
            html: generateTransferHtml(oldUser, newUser, randomId)
        });
    } catch (err) {
        await redis.decr(emailRateKey);
        console.error('Transfer email send error:', err);
    }

    return res.json({ error: false, message: "An activation email has been sent..." });
});

TransferAccount.post('/check-code', async (req, res) => {
    // `userId` here is the SOURCE (old) account supplied by the client.
    // The DESTINATION (new) account is always the authenticated session user —
    // never trust an arbitrary userId for the requester's identity.
    const { userId, code } = req.body;
    const newUser: User = res.locals.membership;

    if (!validSnowflake(userId) || !validCode(code)) {
        return res.status(400).json({ error: true, message: "Invalid input" });
    }

    // IP limit: 20 requests/15 min — prevents cycling user IDs to bypass per-user OTP limits
    if (await isRateLimited(`transfer_otp_ip_${safeIp(req.ip)}`, 20, 900)) {
        return res.status(429).json({ error: true, message: "Ratelimited" });
    }

    // Rate-limit on the AUTHENTICATED user (newUser), not the attacker-controlled body param.
    // Previously keyed on `userId` (= oldId from body), which could be cycled to
    // reset the attempt counter for every new source account tried.
    const otpCount = Number(await redis.eval(ATOMIC_INCR_WITH_TTL, 1, `transfer_otp_${newUser.id}`, 900));
    if (otpCount >= 10) {
        console.warn('[TRANSFER] /check-code rate limit hit', { newUserId: newUser.id, oldId: userId });
        return res.status(429).json({ error: true, message: "Ratelimited" });
    }

    // Validate OTP is bound to THIS session: key encodes both source AND destination.
    // A code issued for (oldId, someOtherNewUser) will not match here.
    const session = await redis.get(`transfercode_${userId}_${newUser.id}`);
    if (!session || code !== session) {
        console.warn('[TRANSFER] OTP mismatch in /check-code', { oldId: userId, newUserId: newUser.id });
        return res.status(403).json({ error: true, message: "forbidden" });
    }

    // Select only what the client needs to confirm identity — no avatar or sensitive fields
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { name: true, discriminator: true }
    });
    if (!user) return res.status(404).json({ error: true, message: "user not found" });

    return res.json({
        error: false,
        user: { name: user.name, discriminator: String(user.discriminator).padStart(4, "0") }
    });
});

TransferAccount.post('/account-transfer', async (req, res) => {
    const newUser: User = res.locals.membership;
    const { oldId, code } = req.body;

    if (!validSnowflake(oldId) || !validCode(code)) {
        return res.status(400).json({ error: true, message: "Invalid input" });
    }

    if (oldId === newUser.id) {
        return res.status(403).json({ error: true, message: "Cannot transfer to the same account" });
    }

    // IP limit: 10 requests/15 min
    if (await isRateLimited(`transfer_account_ip_${safeIp(req.ip)}`, 10, 900)) {
        return res.status(429).json({ error: true, message: "Ratelimited" });
    }

    // Re-validate tier — may have changed since /email-verify
    if (!ALLOWED_TIERS.includes(newUser.membership_tier!)) {
        return res.status(403).json({ error: true, message: "Tier not allowed" });
    }

    const oldUser = await prisma.user.findUnique({ where: { id: oldId } });
    if (!oldUser) return res.status(404).json({ error: true, message: "old user not found" });

    if (oldUser.blacklist) {
        return res.status(403).json({ error: true, message: "old user blacklisted" });
    }

    // GETDEL atomically validates and consumes the code in one round-trip,
    // closing the GET→DEL race where concurrent requests could both read the
    // code before either deletes it.
    //
    // Key includes newUser.id — guarantees the OTP was generated for THIS requester.
    // A code obtained by a different authenticated user cannot be used here.
    const codeKey = `transfercode_${oldUser.id}_${newUser.id}`;
    const storedCode = await redis.getdel(codeKey);
    if (!storedCode || code !== storedCode) {
        console.warn('[TRANSFER] OTP mismatch or wrong owner in /account-transfer', {
            oldId: oldUser.id, newUserId: newUser.id
        });
        return res.status(403).json({ error: true, message: "forbidden" });
    }

    // Dual lock: source lock prevents two destinations racing for the same account;
    // destination lock prevents duplicate in-flight requests from the same user.
    // Acquired in lexicographic order to prevent deadlocks.
    const srcLockKey = `lock_transfer_src_${oldUser.id}`;
    const dstLockKey = `lock_transfer_dst_${newUser.id}`;
    const srcToken   = randomUUID();
    const dstToken   = randomUUID();

    const [firstKey, firstToken, secondKey, secondToken] =
        srcLockKey < dstLockKey
            ? [srcLockKey, srcToken, dstLockKey, dstToken]
            : [dstLockKey, dstToken, srcLockKey, srcToken];

    const firstLock = await redis.set(firstKey, firstToken, "EX", LOCK_TTL_S, "NX");
    if (!firstLock) {
        return res.status(409).json({ error: true, message: "Transfer already in progress" });
    }

    const secondLock = await redis.set(secondKey, secondToken, "EX", LOCK_TTL_S, "NX");
    if (!secondLock) {
        await redis.eval(RELEASE_LOCK_LUA, 1, firstKey, firstToken);
        return res.status(409).json({ error: true, message: "Transfer already in progress" });
    }

    // Heartbeat refreshes both lock TTLs every HEARTBEAT_MS while the DB
    // transaction runs, so the lock cannot expire mid-operation.
    const heartbeat = startLockHeartbeat([srcLockKey, dstLockKey], [srcToken, dstToken]);

    try {
        await prisma.$transaction(async (db) => {
            const freshOld = await db.user.findUnique({ where: { id: oldUser.id } });
            if (!freshOld) throw new Error("ALREADY_MOVED");

            const freshNew = await db.user.findUnique({ where: { id: newUser.id } });
            if (!freshNew) throw new Error("NEW_USER_NOT_FOUND");

            // Re-check inside transaction — prevents the exploit where multiple codes
            // are obtained before any transfer commits.
            if (freshNew.moved_date && moment().diff(moment(freshNew.moved_date), 'days') < 30) {
                throw new Error("COOLDOWN");
            }

            // WHERE moved=0 is the final DB-level idempotency guard.
            const updated = await db.user.updateMany({
                where: { id: oldUser.id, moved: 0 },
                data: { credits: 0, rep: 0, name: "moved", moved: 1, balance: 0 }
            });

            if (updated.count === 0) throw new Error("ALREADY_MOVED");

            // 95% of the moved balance, rounded down, computed exactly (see percentOfFloor).
            const movedCredits = percentOfFloor(Number(freshOld.credits), 95);

            await db.user.update({
                where: { id: newUser.id },
                data: {
                    credits: { increment: movedCredits },
                    balance: { increment: freshOld.balance || 0 },
                    ...(freshOld.rep > freshNew.rep && { rep: freshOld.rep }),
                    moved_to: 1,
                    moved_date: new Date(),
                }
            });

            // Transfer active premium/prime subscriptions so they survive the move
            await db.premium.updateMany({
                where: { billing: freshOld.id },
                data: { billing: freshNew.id }
            });
            await db.prime.updateMany({
                where: { user: freshOld.id },
                data: { user: freshNew.id }
            });

            // Audit log for the credits transfer
            await db.transactions.create({
                data: {
                    from: freshOld.id,
                    to: freshNew.id,
                    credits: movedCredits,
                    to_balance: Number(freshNew.credits) + movedCredits,
                    time: new Date(),
                    reason: `Credits transfer from ${freshOld.name}`,
                    balance: freshOld.credits
                }
            });
        });

        // MULTI/EXEC makes the XP transfer atomic — a crash between separate ops
        // would cause permanent XP loss. Scores are read post-transaction to avoid stale values.
        try {
            const [oldScoreRaw, newScoreRaw] = await Promise.all([
                redis.zscore('users_text_xp', oldUser.id),
                redis.zscore('users_text_xp', newUser.id),
            ]);
            const freshOldScore = Number(oldScoreRaw || 0);
            const freshNewScore = Number(newScoreRaw || 0);

            if (freshOldScore > freshNewScore) {
                const xpToTransfer = Math.floor(freshOldScore - (freshOldScore * 0.05));
                await redis.multi()
                    .zrem('users_text_xp', oldUser.id)
                    .zrem('users_text_xp', newUser.id)
                    .zadd('users_text_xp', xpToTransfer, newUser.id)
                    .exec();
            }
        } catch (xpErr) {
            // Non-critical: DB transfer already committed. Log for manual reconciliation.
            console.error('XP transfer error after successful DB transfer:', xpErr);
        }

    } catch (err: any) {
        if (err.message === "ALREADY_MOVED") {
            return res.status(409).json({ error: true, message: "Account has already been transferred" });
        }
        if (err.message === "COOLDOWN") {
            return res.status(403).json({ error: true, message: "1 transfer per month allowed" });
        }
        if (err.message === "NEW_USER_NOT_FOUND") {
            return res.status(404).json({ error: true, message: "Destination user not found" });
        }
        console.error(err);
        return res.status(500).json({ error: true, message: "Error while transfer account" });
    } finally {
        // Stop heartbeat before releasing locks — prevents a final tick from
        // extending a lock we are about to delete.
        clearInterval(heartbeat);
        await Promise.all([
            redis.eval(RELEASE_LOCK_LUA, 1, srcLockKey, srcToken),
            redis.eval(RELEASE_LOCK_LUA, 1, dstLockKey, dstToken),
        ]);
    }

    return res.json({ error: false, message: "account transferred" });
});

export default TransferAccount;
