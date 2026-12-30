const schedule = require('node-schedule');
const { redis } = require('../../base/redis');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

const LOCK_KEY = 'reset_ping_lock';
const LOCK_TTL = 60; // 60 seconds lock duration

async function acquireLock() {
    // SET NX (only if not exists) with TTL - atomic operation
    const result = await redis.set(LOCK_KEY, global.botnumber, 'EX', LOCK_TTL, 'NX');
    return result === 'OK';
}

async function performReset(resetType) {
    const hasLock = await acquireLock();
    if (!hasLock) {
        logger.info(`[PING RESET] Another bot is handling ${resetType} reset`);
        return;
    }

    try {
        const count = await redis.zcard('ping');
        logger.info(`[PING RESET] Bot #${global.botnumber} performing ${resetType} reset. Entries: ${count}`);

        await redis.unlink('ping');

        logger.info(`[PING RESET] Successfully reset ping counter`);
    } catch (err) {
        logger.error(`[PING RESET] Failed: ${err}`);
    }
}

module.exports = async () => {
    // Daily reset at midnight UTC - ALL bots attempt, only one wins the lock
    schedule.scheduleJob('3 0 * * *', () => performReset('daily'));
};
