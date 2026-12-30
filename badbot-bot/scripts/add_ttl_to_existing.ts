/**
 * Migration Script: Add TTL to Existing Redis Keys
 *
 * This script adds TTL to existing day/week/month XP and invite keys
 * that were created before TTL support was added.
 *
 * Run once to migrate existing keys:
 *   npx ts-node scripts/add_ttl_to_existing.ts
 *
 * This is safe to run multiple times - EXPIRE with NX flag only sets
 * TTL if the key doesn't already have one.
 */

import { redis } from '../base/redis';
import { scanKeys, TTL } from '../base/redis_utils';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

interface MigrationStats {
  textXpDay: number;
  textXpWeek: number;
  textXpMonth: number;
  voiceXpDay: number;
  voiceXpWeek: number;
  voiceXpMonth: number;
  invitesDay: number;
  invitesWeek: number;
  invitesMonth: number;
  daily: number;
}

async function addTTLToKeys(pattern: string, ttl: number): Promise<number> {
  let count = 0;

  await scanKeys(pattern, 1000, async (keys) => {
    const pipeline = redis.pipeline();
    for (const key of keys) {
      // Only set TTL if key doesn't already have one (NX flag)
      pipeline.expire(key, ttl, 'NX');
    }
    await pipeline.exec();
    count += keys.length;
  });

  return count;
}

async function migrate(): Promise<void> {
  logger.info('========================================');
  logger.info('Starting Redis TTL Migration');
  logger.info('========================================');

  const stats: MigrationStats = {
    textXpDay: 0,
    textXpWeek: 0,
    textXpMonth: 0,
    voiceXpDay: 0,
    voiceXpWeek: 0,
    voiceXpMonth: 0,
    invitesDay: 0,
    invitesWeek: 0,
    invitesMonth: 0,
    daily: 0,
  };

  // Text XP keys
  logger.info('Processing text XP day keys...');
  stats.textXpDay = await addTTLToKeys('members_text_xp_day_*', TTL.DAY);
  logger.info(`  -> ${stats.textXpDay} keys processed`);

  logger.info('Processing text XP week keys...');
  stats.textXpWeek = await addTTLToKeys('members_text_xp_week_*', TTL.WEEK);
  logger.info(`  -> ${stats.textXpWeek} keys processed`);

  logger.info('Processing text XP month keys...');
  stats.textXpMonth = await addTTLToKeys('members_text_xp_month_*', TTL.MONTH);
  logger.info(`  -> ${stats.textXpMonth} keys processed`);

  // Voice XP keys
  logger.info('Processing voice XP day keys...');
  stats.voiceXpDay = await addTTLToKeys('members_voice_xp_day_*', TTL.DAY);
  logger.info(`  -> ${stats.voiceXpDay} keys processed`);

  logger.info('Processing voice XP week keys...');
  stats.voiceXpWeek = await addTTLToKeys('members_voice_xp_week_*', TTL.WEEK);
  logger.info(`  -> ${stats.voiceXpWeek} keys processed`);

  logger.info('Processing voice XP month keys...');
  stats.voiceXpMonth = await addTTLToKeys('members_voice_xp_month_*', TTL.MONTH);
  logger.info(`  -> ${stats.voiceXpMonth} keys processed`);

  // Invite keys
  logger.info('Processing invites day keys...');
  stats.invitesDay = await addTTLToKeys('members_invites_day_*', TTL.DAY);
  logger.info(`  -> ${stats.invitesDay} keys processed`);

  logger.info('Processing invites week keys...');
  stats.invitesWeek = await addTTLToKeys('members_invites_week_*', TTL.WEEK);
  logger.info(`  -> ${stats.invitesWeek} keys processed`);

  logger.info('Processing invites month keys...');
  stats.invitesMonth = await addTTLToKeys('members_invites_month_*', TTL.MONTH);
  logger.info(`  -> ${stats.invitesMonth} keys processed`);

  // Daily stats keys (excluding claimed and other special keys)
  logger.info('Processing daily stats keys...');
  let dailyCount = 0;
  await scanKeys('daily_*', 1000, async (keys) => {
    // Filter out special keys
    const filteredKeys = keys.filter(
      k => !k.includes('claimed') && !k.includes('.')
    );

    if (filteredKeys.length > 0) {
      const pipeline = redis.pipeline();
      for (const key of filteredKeys) {
        pipeline.expire(key, TTL.DAILY_STATS, 'NX');
      }
      await pipeline.exec();
      dailyCount += filteredKeys.length;
    }
  });
  stats.daily = dailyCount;
  logger.info(`  -> ${stats.daily} keys processed`);

  // Summary
  const total = Object.values(stats).reduce((a, b) => a + b, 0);

  logger.info('========================================');
  logger.info('Migration Complete!');
  logger.info('========================================');
  logger.info(`Total keys processed: ${total}`);
  logger.info('');
  logger.info('Breakdown:');
  logger.info(`  Text XP (day/week/month): ${stats.textXpDay}/${stats.textXpWeek}/${stats.textXpMonth}`);
  logger.info(`  Voice XP (day/week/month): ${stats.voiceXpDay}/${stats.voiceXpWeek}/${stats.voiceXpMonth}`);
  logger.info(`  Invites (day/week/month): ${stats.invitesDay}/${stats.invitesWeek}/${stats.invitesMonth}`);
  logger.info(`  Daily stats: ${stats.daily}`);
  logger.info('');
  logger.info('Note: Keys that already had TTL were skipped (NX flag).');
  logger.info('This script is safe to run multiple times.');
}

// Run migration
migrate()
  .then(() => {
    logger.info('Migration script finished successfully.');
    process.exit(0);
  })
  .catch((err) => {
    logger.error('Migration failed:', err);
    process.exit(1);
  });
