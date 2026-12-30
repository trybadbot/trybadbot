import { database } from '../../base/prisma';
import { redis } from '../../base/redis';
import { scheduleJob } from 'node-schedule';
import { signPublish } from '../../base/internalSign';
import Logger from '@ayanaware/logger';
import { releasePremium, releasedPremiumData } from '../../base/premium_lifecycle';
import { clearGrace, isInGrace, newPendingBotid, setTokenStatus } from '../../base/premium_state';

const logger = Logger.get();

function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function checkPremiumEnd() {
    try {
        // Distributed lock — cron/index.ts registers this on every premium process, so without it
        // each expiry would be released and torn down by hundreds of processes simultaneously.
        const lockKey = 'cron:premium_check_lock';
        const lock = await redis.set(lockKey, '1', 'EX', 1800, 'NX');
        if (lock !== 'OK') {
            logger.info('[PREMIUM CHECK] Another bot handling check, skipping');
            return;
        }

        logger.info('[PREMIUM CHECK] START - acquired lock');

        const now = new Date();

        // 1. Release expired entitlements. The customer's token is deliberately retained until the
        //    grace deadline so a lapsed-then-renewed subscriber resumes without re-pasting it.
        const expiredBots = await database.premium.findMany({
            where: {
                // n > 2 everywhere in this cron: n=1 is the public bot and n=2 is Prime. They live in
                // this table but are not customer subscriptions, and releasing or purging them takes
                // the fleet offline.
                n: { gt: 2 },
                end: {
                    lt: now,
                    not: null
                }
            }
        });

        for (const expired of expiredBots) {
            try {
                // Release the row FIRST, then signal. The previous order called reconcile() before the
                // release, which had two defects: reconcile() returns true without doing anything when
                // there is no systemd and only logs exec failures on the systemd path, so its result
                // never justified the release; and when the expired row was the lock holder's OWN
                // botnumber it shelled out `systemctl stop premium<self>`, SIGTERMing the process
                // mid-loop and skipping every remaining expired subscription.
                await database.premium.update({
                    where: { n: expired.n },
                    data: releasedPremiumData()
                });
                // Starts the Redis grace marker and resets the status. Both live outside the table.
                await releasePremium(expired.n, expired.serverid);

                // Publish like every other release path does. check_end was the only one that did not,
                // so a lapsed bot on a non-systemd deployment kept its gateway connection and its
                // decrypted token indefinitely while the dashboard showed the subscription as ended.
                // The target process acts on this itself; other premium processes reconcile the unit.
                const subscribers = await redis.publish(
                    "restart_premium",
                    signPublish(JSON.stringify({ botnumber: expired.n }))
                );
                if (subscribers === 0) {
                    logger.error(`[PREMIUM CHECK] Released bot ${expired.n} but restart_premium had 0 subscribers — it may still be running with a live token.`);
                }

                logger.info(`[PREMIUM CHECK] Released bot ${expired.n}; token retained until grace deadline.`);

                await sleep(1000);
            } catch (err) {
                logger.error(`An error occurred while processing bot ${expired.n}: ${err}`);
            }
        }

        // 2. Purge tokens whose grace window has closed. There is no grace_until column, so the
        //    deadline cannot be a query filter: candidates are rows holding a token with no live
        //    entitlement, and Redis decides per row. A missing key means the window has closed —
        //    losing a week of convenience beats retaining a customer credential we promised to delete.
        //    `end: null` is still required so a renewal inside the window can never be purged.
        const candidates = await database.premium.findMany({
            where: { n: { gt: 2 }, end: null, token: { not: null } },
            select: { n: true }
        });

        let purged = 0;
        for (const row of candidates) {
            if (await isInGrace(row.n)) continue;
            await database.premium.update({
                where: { n: row.n },
                data: {
                    token: null,
                    botid: newPendingBotid(),
                    name: null,
                    discriminator: null,
                    enabled_intents: 0
                }
            });
            await clearGrace(row.n);
            await setTokenStatus(row.n, 'pending_token');
            purged++;
        }

        if (purged > 0) {
            logger.info(`[PREMIUM CHECK] Purged stored bot tokens for ${purged} lapsed subscription(s).`);
        }
    } catch (err) {
        logger.error(`[PREMIUM CHECK] ${err}`);
    }
}

export default function premiumCheckCron() {
    // Run every 12 hours (at 03:00 and 15:00) to balance responsiveness with system stability
    scheduleJob('0 3,15 * * *', checkPremiumEnd);
}
