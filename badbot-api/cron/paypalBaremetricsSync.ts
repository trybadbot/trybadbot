import schedule from "node-schedule";
import { Logger } from "../base/logger";
import { redis } from "../base/redis";
import configs from "../configs";
import { runBaremetricsSync, validateSyncCron } from "../services/paypal/baremetrics_sync";

const logger = Logger.get('PaypalBaremetricsSync');
const CRON_RANGE_MAP: Record<string, number> = {
    "0 2 * * *": 1,    // Daily -> 1 day
    "0 2 */2 * *": 2,  // Every other day -> 2 days
    "0 2 * * 0": 7,    // Weekly -> 7 days
    "0 2 1 * *": 30,   // Monthly -> 30 days
};

async function syncPaypalToBaremetrics() {
    const lockKey = 'cron:paypal_baremetrics_sync_lock';
    const lockValue = `${process.pid}:${Date.now()}`;
    
    const lock = await redis.set(lockKey, lockValue, 'EX', 3600, 'NX');
    if (lock !== 'OK') {
        logger.info('Sync already in progress, skipping...');
        return;
    }

    try {
        logger.info('Starting scheduled sync...');

        const cron = configs.paypal_baremetrics_sync_cron;
        const daysToSync = CRON_RANGE_MAP[cron];

        let startDate: string | undefined;
        let endDate: string | undefined;

        if (daysToSync) {
            const now = new Date();
            startDate = new Date(now.getTime() - daysToSync * 24 * 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z/, "Z");
            endDate = now.toISOString().replace(/\.\d{3}Z/, "Z");
            logger.info(`Detected cron "${cron}", syncing past ${daysToSync} day(s): ${startDate} to ${endDate}`);
        }
        
        const stats = await runBaremetricsSync({
            dryRun: false,
            syncPlans: true,
            startDate,
            endDate
        });

        logger.info(`Sync completed: plans=${stats.plans.created} charges=${stats.charges.created} errors=${stats.errors.length}`);

    } catch (err) {
        logger.error(`Fatal error during sync: ${err}`);
    } finally {
      const value = await redis.get(lockKey);
      if (value === lockValue) {
        await redis.del(lockKey);
      }
    }
}


const cronExpression = configs.paypal_baremetrics_sync_cron;
validateSyncCron(cronExpression);

schedule.scheduleJob(cronExpression, syncPaypalToBaremetrics);

logger.info(`Cron scheduled with expression: ${cronExpression}`);
