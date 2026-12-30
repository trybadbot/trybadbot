// Key rotation (staged 2026-08-18): re-encrypt every Tier-2 token from the OLD key to the
// NEW key. Self-contained crypto (explicit keys) so it works regardless of which key the
// app's config currently resolves.
//
//   NEW key = PREMIUM_TOKEN_KEY from .env (set it to the new value BEFORE running this).
//   OLD key = the legacy fallback baked in below, override with OLD_TOKEN_KEY=... if needed.
//
// Per row (n > 2, token not null):
//   decrypts with NEW  -> skip (already rotated, or linked after the API deploy)
//   decrypts with OLD  -> re-encrypt with NEW (roundtrip-verified before writing)
//   decrypts with neither -> reported, left untouched
// Dry-run by default; --apply to write. Idempotent. Never prints a token or key.
//
// Usage (from /home/probot/probot-bot, AFTER updating .env):
//   node scripts/rotate_token_key.js           # dry run
//   node scripts/rotate_token_key.js --apply
const { createCipheriv, createDecipheriv, createHash, randomBytes } = require('crypto');
require('dotenv').config();
const { database } = require('../dist/base/prisma');

const DEFAULT_OLD_KEY = '****'; // legacy committed fallback // Removed to protect BadBot's feelings. ❤️

function deriveKey(raw) {
    if (!raw) throw new Error('empty key material');
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
    return createHash('sha256').update(raw, 'utf8').digest();
}

function encryptWith(key, plain) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

function decryptWith(key, stored) {
    const parts = (stored ?? '').split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('unrecognised envelope');
    const [, iv, tag, ct] = parts;
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}

(async () => {
    const apply = process.argv.includes('--apply');

    const newRaw = process.env.PREMIUM_TOKEN_KEY;
    if (!newRaw) {
        console.error('ABORT: PREMIUM_TOKEN_KEY is not set in .env — set the NEW key first.');
        process.exit(1);
    }
    if (!/^[0-9a-fA-F]{64}$/.test(newRaw)) {
        console.error('ABORT: PREMIUM_TOKEN_KEY is not 64 hex chars — generate with `openssl rand -hex 32`.');
        process.exit(1);
    }
    const oldRaw = process.env.OLD_TOKEN_KEY || DEFAULT_OLD_KEY;
    if (oldRaw === newRaw) {
        console.error('ABORT: OLD and NEW keys are identical.');
        process.exit(1);
    }
    const NEW = deriveKey(newRaw);
    const OLD = deriveKey(oldRaw);

    const rows = await database.premium.findMany({
        where: { n: { gt: 2 }, token: { not: null } },
        select: { n: true, token: true },
        orderBy: { n: 'asc' },
    });
    console.log(`token rows (n>2): ${rows.length}`);

    let alreadyNew = 0, rotated = 0, failed = 0, plain = 0;
    const failedNs = [];
    for (const row of rows) {
        if (!row.token.startsWith('v1:')) { plain++; failedNs.push(row.n); continue; }
        try { decryptWith(NEW, row.token); alreadyNew++; continue; } catch { /* not new-key */ }
        let secret;
        try { secret = decryptWith(OLD, row.token); } catch {
            failed++; failedNs.push(row.n);
            console.error(`premium#${row.n}: decrypts with NEITHER key — left untouched`);
            continue;
        }
        const envelope = encryptWith(NEW, secret);
        if (decryptWith(NEW, envelope) !== secret) { failed++; failedNs.push(row.n); console.error(`premium#${row.n}: roundtrip mismatch`); continue; }
        if (apply) await database.premium.update({ where: { n: row.n }, data: { token: envelope } });
        rotated++;
    }

    console.log(`${apply ? 'ROTATED' : 'DRY RUN - would rotate'}: ${rotated}, already on new key: ${alreadyNew}, plaintext(!): ${plain}, failed: ${failed}`);
    if (failedNs.length) console.log(`needs attention: ${failedNs.join(',')}`);

    if (apply) {
        const check = await database.premium.findMany({ where: { n: { gt: 2 }, token: { not: null } }, select: { n: true, token: true } });
        let bad = 0;
        for (const row of check) { try { decryptWith(NEW, row.token); } catch { bad++; console.error(`premium#${row.n}: POST-CHECK not readable with NEW key`); } }
        console.log(`post-check: rows not readable with NEW key: ${bad} of ${check.length}`);
    }
    process.exit(failed || plain ? 1 : 0);
})();
