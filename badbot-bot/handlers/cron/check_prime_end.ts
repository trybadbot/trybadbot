import { scheduleJob } from "node-schedule";
import { database } from "../../base/prisma";
import { redis } from "../../base/redis";
import Logger from '@ayanaware/logger';

const logger = Logger.get();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function checkPrimeEnd() {
    try {
        // Distributed lock - only one bot executes
        const lockKey = 'cron:prime_check_lock';
        const lock = await redis.set(lockKey, '1', 'EX', 1800, 'NX');
        if (lock !== 'OK') {
            logger.info('[PRIME CHECK] Another bot handling check, skipping');
            return;
        }

        logger.info('[PRIME CHECK] START - acquired lock');

        const now = new Date();
        const expiredPrimes = await database.prime.findMany({
            where: { end: { lt: now } }
        });

        if (expiredPrimes.length === 0) {
            logger.info('[PRIME CHECK] No expired subscriptions found');
            return;
        }

        logger.info(`[PRIME CHECK] Found ${expiredPrimes.length} expired Prime subscriptions`);

        for (const prime of expiredPrimes) {
            try {
                await database.prime.delete({ where: { id: prime.id } });
                logger.info(`[PRIME CHECK] Deleted expired Prime ID: ${prime.id}, User: ${prime.user}`);
            } catch (err) {
                logger.error(`[checkPrimeEnd] Prime ID: ${prime.id} - Error: ${err instanceof Error ? err.message : String(err)}`);
            }
            await sleep(1000);
        }

        logger.info(`[PRIME CHECK] COMPLETED - processed ${expiredPrimes.length} expired subscriptions`);
    } catch (err) {
        logger.error(`[PRIME CHECK] Critical error: ${err instanceof Error ? err.message : String(err)}`);
    }
}

export default function primeCheckCron() {
    // Run every 12 hours (at 03:30 and 15:30) to balance responsiveness with system stability
    scheduleJob('30 3,15 * * *', () => {
        checkPrimeEnd().catch((err) => {
            logger.error(`[primeCheckCron] Error: ${err instanceof Error ? err.message : String(err)}`);
        });
    });
}
