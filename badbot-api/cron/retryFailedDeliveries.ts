import schedule from 'node-schedule';
import { redis } from '../base/redis';
import { payOrderStripe, payOrderPaypal } from '../_utils/subscriptions';
import { sendAlert, AlertColors, processAlertQueue } from '../_utils/alerts';
import { Logger } from '../base/logger';

const logger = Logger.get('RetryDeliveries');
const LOCK_KEY = 'retry_failed_deliveries_lock';
const MAX_RETRIES = 10;
const STALE_THRESHOLD_MS = 24 * 60 * 60 * 1000; // 24 hours
const QUEUE_ALERT_THRESHOLD = 100; // Alert if queue exceeds this size
const MAX_BATCH_SIZE = 50; // Max items per run (scales with queue size)
const MIN_BATCH_SIZE = 10; // Min items per run

interface FailedDelivery {
    userId: string;
    itemId: string;
    subscriptionId: string;
    reason: string;
    timestamp: number;
    provider: 'stripe' | 'paypal';
    recurring?: any;
    oldSubId?: string | null;
    oldBotNumber?: number | null;
    startDate?: string;
    retryCount?: number;  // Track retry attempts
}

/**
 * Safely release lock only if we own it
 */
async function releaseLock(lockKey: string, lockValue: string): Promise<void> {
    const releaseScript = `
        if redis.call("get", KEYS[1]) == ARGV[1] then
            return redis.call("del", KEYS[1])
        else
            return 0
        end
    `;
    await redis.eval(releaseScript, 1, lockKey, lockValue);
}

async function retryFailedDeliveries() {
    // Acquire distributed lock with unique value for ownership verification
    const lockValue = `${process.pid}:${Date.now()}`;
    const lock = await redis.set(LOCK_KEY, lockValue, 'EX', 300, 'NX');
    if (lock !== 'OK') {
        logger.info('Another worker is handling retries');
        return;
    }

    try {
        // First, process any queued alerts
        await processAlertQueue();

        // Check queue size and alert if growing too large
        const queueLength = await redis.llen('failed_deliveries');

        if (queueLength === 0) {
            return;
        }

        // Alert if queue is backing up
        if (queueLength > QUEUE_ALERT_THRESHOLD) {
            await sendAlert({
                title: 'WARNING: Failed Delivery Queue Growing',
                description: `Queue has ${queueLength} items - check for systemic issues`,
                color: AlertColors.WARNING,
                fields: [
                    { name: 'Queue Size', value: String(queueLength), inline: true },
                    { name: 'Threshold', value: String(QUEUE_ALERT_THRESHOLD), inline: true }
                ]
            });
        }

        // Dynamic batch size based on queue length (process more when backlogged)
        const batchSize = Math.min(MAX_BATCH_SIZE, Math.max(MIN_BATCH_SIZE, Math.floor(queueLength / 10)));

        // Get items to process
        const failed = await redis.lrange('failed_deliveries', 0, batchSize - 1);

        logger.info(`Processing ${failed.length}/${queueLength} failed deliveries`);

        for (const item of failed) {
            const delivery: FailedDelivery = JSON.parse(item);
            const retryCount = delivery.retryCount || 0;
            const age = Date.now() - delivery.timestamp;

            // Check if item is too old or has exceeded max retries
            if (retryCount >= MAX_RETRIES || age > STALE_THRESHOLD_MS) {
                await redis.lrem('failed_deliveries', 1, item);
                await sendAlert({
                    title: 'Delivery Abandoned',
                    description: `Failed delivery removed after ${retryCount} retries or ${Math.round(age / 3600000)}h`,
                    color: AlertColors.WARNING,
                    fields: [
                        { name: 'User', value: delivery.userId, inline: true },
                        { name: 'Item', value: delivery.itemId, inline: true },
                        { name: 'Reason', value: delivery.reason, inline: false },
                        { name: 'Retries', value: String(retryCount), inline: true }
                    ]
                });
                logger.info(`Abandoned delivery for ${delivery.userId} after ${retryCount} retries`);
                continue;
            }

            // Attempt redelivery
            try {
                let result: any;

                if (delivery.provider === 'stripe') {
                    result = await payOrderStripe(
                        delivery.userId,
                        delivery.itemId as any,
                        delivery.recurring,
                        delivery.subscriptionId,
                        delivery.oldSubId,
                        delivery.oldBotNumber
                    );
                } else {
                    result = await payOrderPaypal(
                        delivery.userId,
                        delivery.itemId as any,
                        delivery.recurring,
                        delivery.subscriptionId,
                        delivery.startDate ? new Date(delivery.startDate) : new Date(),
                        delivery.oldSubId,
                        delivery.oldBotNumber
                    );
                }

                if (result === true) {
                    // Success - remove from queue
                    await redis.lrem('failed_deliveries', 1, item);
                    await sendAlert({
                        title: 'Retry Successful',
                        description: `Redelivered ${delivery.itemId} to ${delivery.userId}`,
                        color: AlertColors.SUCCESS,
                        fields: [
                            { name: 'Provider', value: delivery.provider, inline: true },
                            { name: 'Original Failure', value: delivery.reason, inline: false },
                            { name: 'Retry Attempt', value: String(retryCount + 1), inline: true }
                        ]
                    });
                    logger.info(`Successfully redelivered ${delivery.itemId} to ${delivery.userId}`);
                } else {
                    // Failed - increment retry count and re-queue atomically
                    const updatedDelivery = { ...delivery, retryCount: retryCount + 1 };
                    await redis.multi()
                        .lrem('failed_deliveries', 1, item)
                        .rpush('failed_deliveries', JSON.stringify(updatedDelivery))
                        .exec();
                    logger.info(`Retry ${retryCount + 1}/${MAX_RETRIES} for ${delivery.userId}: ${JSON.stringify(result)}`);
                }
            } catch (err) {
                // Error - increment retry count and re-queue atomically
                const updatedDelivery = { ...delivery, retryCount: retryCount + 1 };
                await redis.multi()
                    .lrem('failed_deliveries', 1, item)
                    .rpush('failed_deliveries', JSON.stringify(updatedDelivery))
                    .exec();
                logger.error(`Error retry ${retryCount + 1}/${MAX_RETRIES} for ${delivery.userId}: ${err}`);
            }

            // Small delay between retries
            await new Promise(resolve => setTimeout(resolve, 1000));
        }
    } catch (err) {
        logger.error(`Job error: ${err}`);
    } finally {
        // Release lock only if we still own it
        await releaseLock(LOCK_KEY, lockValue);
    }
}

// Run every 15 minutes
schedule.scheduleJob('*/15 * * * *', () => {
    logger.info('Starting retry job');
    retryFailedDeliveries();
});

logger.info('Cron job scheduled (every 15 minutes)');
