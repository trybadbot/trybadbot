import schedule from 'node-schedule';
import { redis } from '../base/redis';
import { sendAlert, AlertColors } from '../_utils/alerts';
import crypto from 'crypto';
import { Logger } from '../base/logger';

const logger = Logger.get('WebhookMonitor');
const LOCK_KEY = 'webhook_monitoring_lock';
const EXPECTED_WEBHOOK_PREFIX = 'expected_webhook:';
const WEBHOOK_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

interface ExpectedWebhook {
    userId: string;
    provider: 'stripe' | 'paypal';
    itemType: string;
    sessionId: string;  // For reference/debugging
    checkoutId: string; // Unique identifier for this checkout
    initiatedAt: number;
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

async function checkStaleWebhooks() {
    const lockValue = `${process.pid}:${Date.now()}`;
    const lock = await redis.set(LOCK_KEY, lockValue, 'EX', 60, 'NX');
    if (lock !== 'OK') return;

    try {
        // Use SCAN instead of KEYS for production safety (O(N) issue)
        const keys: string[] = [];
        let cursor = '0';
        do {
            const result = await redis.scan(cursor, 'MATCH', `${EXPECTED_WEBHOOK_PREFIX}*`, 'COUNT', 100);
            cursor = result[0];
            keys.push(...result[1]);
        } while (cursor !== '0');

        const now = Date.now();
        let staleCount = 0;

        for (const key of keys) {
            const data = await redis.get(key);
            if (!data) continue;

            const expected: ExpectedWebhook = JSON.parse(data);
            const age = now - expected.initiatedAt;

            if (age > WEBHOOK_TIMEOUT_MS) {
                staleCount++;
                // Webhook is stale - alert!
                await sendAlert({
                    title: 'Webhook Not Received',
                    description: `Checkout initiated ${Math.round(age / 60000)} min ago but no webhook received`,
                    color: AlertColors.ERROR,
                    fields: [
                        { name: 'User', value: expected.userId, inline: true },
                        { name: 'Provider', value: expected.provider, inline: true },
                        { name: 'Item', value: expected.itemType, inline: true },
                        { name: 'Checkout ID', value: expected.checkoutId, inline: false }
                    ]
                });
                // Remove the key (alert sent)
                await redis.del(key);
            }
        }

        if (staleCount > 0) {
            logger.info(`Found ${staleCount} stale webhooks`);
        }
    } catch (err) {
        logger.error(`Error scanning for stale webhooks: ${err}`);
    } finally {
        await releaseLock(LOCK_KEY, lockValue);
    }
}

// Run every 2 minutes
schedule.scheduleJob('*/2 * * * *', checkStaleWebhooks);
logger.info('Cron scheduled (every 2 minutes)');

/**
 * Generate a unique checkout ID for tracking
 * This ID will be stored in payment provider metadata and used to match webhook
 */
export function generateCheckoutId(userId: string, itemType: string): string {
    const timestamp = Date.now();
    const random = crypto.randomBytes(4).toString('hex');
    return `${userId.substring(0, 8)}_${itemType}_${timestamp}_${random}`;
}

/**
 * Track expected webhook for monitoring
 * Key format: expected_webhook:{provider}:{checkoutId}
 * Using checkoutId as the unique key prevents collision when same user buys same item twice
 */
export async function trackExpectedWebhook(data: ExpectedWebhook): Promise<void> {
    const key = `${EXPECTED_WEBHOOK_PREFIX}${data.provider}:${data.checkoutId}`;
    // TTL of 10 minutes (auto-cleanup if monitoring cron misses it)
    await redis.set(key, JSON.stringify(data), 'EX', 600);
}

/**
 * Clear tracking when webhook is received
 * Uses checkoutId retrieved from payment metadata to match exact tracking entry
 */
export async function markWebhookReceived(provider: string, checkoutId: string): Promise<void> {
    const key = `${EXPECTED_WEBHOOK_PREFIX}${provider}:${checkoutId}`;
    await redis.del(key);
}

/**
 * Fallback: Clear tracking by userId + itemType pattern (for backwards compatibility)
 * Use when checkoutId is not available in webhook
 */
export async function markWebhookReceivedByUser(provider: string, userId: string, itemType: string): Promise<void> {
    // Scan for keys matching this user/item and delete them
    const pattern = `${EXPECTED_WEBHOOK_PREFIX}${provider}:${userId.substring(0, 8)}_${itemType}_*`;
    const keys: string[] = [];
    let cursor = '0';

    do {
        const result = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
        cursor = result[0];
        keys.push(...result[1]);
    } while (cursor !== '0');

    if (keys.length > 0) {
        await redis.del(...keys);
    }
}
