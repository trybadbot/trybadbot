import schedule from 'node-schedule';
import { redis } from '../base/redis';
import { prisma } from '../base/prisma';
import Stripe from 'stripe';
import configs from '../configs';
import { fetchPaypal } from '../services/paypal/utils';
import { sendAlert, AlertColors } from '../_utils/alerts';
import { revokeSubscriptionForFailedPayment } from '../_utils/revokeSubscription';
import { Logger } from '../base/logger';

const logger = Logger.get('PaymentFailureCheck');
const stripe = new Stripe(configs.stripe.secret_key);
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

async function checkPaymentFailures() {
    const lockKey = 'cron:payment_failure_check_lock';
    const lockValue = `${process.pid}:${Date.now()}`;
    const lock = await redis.set(lockKey, lockValue, 'EX', 300, 'NX');
    if (lock !== 'OK') return;

    try {
        logger.info('Starting scan...');

        // Scan for all payment failure keys
        const stripeKeys: string[] = [];
        const paypalKeys: string[] = [];

        // Use SCAN instead of KEYS for production safety
        let cursor = '0';
        do {
            const [newCursor, keys] = await redis.scan(cursor, 'MATCH', 'payment_failure:stripe:*', 'COUNT', 100);
            cursor = newCursor;
            stripeKeys.push(...keys);
        } while (cursor !== '0');

        cursor = '0';
        do {
            const [newCursor, keys] = await redis.scan(cursor, 'MATCH', 'payment_failure:paypal:*', 'COUNT', 100);
            cursor = newCursor;
            paypalKeys.push(...keys);
        } while (cursor !== '0');

        logger.info(`Found ${stripeKeys.length} Stripe and ${paypalKeys.length} PayPal failure records`);

        for (const key of [...stripeKeys, ...paypalKeys]) {
            const data = await redis.get(key);
            if (!data) continue;

            const failureData = JSON.parse(data);
            const elapsedMs = Date.now() - failureData.first_failure_time;

            if (elapsedMs >= THREE_DAYS_MS) {
                const [, provider, subscriptionId] = key.split(':');
                logger.info(`Revoking ${provider} subscription: ${subscriptionId}`);

                // Determine item type (we may not have it, so try to find from DB)
                let itemId = 'unknown';

                // Try to identify subscription type
                if (provider === 'stripe') {
                    const premium = await prisma.premium.findFirst({
                        where: { sub_id: subscriptionId }
                    });
                    if (premium) itemId = 'premium';

                    if (itemId === 'unknown') {
                        const prime = await prisma.prime.findFirst({
                            where: { sub_id: subscriptionId }
                        });
                        if (prime) itemId = 'prime';
                    }

                    if (itemId === 'unknown') {
                        const membership = await prisma.user.findFirst({
                            where: { membership_sub_id: subscriptionId }
                        });
                        if (membership) itemId = 'membership';
                    }
                } else {
                    const premium = await prisma.premium.findFirst({
                        where: { paypal_sub_id: subscriptionId }
                    });
                    if (premium) itemId = 'premium';

                    if (itemId === 'unknown') {
                        const prime = await prisma.prime.findFirst({
                            where: { paypal_sub_id: subscriptionId }
                        });
                        if (prime) itemId = 'prime';
                    }

                    if (itemId === 'unknown') {
                        const membership = await prisma.user.findFirst({
                            where: { paypal_membership_sub_id: subscriptionId }
                        });
                        if (membership) itemId = 'membership';
                    }
                }

                await revokeSubscriptionForFailedPayment(
                    subscriptionId,
                    itemId,
                    failureData.userId,
                    provider as 'stripe' | 'paypal'
                );

                // Cancel with provider
                try {
                    if (provider === 'stripe') {
                        await stripe.subscriptions.cancel(subscriptionId);
                    } else {
                        await fetchPaypal(`/v1/billing/subscriptions/${subscriptionId}/cancel`, "post");
                    }
                    logger.info(`Cancelled ${provider} subscription: ${subscriptionId}`);
                } catch (e) {
                    logger.error(`Failed to cancel ${provider} sub: ${e}`);
                }

                // Clean up
                await redis.del(key);

                await sendAlert({
                    title: 'Subscription Revoked by Safety Cron',
                    description: `${provider} subscription ${subscriptionId} revoked after 3+ days`,
                    color: AlertColors.WARNING,
                    fields: [
                        { name: 'Provider', value: provider, inline: true },
                        { name: 'Type', value: itemId, inline: true },
                        { name: 'User', value: failureData.userId || 'Unknown', inline: true }
                    ]
                });
            }
        }

        logger.info('Completed');
    } catch (err) {
        logger.error(`Job error: ${err}`);
    } finally {
        await redis.del(lockKey);
    }
}

// Run every hour as safety net
schedule.scheduleJob('0 * * * *', checkPaymentFailures);
logger.info('Cron scheduled (every hour)');
