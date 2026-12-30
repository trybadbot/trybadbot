import { Request, Response } from 'express';
import { fetchPaypal, validateWebhook } from '../../services/paypal/utils';
import { getPaypalPlans } from '../../services/paypal/plans';
import { payOrderPaypal } from '../../_utils/subscriptions';
import { generatePaypalInvoice } from '../../services/paypal/invoices';
import { prisma } from '../../base/prisma';
import { redis } from '../../base/redis';
import { sendAlert, AlertColors } from '../../_utils/alerts';
import { markWebhookReceived, markWebhookReceivedByUser } from '../../cron/webhookMonitoring';
import { revokeSubscriptionForFailedPayment } from '../../_utils/revokeSubscription';
import { TransactionTracker } from '../../_utils/transactionTracker';
import { BaremetricsClient } from '../../services/baremetrics/client';
import { Logger } from '../../base/logger';
import { publishRestartPremium } from "../../_utils/publishRestartPremium";

const baremetrics = new BaremetricsClient();
const logger = Logger.get('PaypalWebhook');

export default async function handlePaypal(req: Request, res: Response) {
    logger.info(`Request received: ${req.body.event_type} (${req.body.id})`);

    const eventType = req.body.event_type;
    const webhookId = req.body.id;
    // Hoisted so it can be released on a retryable failure (otherwise PayPal's retry is dropped as a
    // duplicate and a paid subscription silently never delivers).
    const idempotencyKey = webhookId ? `paypal_webhook:${webhookId}` : null;
    // Idempotency-key release (provider retry) is opt-in for the DELIVERY path only. The grant case sets
    // this false while attempting delivery (so a pre-grant failure retries) and true once the grant
    // commits (post-grant throw is deduped). Every other case stays true — a throw there keeps the key
    // so PayPal does NOT retry into a non-idempotent re-apply loop (e.g. an already-applied prime.delete
    // in the refund case).
    let committed = true;

    try {
        logger.debug('Validating webhook signature...');
        const isValid = await validateWebhook(req.headers, req.body);
        logger.debug(`Signature validation result: ${isValid}`);
        if (!isValid) {
            logger.warn('EARLY EXIT: Signature validation failed');
            throw Error("webhook_signature_invalid");
        }

        // Idempotency claim - prevent duplicate processing.
        // SET NX *is* the claim. Reading the key and then setting it left a window in which two
        // concurrent deliveries of the same webhook id both saw "not processed" and both applied it —
        // and PayPal does redeliver. For a payment event that means the grant runs twice.
        if (idempotencyKey) {
            const claimed = await redis.set(idempotencyKey, '1', 'EX', 604800, 'NX'); // 7-day TTL
            if (claimed === null) {
                logger.info(`Duplicate webhook ignored: ${webhookId}`);
                return res.json({ received: true, duplicate: true });
            }
        }

        // Handle the event
        logger.info(`Processing event: ${eventType}`);
        switch (eventType) {
            case 'BILLING.SUBSCRIPTION.ACTIVATE':
            case 'BILLING.SUBSCRIPTION.ACTIVATED':
            case 'PAYMENT.SALE.COMPLETED': {
                committed = false; // delivery path: allow a retry if it fails before the grant commits
                logger.info('PAYMENT EVENT MATCHED');
                const rawResource = req.body.resource;
                logger.debug(`Raw resource details: ${JSON.stringify({ eventType, resource: rawResource })}`);
                const subscriptionId = eventType === 'PAYMENT.SALE.COMPLETED' ? rawResource.billing_agreement_id : rawResource.id;
                logger.info(`Subscription info: ${subscriptionId}`);

                const rawCustomParam = eventType === 'PAYMENT.SALE.COMPLETED' ? rawResource.custom : rawResource.custom_id;
                logger.debug('Raw custom param:', rawCustomParam);

                let customData: Paypal.CustomSubData;
                try {
                    customData = JSON.parse(rawCustomParam);
                    logger.debug(`Parsed custom data: ${JSON.stringify(customData)}`);
                } catch (parseErr) {
                    logger.error(`Failed to parse custom data: ${parseErr}`);
                    throw parseErr;
                }

                logger.debug('Fetching subscription details from PayPal...');
                const subDataResponse = await fetchPaypal(`/v1/billing/subscriptions/${subscriptionId}`, "get");
                const subData: Paypal.Subscription = subDataResponse.data;
                logger.debug(`Subscription details: plan=${subData.plan_id} status=${subData.status} start=${subData.start_time}`);

                const subStartDate = new Date(subData.start_time);

                logger.debug('Fetching PayPal plans...');
                const plans = await getPaypalPlans();
                logger.debug(`Plans loaded count: ${plans.length}`,);

                const usedPlan = plans.find(plan => plan.id === subData.plan_id);
                logger.debug(`Matching plan info: id=${subData.plan_id} found=${!!usedPlan}`);

                if (!usedPlan) {
                    logger.warn(`EARLY EXIT: Plan not found: ${subData.plan_id}`);
                    throw Error("Plan not found");
                }
                // product id is used as "item"
                const itemId = usedPlan.product_id as Paypal.PaypalItemType;
                logger.info(`Item matched: ${itemId}`);

                const billingCycle = usedPlan.billing_cycles[0];
                logger.debug(`Billing frequency: ${billingCycle?.frequency}`,);

                const recurring: Paypal.RecurringData = { interval_count: billingCycle.frequency.interval_count, interval: billingCycle.frequency.interval_unit.toLowerCase() };
                logger.info(`Processing ${eventType} for sub=${subscriptionId} user=${customData.user} item=${itemId}`);

                // Create lifecycle tracker for premium purchases
                const isPremiumItem = itemId === 'probot-bot-premium' || itemId === 'bot-premium' || itemId === 'premium';
                const tracker = isPremiumItem ? new TransactionTracker({
                    transactionId: customData.checkoutId || webhookId || `paypal-${Date.now()}`,
                    provider: 'paypal',
                    itemId,
                    userId: customData.user,
                    subId: subscriptionId,
                }) : undefined;

                try {
                    tracker?.startStep('webhook_received');
                    tracker?.completeStep({ eventType, webhookId, subscriptionId });

                    logger.debug('Initiating payOrderPaypal...');
                    const state = await payOrderPaypal(customData.user, itemId, recurring, subscriptionId, subStartDate, customData.subId, customData.n, tracker);
                    logger.info(`payOrderPaypal result: ${JSON.stringify(state)}`);

                    if (state === true) {
                        committed = true; // grant applied — a retry after this must be deduped, not re-granted
                        // Clear any payment failure tracking on successful payment
                        const failureKey = `payment_failure:paypal:${subscriptionId}`;
                        await redis.del(failureKey);
                        logger.debug(`Cleared payment failure tracking for: ${subscriptionId}`);

                        // Success - clear webhook tracking
                        // PayPal custom data may include checkoutId; if not, use fallback
                        const checkoutId = customData.checkoutId;
                        if (checkoutId) {
                            await markWebhookReceived('paypal', checkoutId);
                        } else {
                            // Fallback for older checkouts without checkoutId
                            await markWebhookReceivedByUser('paypal', customData.user, itemId);
                        }

                        logger.info("Order correctly paid");
                        await sendAlert({
                            title: 'Subscription Delivered',
                            description: `User ${customData.user} received ${itemId}`,
                            color: AlertColors.SUCCESS,
                            fields: [
                                { name: 'Type', value: itemId, inline: true },
                                { name: 'Sub ID', value: subscriptionId, inline: true },
                                { name: 'Provider', value: 'PayPal', inline: true }
                            ]
                        });

                        let customerTrack;
                        const { value, currency } = extractAmount(rawResource);
                        if (['probot-membership-silver', 'probot-membership-gold', 'probot-membership-diamond'].includes(itemId)) {
                            customerTrack = await prisma.customerTracking.findFirst({ where: { user_id: customData.user, is_membership: true } });
                        } else {
                            customerTrack = await prisma.customerTracking.findFirst({ where: { user_id: customData.user, is_membership: false } });
                        }

                        if (customerTrack) {
                            await prisma.customerTracking.update({ where: { id: customerTrack.id }, data: { stripe_flow_completed_at: new Date() } });
                        }

                        // report to baremetrics but dont wait for it
                        baremetrics.createCharge({
                            oid: rawResource.id,
                            customerOid: customData.user.toString(),
                            amount: Math.round(value * 100),
                            currency,
                            created: Math.floor(new Date(rawResource.create_time).getTime() / 1000)
                        }).catch(err => {
                            logger.warn(`Error while sending data to Baremetrics: ${err}`);
                        });

                        generatePaypalInvoice(subscriptionId, subData.subscriber.email_address, customData.user, usedPlan)
                            .catch(err => {
                                logger.warn(`Error generating PayPal invoice: ${err}`);
                            });
                    } else {
                        // Handle failures
                        const summary = typeof state === 'object' ? state.response_summary : 'Unknown error';
                        tracker?.setFailed('delivery', summary || 'Unknown error');

                        // Transient failure - return 500 for automatic retry
                        logger.error(`Delivery failed: ${summary}`);
                        // Release the idempotency key so PayPal's retry is re-processed, not dropped as a duplicate.
                        if (idempotencyKey && !committed) await redis.del(idempotencyKey);
                        return res.status(500).json({ error: 'delivery_failed', retryable: true });
                    }
                } catch (paymentErr: any) {
                    tracker?.setFailed('payment_handler', paymentErr.message || 'Unknown error');
                    throw paymentErr;
                } finally {
                    if (tracker) {
                        await tracker.finalize().catch(() => { });
                    }
                }
                break;
            }
            case 'PAYMENT.SALE.REFUNDED': {
                logger.info('REFUND EVENT');
                const rawResource = req.body.resource;
                const paypalSubId = rawResource.billing_agreement_id;
                const saleId = rawResource.sale_id || rawResource.id;

                logger.info(`Refund details: sale=${saleId} sub=${paypalSubId}`);

                // Parse custom data for user ID
                let userId: string | null = null;
                try {
                    const customData = JSON.parse(rawResource.custom || '{}');
                    userId = customData.user;
                    logger.debug(`Refund user matched: ${userId}`,);
                } catch (e) {
                    logger.debug('Could not parse refund custom data');
                }

                if (!paypalSubId) {
                    logger.warn('No billing_agreement_id, cannot identify subscription for refund');
                    await sendAlert({
                        title: 'Refund - No Subscription ID',
                        description: 'Refund received but no billing_agreement_id present',
                        color: AlertColors.WARNING,
                        fields: [
                            { name: 'Sale ID', value: saleId || 'N/A', inline: true },
                            { name: 'User ID', value: userId || 'N/A', inline: true }
                        ]
                    });
                    break;
                }

                let subscriptionType = 'unknown';
                let found = false;

                // 1. Check for Membership
                const membershipUser = await prisma.user.findFirst({
                    where: { paypal_membership_sub_id: paypalSubId }
                });

                if (membershipUser) {
                    found = true;
                    subscriptionType = `membership-tier-${membershipUser.membership_tier}`;
                    logger.info('Found membership for refund user:', membershipUser.id);

                    await prisma.user.update({
                        where: { id: membershipUser.id },
                        data: {
                            membership_end: new Date(),
                            membership_tier: 0,
                            membership_period: 0,
                            membership_autorenew: false,
                            paypal_membership_sub_id: null
                        }
                    });
                    logger.info('Membership cancelled for user:', membershipUser.id);
                    userId = userId || membershipUser.id;
                }

                // 2. Check for Prime
                if (!found) {
                    const primeRecord = await prisma.prime.findFirst({
                        where: { paypal_sub_id: paypalSubId }
                    });

                    if (primeRecord) {
                        found = true;
                        subscriptionType = 'prime';
                        logger.info('Found prime for refund user:', primeRecord.user);

                        await prisma.prime.delete({
                            where: { id: primeRecord.id }
                        });
                        logger.info('Prime deleted for user:', primeRecord.user);
                        userId = userId || primeRecord.user;
                    }
                }

                // 3. Check for Premium
                if (!found) {
                    const premiumRecord = await prisma.premium.findFirst({
                        where: { paypal_sub_id: paypalSubId }
                    });

                    if (premiumRecord) {
                        found = true;
                        subscriptionType = 'premium';
                        logger.info(`Found premium for refund, bot #: ${premiumRecord.n}`,);

                        await prisma.premium.update({
                            where: { n: premiumRecord.n },
                            data: {
                                autorenew: 0,
                                end: new Date()
                            }
                        });

                        // Notify bot to restart/update
                        await publishRestartPremium(premiumRecord.n, "paypal webhook");
                        logger.info(`Premium cancelled for refund, bot #:${premiumRecord.n}`,);
                        userId = userId || premiumRecord.billing || premiumRecord.billing2 || null;
                    }
                }

                if (!found) {
                    logger.warn('No subscription found for refund paypal_sub_id:', paypalSubId);
                }

                // Send alert
                await sendAlert({
                    title: found ? 'Subscription Refunded (PayPal)' : 'Refund - No Subscription Found',
                    description: found
                        ? `User ${userId || 'unknown'} subscription was refunded and cancelled`
                        : `Refund received but no matching subscription found`,
                    color: found ? AlertColors.WARNING : AlertColors.ERROR,
                    fields: [
                        { name: 'Type', value: subscriptionType, inline: true },
                        { name: 'PayPal Sub ID', value: paypalSubId || 'N/A', inline: true },
                        { name: 'Sale ID', value: saleId || 'N/A', inline: true },
                        { name: 'User ID', value: userId || 'N/A', inline: true }
                    ]
                });

                break;
            }
            case 'BILLING.SUBSCRIPTION.PAYMENT.FAILED': {
                logger.info('PAYMENT FAILED');
                const rawResource = req.body.resource;
                const subscriptionId = rawResource.id;

                logger.warn(`Payment failed for subscription: ${subscriptionId}`);

                // Parse custom data for user ID
                let userId: string | null = null;
                try {
                    const customData = JSON.parse(rawResource.custom_id || '{}');
                    userId = customData.user;
                } catch (e) {
                    logger.debug('Could not parse failure custom data');
                }

                // Track failure in Redis
                const failureKey = `payment_failure:paypal:${subscriptionId}`;
                const existingData = await redis.get(failureKey);

                let failureData: { first_failure_time: number; failure_count: number; last_failure_time: number; userId?: string | null };

                if (existingData) {
                    failureData = JSON.parse(existingData);
                    failureData.failure_count++;
                    failureData.last_failure_time = Date.now();
                } else {
                    failureData = {
                        first_failure_time: Date.now(),
                        failure_count: 1,
                        last_failure_time: Date.now(),
                        userId
                    };
                }

                await redis.set(failureKey, JSON.stringify(failureData), 'EX', 604800);
                committed = true; // failure count persisted — a retry must not increment it again

                logger.warn(`Payment failure tracked: ${subscriptionId}, count: ${failureData.failure_count}`);

                // Check if 3 consecutive days have passed
                const daysSinceFirstFailure = (Date.now() - failureData.first_failure_time) / (24 * 60 * 60 * 1000);

                if (daysSinceFirstFailure >= 3 || failureData.failure_count >= 3) {
                    logger.info(`3-day limit reached for ${subscriptionId}, revoking...`);

                    // Fetch subscription to determine type
                    const plans = await getPaypalPlans();
                    const subDataResponse = await fetchPaypal(`/v1/billing/subscriptions/${subscriptionId}`, "get");
                    const subData = subDataResponse.data;
                    const usedPlan = plans.find(plan => plan.id === subData.plan_id);
                    const itemId = usedPlan?.product_id || 'unknown';

                    await revokeSubscriptionForFailedPayment(subscriptionId, itemId, userId, 'paypal');

                    // Cancel the PayPal subscription
                    try {
                        await fetchPaypal(`/v1/billing/subscriptions/${subscriptionId}/cancel`, "post");
                        logger.info(`Cancelled PayPal subscription: ${subscriptionId}`);
                    } catch (e) {
                        logger.error(`Failed to cancel subscription: ${e}`);
                    }

                    // Clean up Redis
                    await redis.del(failureKey);

                    await sendAlert({
                        title: 'Subscription Revoked - 3-Day Payment Failure',
                        description: `Subscription ${subscriptionId} revoked after 3 consecutive days of payment failure`,
                        color: AlertColors.ERROR,
                        fields: [
                            { name: 'User', value: userId || 'Unknown', inline: true },
                            { name: 'Type', value: itemId, inline: true },
                            { name: 'Provider', value: 'PayPal', inline: true },
                            { name: 'Days', value: Math.ceil(daysSinceFirstFailure).toString(), inline: true }
                        ]
                    });
                }

                break;
            }
            case 'BILLING.SUBSCRIPTION.ACTIVATE-unused': {
                const rawResource = req.body.resource;
                const subscriptionId = rawResource.id;
                const planId = rawResource.plan_id;
                const plans = await getPaypalPlans();

                const usedPlan = plans.find(plan => plan.id === planId);

                if (!usedPlan) {
                    throw Error("Plan not found");
                }
                const itemId = usedPlan.product_id as Paypal.PaypalItemType;
                const customData: Paypal.CustomSubData = JSON.parse(rawResource.custom);

                const createdAt = new Date();

                await prisma.paypalSubscription.create({ data: { user_id: customData.user, paypal_sub_id: subscriptionId, item_id: itemId, created_at: createdAt } });
                break;
            }
            default:
                logger.info(`Unhandled event type ${eventType}: ${JSON.stringify(req.body.resource)}`);
        }

        return res.json({ received: true });
    } catch (err) {
        logger.error(`Internal processing error: ${err}`);
        // Release the key ONLY if nothing irreversible committed — a post-commit throw keeps the key so
        // PayPal's retry is deduped instead of re-applying the grant (double-billing).
        if (idempotencyKey && !committed) await redis.del(idempotencyKey);
        return res.status(500).json({ error: 'internal_error' });
    }

    function extractAmount(resource: any): { value: number, currency: string } {
        if (!resource) return { value: 0, currency: "USD" };

        if (resource.amount?.total && resource.amount?.currency) {
            return { value: parseFloat(resource.amount.total), currency: resource.amount.currency };
        }

        if (resource.amount?.value && resource.amount?.currency_code) {
            return { value: parseFloat(resource.amount.value), currency: resource.amount.currency_code };
        }

        if (resource.billing_info?.last_payment?.amount?.value && resource.billing_info?.last_payment?.amount?.currency_code) {
            return {
                value: parseFloat(resource.billing_info.last_payment.amount.value),
                currency: resource.billing_info.last_payment.amount.currency_code
            };
        }

        return { value: 0, currency: "USD" }; // Fallback
    }


}