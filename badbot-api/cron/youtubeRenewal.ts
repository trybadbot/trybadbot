import schedule from 'node-schedule';
import { prisma } from '../base/prisma';
import { redis } from '../base/redis';
import axios from 'axios';
import qs from 'qs';
import configs from '../configs';
import { Logger } from '../base/logger';

const logger = Logger.get('YoutubeRenewal');
const LOCK_KEY = 'youtube_renewal_lock';

async function renewPubSubSubscription(channelId: string): Promise<boolean> {
    const topic = `https://www.youtube.com/xml/feeds/videos.xml?channel_id=${channelId}`;
    const data = qs.stringify({
        'hub.callback': configs.pubsubhub.host,
        'hub.mode': 'subscribe',
        'hub.topic': topic,
        'hub.verify': 'async',
        'hub.verify_token': configs.pubsubhub.verifyToken,
        'hub.secret': configs.pubsubhub.secret,
        'hub.lease_seconds': 432000  // Request 5 days explicitly
    });

    try {
        await axios.post('https://pubsubhubbub.appspot.com/subscribe', data, {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            timeout: 10000
        });
        return true;
    } catch (err: any) {
        if (axios.isAxiosError(err) && err.response?.status === 409) {
            // Already subscribed, consider it a success
            return true;
        }
        throw err;
    }
}

async function renewSubscriptions() {
    // Acquire distributed lock to prevent multiple workers from running
    const lock = await redis.set(LOCK_KEY, '1', 'EX', 300, 'NX');
    if (lock !== 'OK') {
        logger.info('Another worker is handling renewal');
        return;
    }

    try {
        // Get all unique YouTube channel IDs from subscriptions
        const subscriptions = await prisma.youtubeSubscription.findMany({
            select: { youtubeChannelId: true },
            distinct: ['youtubeChannelId']
        });

        if (subscriptions.length === 0) {
            logger.info('No subscriptions to renew');
            return;
        }

        logger.info(`Renewing ${subscriptions.length} channel subscriptions`);

        let successCount = 0;
        let failCount = 0;

        for (const sub of subscriptions) {
            try {
                await renewPubSubSubscription(sub.youtubeChannelId);
                successCount++;

                // Small delay to avoid rate limiting
                await new Promise(resolve => setTimeout(resolve, 100));
            } catch (err: any) {
                failCount++;
                logger.error(`Failed for ${sub.youtubeChannelId}: ${err.message}`);
            }
        }

        logger.info(`Completed: ${successCount} renewed, ${failCount} failed`);

    } catch (err) {
        logger.error(`Job error: ${err}`);
    } finally {
        await redis.del(LOCK_KEY);
    }
}

// Run every 6 hours to ensure subscriptions stay active (leases are ~5 days)
schedule.scheduleJob('0 */6 * * *', () => {
    logger.info('Starting renewal job');
    renewSubscriptions();
});

logger.info('Cron job scheduled (every 6 hours)');
