import { scheduleJob } from 'node-schedule';
import { redis } from '../../base/redis';
import { scanKeys } from '../../base/redis_utils';
import Logger from '@ayanaware/logger';
import { clickhouse } from '../../base/clickhouse';

const logger = Logger.get();

const parseStat = (val: string | undefined) => {
  const n = parseInt(val ?? "0", 10);
  return isNaN(n) ? 0 : n;
};

interface DailyStats {
  messages?: string;
  members?: string;
  joined?: string;
  left?: string;
}


interface StatRecord {
  guild: string;
  date: Date;
  messages: number;
  members: number;
  joined: number;
  left: number;
}

async function insertStatsIntoClickHouse(data: StatRecord[]) {
  try {
    const tableName = 'probot.stats';

    const preparedData = data.map(d => ({
      guild: d.guild,
      record_date: d.date.toISOString().split('T')[0],
      message_count: d.messages,
      member_count: d.members,
      join_count: d.joined,
      left_count: d.left,
    }));

    if (preparedData.length === 0) return;

    await clickhouse.insert({
      table: tableName,
      values: preparedData,
      format: 'JSONEachRow',
    });

    logger.info(`✅ ClickHouse: Inserted ${preparedData.length} records`);
  } catch (err) {
    logger.error(`ClickHouse insert error: ${err}`);
  }
}

export const resetDailyStats = async () => {
  try {
    // Distributed lock - only one bot executes the reset
    const lockKey = 'cron:dailystats_reset_lock';
    const lock = await redis.set(lockKey, '1', 'EX', 600, 'NX');
    if (lock !== 'OK') {
      logger.info('[STATS RESET] Another bot handling reset, skipping');
      return;
    }

    const date = new Date();
    date.setDate(date.getDate() - 1);

    logger.info("[STATS RESET] START - acquired lock");

    let totalProcessed = 0;
    const batchSize = 1000;

    // Non-blocking SCAN to process daily stats keys in batches
    await scanKeys('daily_*', batchSize, async (keys) => {
      // Filter out claimed and dotted keys
      const filteredKeys = keys.filter(
        k => !k.includes('claimed') && !k.includes('.')
      );

      if (filteredKeys.length === 0) return;

      const data: { key: string; stats: DailyStats }[] = [];

      for (const key of filteredKeys) {
        const type = await redis.type(key);
        if (type !== 'hash') {
          logger.warn(`⛔ Skipping key "${key}" - unexpected type: ${type}`);
          continue;
        }
        const stats = await redis.hgetall(key);
        data.push({ key, stats });
      }

      if (data.length === 0) return;

      const dataToInsert = data.map(({ key, stats }) => ({
        guild: key.replace('daily_', ''),
        date,
        messages: parseStat(stats.messages),
        members: parseStat(stats.members),
        joined: parseStat(stats.joined),
        left: parseStat(stats.left),
      }));

      await insertStatsIntoClickHouse(dataToInsert);

      // Use UNLINK for non-blocking delete (batched to avoid stack overflow)
      const keysToDelete = data.map(({ key }) => key);
      const unlinkBatchSize = 500;
      for (let i = 0; i < keysToDelete.length; i += unlinkBatchSize) {
        const batch = keysToDelete.slice(i, i + unlinkBatchSize);
        await redis.unlink(...batch);
      }

      totalProcessed += data.length;
      logger.info(`[STATS RESET] Processed batch: ${data.length} keys (total: ${totalProcessed})`);
    });

    logger.info(`[STATS RESET] COMPLETED successfully - processed ${totalProcessed} keys`);
  } catch (err: any) {
    logger.error("[STATS RESET] Error: " + (err?.stack || err?.message || String(err)));
  }
};

export default async function dailyReset() {
  scheduleJob('20 0 * * *', resetDailyStats);
}
