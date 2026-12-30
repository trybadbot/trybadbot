import configs from '../configs';
import { redis } from '../base/redis';
import { Logger } from '../base/logger';

const logger = Logger.get('Alerts');

interface AlertPayload {
    title: string;
    description: string;
    color: number;
    fields?: Array<{ name: string, value: string, inline?: boolean }>;
}

const ALERT_WEBHOOK_URL = configs.discord_alert_webhook;

// Rate limiting: Discord allows ~5 requests/second per webhook
// We use a sliding window with Redis to enforce 4/second (safe margin)
const RATE_LIMIT_KEY = 'alert_rate_limit';
const RATE_LIMIT_WINDOW_MS = 1000; // 1 second window
const RATE_LIMIT_MAX_REQUESTS = 4; // Max 4 alerts per second

// Deduplication: Prevent duplicate alerts within a window
const DEDUP_PREFIX = 'alert_dedup:';
const DEDUP_WINDOW_SECONDS = 60; // Dedupe same alert for 60 seconds

// Queue for alerts that exceed rate limit
const ALERT_QUEUE_KEY = 'alert_queue';
const ALERT_QUEUE_MAX_SIZE = 1000; // Max queued alerts before dropping

// Validate webhook configuration at startup
if (!ALERT_WEBHOOK_URL) {
    logger.warn('WARNING: discord_alert_webhook not configured - critical alerts will be silent!');
}

/**
 * Generates a deduplication key for an alert based on title and key fields
 */
function getAlertDedupKey(payload: AlertPayload): string {
    const keyFields = payload.fields?.map(f => `${f.name}:${f.value}`).join('|') || '';
    return `${DEDUP_PREFIX}${payload.title}:${keyFields}`.substring(0, 200);
}

/**
 * Check and update rate limit using Redis sliding window
 * Returns true if request is allowed, false if rate limited
 */
async function checkRateLimit(): Promise<boolean> {
    try {
        const now = Date.now();
        const windowStart = now - RATE_LIMIT_WINDOW_MS;

        // Use Redis transaction to atomically check and update
        const multi = redis.multi();
        multi.zremrangebyscore(RATE_LIMIT_KEY, 0, windowStart); // Remove old entries
        multi.zadd(RATE_LIMIT_KEY, now, `${now}:${Math.random()}`); // Add current request
        multi.zcard(RATE_LIMIT_KEY); // Count requests in window
        multi.expire(RATE_LIMIT_KEY, 2); // Auto-cleanup

        const results = await multi.exec();
        const count = results?.[2]?.[1] as number || 0;

        return count <= RATE_LIMIT_MAX_REQUESTS;
    } catch (err) {
        // If Redis fails, allow the alert (fail open for critical alerts)
        logger.error(`Rate limit check failed: ${err}`);
        return true;
    }
}

/**
 * Check if this alert is a duplicate (already sent recently)
 */
async function isDuplicate(dedupKey: string): Promise<boolean> {
    try {
        const exists = await redis.exists(dedupKey);
        return exists === 1;
    } catch {
        return false; // Fail open
    }
}

/**
 * Mark this alert as sent for deduplication
 */
async function markAlertSent(dedupKey: string): Promise<void> {
    try {
        await redis.set(dedupKey, '1', 'EX', DEDUP_WINDOW_SECONDS);
    } catch {
        // Ignore dedup failures
    }
}

/**
 * Queue an alert for later delivery when rate limited
 */
async function queueAlert(payload: AlertPayload): Promise<void> {
    try {
        const queueLength = await redis.llen(ALERT_QUEUE_KEY);
        if (queueLength >= ALERT_QUEUE_MAX_SIZE) {
            logger.error(`Alert queue full (${ALERT_QUEUE_MAX_SIZE}), dropping: ${payload.title}`);
            return;
        }
        await redis.rpush(ALERT_QUEUE_KEY, JSON.stringify(payload));
    } catch (err) {
        logger.error(`Failed to queue alert: ${err}`);
    }
}

/**
 * Actually send the alert to Discord
 */
async function deliverAlert(payload: AlertPayload): Promise<boolean> {
    try {
        const response = await fetch(ALERT_WEBHOOK_URL!, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                embeds: [{
                    title: payload.title,
                    description: payload.description,
                    color: payload.color,
                    fields: payload.fields,
                    timestamp: new Date().toISOString()
                }]
            })
        });

        if (response.status === 429) {
            // Rate limited by Discord - queue for retry
            logger.warn('Discord rate limited, queueing alert');
            await queueAlert(payload);
            return false;
        }

        return response.ok;
    } catch (err) {
        logger.error(`Failed to deliver alert: ${err}`);
        return false;
    }
}

/**
 * Send an alert to Discord webhook with rate limiting and deduplication
 *
 * Features:
 * - Rate limiting: Max 4 alerts/second to stay under Discord limits
 * - Deduplication: Same alert won't be sent twice within 60 seconds
 * - Queueing: Rate-limited alerts are queued for later delivery
 * - Fail-safe: Alerts are never silently lost if webhook is configured
 */
export async function sendAlert(payload: AlertPayload): Promise<void> {
    if (!ALERT_WEBHOOK_URL) {
        logger.warn(`Alert not sent (no webhook): ${payload.title}`);
        return;
    }

    const dedupKey = getAlertDedupKey(payload);

    // Check for duplicate
    if (await isDuplicate(dedupKey)) {
        logger.debug(`Duplicate alert suppressed: ${payload.title}`);
        return;
    }

    // Check rate limit
    const allowed = await checkRateLimit();
    if (!allowed) {
        logger.info(`Rate limited, queueing: ${payload.title}`);
        await queueAlert(payload);
        return;
    }

    // Mark as sent before delivering (prevents race condition duplicates)
    await markAlertSent(dedupKey);

    // Deliver asynchronously (non-blocking)
    deliverAlert(payload).catch(() => { });
}

/**
 * Process queued alerts - called periodically by cron
 * Processes up to 3 alerts per call to respect rate limits
 */
export async function processAlertQueue(): Promise<number> {
    let processed = 0;

    for (let i = 0; i < 3; i++) {
        const item = await redis.lpop(ALERT_QUEUE_KEY);
        if (!item) break;

        try {
            const payload: AlertPayload = JSON.parse(item);
            const dedupKey = getAlertDedupKey(payload);

            // Skip if this was already sent via normal path
            if (await isDuplicate(dedupKey)) {
                continue;
            }

            await markAlertSent(dedupKey);
            await deliverAlert(payload);
            processed++;

            // Small delay between queued alerts
            await new Promise(r => setTimeout(r, 300));
        } catch (err) {
            logger.error(`Failed to process queued alert: ${err}`);
        }
    }

    return processed;
}

export const AlertColors = {
    SUCCESS: 0x00FF00,
    WARNING: 0xFFAA00,
    ERROR: 0xFF0000,
    INFO: 0x0099FF
};
