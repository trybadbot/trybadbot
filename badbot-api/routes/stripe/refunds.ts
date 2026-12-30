import { Request, Response, Router } from 'express';
import configs from "../../configs";
import Stripe from 'stripe';
import { prisma } from '../../base/prisma';
import { Premium, Prime, User } from '@prisma/client';
import { redis } from "../../base/redis";
import { sendAlert, AlertColors } from '../../_utils/alerts';
import { fetchPaypal } from '../../services/paypal/utils';
import { Logger } from '../../base/logger';

const logger = Logger.get('StripeRefunds');

const NO_RECORD_FOUND_ERROR_CODE = 'P2025';
interface InvoiceData {
    id: string;
    subscription: string;
    paymentIntent: string;
    customer: string;
    user: string;
    subTier: number;
    botIdentifier: string | number | null;
    invoiceNumber: string;
    provider: 'stripe' | 'paypal';
}

const stripe = new Stripe(configs.stripe.secret_key);

const StripeRefunds = Router();

StripeRefunds.post("/validate", async function (req: Request, res: Response) {
    logger.info(`Validate endpoint hit: ${JSON.stringify(req.body)}`);

    // this param is "unique accross Stripe account"
    // according to their documentation
    const invoiceNumber = req.body.invoiceNumber;

    const userId = req.body.userId;

    if (!invoiceNumber) {
        return res.status(400).json({ status: 'missing_invoice_id' })
    }

    if (!userId) {
        return res.status(400).json({ status: 'missing_user_id' })
    }

    const isRefunded = await prisma.refunds.findUnique({ where: { invoice_number: invoiceNumber } });

    if (isRefunded) {
        return res.status(400).json({ status: 'invoice_already_refunded ' });
    }

    const oneMonthAgo = new Date()
    oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1)

    const refundCount = await prisma.refunds.count({
        where: {
            user_id: userId,
            created_at: {
                gte: oneMonthAgo
            }
        }
    })

    if (refundCount >= 3) {
        logger.warn(`User ${userId} reached 3 refunds per month limit`);
        return res.status(400).json({ status: 'user_refund_limit' });
    }

    // DETECT PAYPAL SUBSCRIPTION ID (starts with "I-")
    const isPayPalSubId = typeof invoiceNumber === 'string' && invoiceNumber.startsWith('I-');
    logger.info(`Validate input: inv=${invoiceNumber} user=${userId} isPaypal=${isPayPalSubId}`);

    if (isPayPalSubId) {
        // =========== PAYPAL PATH ===========
        logger.info('Taking PayPal path');

        try {
            let subDetails: Premium | Prime | User | null = null;
            let tier: number = 0;
            let endsAt: Date = new Date();
            let usedInServer: string | null = null;
            let isMembership: boolean = false;
            let identifier: string | number = 'none';
            let createdAt: Date = new Date();

            // Check user membership with PayPal sub
            logger.debug('Checking user membership...');
            const user = await prisma.user.findFirst({
                where: { id: userId, paypal_membership_sub_id: invoiceNumber }
            });
            logger.debug(`User membership lookup: ${user?.id ?? 'not found'}`);

            if (user) {
                subDetails = user;
                tier = user.membership_tier;
                endsAt = user.membership_end ?? new Date();
                isMembership = true;
            }

            // Check Prime with PayPal sub
            if (!subDetails) {
                logger.debug('Checking Prime...');
                const primeResult = await prisma.prime.findUnique({
                    where: { paypal_sub_id: invoiceNumber }
                });
                logger.debug(`Prime lookup: ${primeResult?.id ?? 'not found'}`);

                if (primeResult && primeResult.user === userId) {
                    subDetails = primeResult;
                    tier = 1;
                    endsAt = primeResult.end ?? new Date();
                    usedInServer = primeResult.guild ?? 'none';
                    identifier = primeResult.id ?? 'none';
                }
            }

            // Check Premium with PayPal sub
            if (!subDetails) {
                logger.debug('Checking Premium...');
                const premiumResult = await prisma.premium.findFirst({
                    where: { paypal_sub_id: invoiceNumber }
                });
                logger.debug(`Premium lookup: ${premiumResult?.n ?? 'not found'}`);

                if (premiumResult) {
                    subDetails = premiumResult;
                    tier = 2;
                    endsAt = premiumResult.end ?? new Date();
                    usedInServer = premiumResult.serverid ?? 'none';
                    identifier = premiumResult.botid ?? 'none';
                }
            }

            if (!subDetails) {
                logger.warn('PayPal subscription not found for user');
                return res.status(404).json({ status: 'paypal_subscription_not_found' });
            }

            // Cache for confirmation step (uses paypal_sub_id as the key)
            const invoiceData: InvoiceData = {
                id: invoiceNumber, // PayPal sub ID serves as the identifier
                subscription: invoiceNumber,
                paymentIntent: 'PAYPAL', // Marker - no Stripe payment intent
                user: userId,
                customer: 'PAYPAL',
                subTier: tier,
                botIdentifier: identifier,
                invoiceNumber: invoiceNumber,
                provider: 'paypal'
            };

            logger.debug('Caching invoice data...');
            await redis.set(`invoice_${invoiceNumber}`, JSON.stringify(invoiceData), "EX", 3600);

            const output = { tier, createdAt, endsAt, usedInServer, isMembership, userId, invoiceId: invoiceNumber, identifier, provider: 'paypal' };
            logger.info(`PayPal output: ${JSON.stringify(output)}`);
            return res.json(output);
        } catch (error: any) {
            logger.error(`PayPal path error: ${error.message} ${error.stack}`);
            return res.status(500).json({ status: 'paypal_lookup_error', error: 'Lookup failed' });
        }
    }

    // =========== STRIPE PATH ===========
    logger.info('Taking Stripe path');

    let invoice: Stripe.Invoice | null = null;

    try {
        const invoices = await stripe.invoices.search({ query: `number:'${invoiceNumber}'` });
        invoice = invoices.data.length !== 0 ? invoices.data[0] : null;
    } catch (error) {
        logger.error(`Error retrieving invoice ${invoiceNumber}`);
        return res.status(500).json({ status: 'error_retrieving_invoice' });
    }

    if (!invoice) {
        logger.warn(`No invoice found for ${invoiceNumber}`);
        return res.status(404).json({ status: 'invoice_number_not_found' });
    }

    const invoiceId = invoice.id;

    if (!invoice.payment_intent) {
        logger.warn(`No payment intent associated with invoice ${invoiceId}`);
        return res.status(404).json({ status: 'no_payment_intent' });
    }

    let paymentIntent: string;

    if (typeof invoice.payment_intent !== 'string') {
        paymentIntent = invoice.payment_intent.id;
    } else {
        paymentIntent = invoice.payment_intent;
    }

    if (!invoice.customer) {
        return res.status(400).json({ status: 'invoice_no_customer' });
    }

    let customer: string;

    if (typeof invoice.customer !== 'string') {
        customer = invoice.customer.id;
    } else {
        customer = invoice.customer;
    }

    const user = await prisma.user.findFirst({ where: { stripe_customer_id: customer, id: userId } });

    if (!user) {
        logger.warn(`User ${userId} does not own invoice ${invoiceId}`);
        return res.status(400).json({ status: 'invoice_not_for_user' });
    }

    if (!invoice.subscription) {
        logger.warn(`No subscription id associated with invoice ${invoiceId}`);
        return res.status(404).json({ status: 'no_subscription' });
    }

    let subscription: string;

    if (typeof invoice.subscription !== 'string') {
        subscription = invoice.subscription.id;
    } else {
        subscription = invoice.subscription;
    }

    let subDetails: Premium | Prime | User | null = null;

    let tier: number = 0;
    let createdAt: Date = new Date(invoice.created * 1000);
    let endsAt: Date = new Date();
    let usedInServer: string | null = null;
    let isMembership: boolean = false;
    let identifier: string | number = 'none';

    // Check membership first
    if (user.membership_sub_id === subscription) {
        subDetails = user;
        tier = user.membership_tier;
        endsAt = user.membership_end ?? new Date();
        isMembership = true;
    }

    // Check Prime (tier 1) if no membership found
    if (!subDetails) {
        const primeResult = await prisma.prime.findUnique({ where: { sub_id: subscription } });
        if (primeResult) {
            subDetails = primeResult;
            tier = 1;
            endsAt = primeResult.end ?? new Date();
            usedInServer = primeResult.guild ?? 'none';
            identifier = primeResult.id ?? 'none';
        }
    }

    // Check Premium (tier 2) if no Prime found
    if (!subDetails) {
        const premiumResult = await prisma.premium.findUnique({ where: { sub_id: subscription } });
        if (premiumResult) {
            subDetails = premiumResult;
            tier = 2;
            endsAt = premiumResult.end ?? new Date();
            usedInServer = premiumResult.serverid ?? 'none';
            identifier = premiumResult.botid ?? 'none';
        }
    }

    // No subscription found in any table - this invoice doesn't belong to a valid subscription
    if (!subDetails) {
        logger.warn(`No subscription found for invoice ${invoiceId} with sub_id ${subscription}`);
        return res.status(404).json({ status: 'subscription_not_found' });
    }

    const invoiceData: InvoiceData = {
        id: invoiceId,
        subscription: subscription,
        paymentIntent: paymentIntent,
        user: userId,
        customer: customer,
        subTier: tier,
        botIdentifier: identifier,
        invoiceNumber: invoiceNumber,
        provider: 'stripe'
    };

    // deliberately overwriting
    await redis.set(`invoice_${invoiceId}`, JSON.stringify(invoiceData), "EX", 3600);

    logger.info('Refund validated');

    const output = { tier, createdAt, endsAt, usedInServer, isMembership, userId, invoiceId, identifier, provider: 'stripe' }

    logger.info(`Output: ${JSON.stringify(output)}`);
    return res.json(output);
});

StripeRefunds.post("/", async function (req: Request, res: Response) {
    const invoiceId = req.body.invoiceId;

    const adminId = req.body.adminId;

    const endNow = req.body.endNow ?? true;

    if (!invoiceId) {
        return res.status(400).json({ status: 'missing_invoice_id' })
    }

    if (!adminId) {
        return res.status(400).json({ status: 'missing_admin_id' })
    }

    const rawInvoice = await redis.get(`invoice_${invoiceId}`);

    if (!rawInvoice) {
        return res.status(404).json({ status: 'validate_again ' });
    }
    const invoice: InvoiceData = JSON.parse(rawInvoice);

    // Check if PayPal refund
    if (invoice.provider === 'paypal' || invoice.paymentIntent === 'PAYPAL') {
        logger.info('Processing PayPal refund');

        try {
            // PayPal refunds cannot be automated - must be done manually in PayPal dashboard
            // But we CAN revoke the subscription access in our database

            const now = new Date();

            try {
                if ([1001, 1002, 1003].includes(invoice.subTier)) {
                    await prisma.user.update({
                        where: { paypal_membership_sub_id: invoice.subscription },
                        data: { membership_autorenew: false, ...(endNow && { membership_end: now }) }
                    });
                } else if (invoice.subTier === 1) {
                    await prisma.prime.update({
                        where: { paypal_sub_id: invoice.subscription },
                        data: { autorenew: false, ...(endNow && { end: now }) }
                    });
                } else if (invoice.subTier === 2) {
                    await prisma.premium.updateMany({
                        where: { paypal_sub_id: invoice.subscription },
                        data: { autorenew: 0, ...(endNow && { end: now }) }
                    });
                }
                logger.info('PayPal DB record updated');
            } catch (error: any) {
                logger.error(`PayPal DB update error: ${error}`);
                if (error.code !== NO_RECORD_FOUND_ERROR_CODE) throw error;
            }

            // Record the refund in DB (use subscription ID to make payment_intent_id unique)
            await prisma.refunds.create({
                data: {
                    user_id: invoice.user,
                    admin_id: adminId,
                    invoice_id: invoiceId,
                    payment_intent_id: `PAYPAL_${invoice.subscription}`,
                    invoice_number: invoice.invoiceNumber,
                    sub_id: invoice.subscription,
                    sub_tier: invoice.subTier,
                    created_at: new Date()
                }
            });

            // Send alert
            const tierNames: Record<number, string> = { 1: 'Prime', 2: 'Premium', 1001: 'Silver', 1002: 'Gold', 1003: 'Diamond' };
            await sendAlert({
                title: 'PayPal Refund Initiated (Manual)',
                description: `Admin initiated refund for user <@${invoice.user}> - **PayPal refund must be processed manually in PayPal dashboard**`,
                color: AlertColors.WARNING,
                fields: [
                    { name: 'Admin', value: `<@${adminId}>`, inline: true },
                    { name: 'User', value: `<@${invoice.user}>`, inline: true },
                    { name: 'Tier', value: tierNames[invoice.subTier] || String(invoice.subTier), inline: true },
                    { name: 'PayPal Sub ID', value: invoice.subscription, inline: true },
                    { name: 'Action', value: endNow ? 'End Cycle (Immediate)' : 'Keep Cycle', inline: true },
                    { name: 'IMPORTANT', value: 'Process refund in PayPal dashboard manually!', inline: false }
                ]
            });

            await redis.del(`invoice_${invoiceId}`);

            return res.json({
                provider: 'paypal',
                status: 'db_revoked',
                message: 'Subscription revoked from database. Process actual refund in PayPal dashboard.',
                subscription_id: invoice.subscription
            });
        } catch (error: any) {
            logger.error(`PayPal refund error: ${error}`);
            return res.status(500).json({ status: 'paypal_refund_error', error: 'Refund failed' });
        }
    }

    // =========== STRIPE PATH ===========
    try {
        const refund = await stripe.refunds.create({ payment_intent: invoice.paymentIntent });

        // endNow = true (End cycle): Cancel subscription immediately
        // endNow = false (Keep cycle): Mark for cancellation at period end, user keeps access
        if (endNow) {
            await stripe.subscriptions.cancel(invoice.subscription);
        } else {
            await stripe.subscriptions.update(invoice.subscription, { cancel_at_period_end: true });
        }

        // reacting to the refund created webhook would be very inefficient
        // and require several unneeded DB operations.

        const now = new Date();

        try {
            if ([1001, 1002, 1003].includes(invoice.subTier)) {
                await prisma.user.update({
                    where: { membership_sub_id: invoice.subscription }, data: {
                        membership_autorenew: false, ...(endNow && { membership_end: now })
                    }
                });
            } else {
                if (invoice.subTier === 1) {
                    await prisma.prime.update({
                        where: { sub_id: invoice.subscription }, data: { autorenew: false, ...(endNow && { end: now }) }
                    });
                } else if (invoice.subTier === 2) {
                    await prisma.premium.update({
                        where: { sub_id: invoice.subscription }, data: { autorenew: 0, ...(endNow && { end: now }) }
                    });
                }
            }
            logger.info('Record updated successfully');
        } catch (error: any) {
            if (error.code === NO_RECORD_FOUND_ERROR_CODE) {
                logger.warn(`Invoice ${invoiceId} does not have any related active product. Proceeding with refund.`);
            } else {
                logger.error(`Unknown error updating DB for invoice ${invoiceId}`);
                throw error;
            }
        }

        await prisma.refunds.create({
            data: {
                user_id: invoice.user,
                admin_id: adminId,
                invoice_id: invoiceId,
                payment_intent_id: invoice.paymentIntent,
                invoice_number: invoice.invoiceNumber,
                sub_id: invoice.subscription,
                sub_tier: invoice.subTier,
                created_at: new Date()
            }
        });

        // Track refund status in Redis (30 day TTL for bank settlement window)
        await redis.set(`refund_status:${refund.id}`, JSON.stringify({
            status: 'pending',
            amount: refund.amount,
            currency: refund.currency,
            user_id: invoice.user,
            invoice_id: invoiceId,
            invoice_number: invoice.invoiceNumber,
            created_at: new Date().toISOString()
        }), 'EX', 2592000);

        // Send webhook notification for manual refund
        const tierNames: Record<number, string> = { 1: 'Prime', 2: 'Premium', 1001: 'Silver', 1002: 'Gold', 1003: 'Diamond' };
        await sendAlert({
            title: 'Manual Refund Processed',
            description: `Admin processed a refund for user <@${invoice.user}>`,
            color: AlertColors.WARNING,
            fields: [
                { name: 'Admin', value: `<@${adminId}>`, inline: true },
                { name: 'User', value: `<@${invoice.user}>`, inline: true },
                { name: 'Tier', value: tierNames[invoice.subTier] || String(invoice.subTier), inline: true },
                { name: 'Invoice', value: invoice.invoiceNumber, inline: true },
                { name: 'Amount', value: `${(refund.amount / 100).toFixed(2)} ${refund.currency.toUpperCase()}`, inline: true },
                { name: 'Action', value: endNow ? 'End Cycle (Immediate)' : 'Keep Cycle (Period End)', inline: true }
            ]
        });

        await redis.del(`invoice_${invoiceId}`);

        return res.json(refund);
    } catch (error: any) {
        logger.error(`Stripe error issuing refund for invoice ${invoiceId}`);
        logger.error(`Stripe error raw: ${JSON.stringify(error.raw)}`);
        return res.status(500).json({ status: error.code })
    }
});

// Diagnostic endpoint to trace refund status
StripeRefunds.get("/status/:invoiceNumber", async function (req: Request, res: Response) {
    const invoiceNumber = req.params.invoiceNumber;

    if (!invoiceNumber) {
        return res.status(400).json({ error: 'missing_invoice_number' });
    }

    const diagnostic: {
        invoice_number: string;
        provider: 'stripe' | 'paypal' | 'unknown';
        db_record: any;
        provider_refund: any;
        redis_cache: any;
        diagnosis: string;
        action_needed: string | null;
        timeline: Array<{ step: string; status: string; details?: string }>;
    } = {
        invoice_number: invoiceNumber,
        provider: 'unknown',
        db_record: null,
        provider_refund: null,
        redis_cache: null,
        diagnosis: '',
        action_needed: null,
        timeline: []
    };

    // Step 1: Check our database for refund record
    const dbRecord = await prisma.refunds.findUnique({
        where: { invoice_number: invoiceNumber }
    });

    if (!dbRecord) {
        diagnostic.diagnosis = 'NO_REFUND_RECORD';
        diagnostic.action_needed = 'No refund has been initiated for this invoice';
        diagnostic.timeline.push({ step: 'DB Lookup', status: 'NOT_FOUND' });
        return res.json(diagnostic);
    }

    // Detect provider based on sub_id format
    const isPayPal = dbRecord.sub_id.startsWith('I-');
    diagnostic.provider = isPayPal ? 'paypal' : 'stripe';

    diagnostic.db_record = {
        id: dbRecord.id,
        user_id: dbRecord.user_id,
        admin_id: dbRecord.admin_id,
        payment_intent_id: dbRecord.payment_intent_id,
        sub_id: dbRecord.sub_id,
        sub_tier: dbRecord.sub_tier,
        created_at: dbRecord.created_at
    };
    diagnostic.timeline.push({
        step: 'DB Lookup',
        status: 'FOUND',
        details: `Provider: ${diagnostic.provider}, Created at ${dbRecord.created_at.toISOString()}`
    });

    if (isPayPal) {
        // PayPal refund lookup
        // IMPORTANT: PayPal refunds are initiated manually via PayPal dashboard
        // This diagnostic only checks subscription status, not actual refund status
        try {
            const subResponse = await fetchPaypal(`/v1/billing/subscriptions/${dbRecord.sub_id}`, 'get');
            const subData = subResponse.data;

            diagnostic.provider_refund = {
                subscription_id: dbRecord.sub_id,
                subscription_status: subData.status,
                status_update_time: subData.status_update_time,
                note: 'PayPal refunds must be verified in PayPal dashboard'
            };

            diagnostic.timeline.push({
                step: 'PayPal API',
                status: subData.status?.toUpperCase() || 'UNKNOWN',
                details: `Subscription status: ${subData.status}`
            });

            // PayPal doesn't expose refund status via subscription API
            // We can only infer from subscription state
            if (subData.status === 'CANCELLED' || subData.status === 'SUSPENDED') {
                diagnostic.diagnosis = 'SUBSCRIPTION_CANCELLED';
                diagnostic.action_needed = 'Subscription cancelled - verify refund in PayPal dashboard';
            } else if (subData.status === 'ACTIVE') {
                diagnostic.diagnosis = 'SUBSCRIPTION_STILL_ACTIVE';
                diagnostic.action_needed = 'Subscription still active - cancel via PayPal if refund was issued';
            } else {
                diagnostic.diagnosis = `PAYPAL_STATUS: ${subData.status}`;
                diagnostic.action_needed = 'Check PayPal dashboard for refund status';
            }

            // Check Redis cache using invoice_number lookup
            const redisKey = `refund_status:paypal:${invoiceNumber}`;
            const redisData = await redis.get(redisKey);
            if (redisData) {
                diagnostic.redis_cache = JSON.parse(redisData);
                diagnostic.timeline.push({
                    step: 'Redis Cache',
                    status: diagnostic.redis_cache.status.toUpperCase(),
                    details: `Last updated: ${diagnostic.redis_cache.updated_at || diagnostic.redis_cache.created_at}`
                });
            } else {
                diagnostic.timeline.push({
                    step: 'Redis Cache',
                    status: 'NOT_TRACKED',
                    details: 'PayPal refunds are not tracked in Redis (manual process)'
                });
            }

            return res.json(diagnostic);

        } catch (error: any) {
            diagnostic.diagnosis = 'PAYPAL_API_ERROR';
            diagnostic.action_needed = `Could not fetch from PayPal: ${error.message}`;
            diagnostic.timeline.push({
                step: 'PayPal API',
                status: 'ERROR',
                details: error.message
            });
            return res.status(500).json(diagnostic);
        }
    }

    // Stripe refund lookup
    try {
        const refunds = await stripe.refunds.list({
            payment_intent: dbRecord.payment_intent_id,
            limit: 5
        });

        if (refunds.data.length === 0) {
            diagnostic.diagnosis = 'STRIPE_NO_REFUND';
            diagnostic.action_needed = 'DB shows refund but Stripe has no record - investigate manually';
            diagnostic.timeline.push({ step: 'Stripe API', status: 'NO_REFUND_FOUND' });
            return res.json(diagnostic);
        }

        const stripeRefund = refunds.data[0];
        diagnostic.provider_refund = {
            id: stripeRefund.id,
            status: stripeRefund.status,
            amount: stripeRefund.amount,
            currency: stripeRefund.currency,
            created: new Date(stripeRefund.created * 1000).toISOString(),
            failure_reason: stripeRefund.failure_reason
        };
        diagnostic.timeline.push({
            step: 'Stripe API',
            status: (stripeRefund.status ?? 'unknown').toUpperCase(),
            details: `Refund ID: ${stripeRefund.id}`
        });

        // Check Redis cache
        const redisKey = `refund_status:${stripeRefund.id}`;
        const redisData = await redis.get(redisKey);

        if (redisData) {
            diagnostic.redis_cache = JSON.parse(redisData);
            diagnostic.timeline.push({
                step: 'Redis Cache',
                status: diagnostic.redis_cache.status.toUpperCase(),
                details: `Last updated: ${diagnostic.redis_cache.updated_at || diagnostic.redis_cache.created_at}`
            });
        } else {
            diagnostic.timeline.push({
                step: 'Redis Cache',
                status: 'NOT_FOUND',
                details: 'No cached status (may have expired or webhook not received)'
            });
        }

        // Diagnose the current state
        const stripeStatus = stripeRefund.status;
        const redisStatus = diagnostic.redis_cache?.status;

        if (stripeStatus === 'succeeded') {
            if (redisStatus === 'succeeded') {
                diagnostic.diagnosis = 'COMPLETE';
                diagnostic.action_needed = null;
            } else {
                diagnostic.diagnosis = 'WEBHOOK_MISSED';
                diagnostic.action_needed = 'Refund succeeded but webhook was missed - Redis out of sync';
                // Auto-fix: update Redis
                await redis.set(redisKey, JSON.stringify({
                    ...diagnostic.redis_cache,
                    status: 'succeeded',
                    updated_at: new Date().toISOString(),
                    auto_synced: true
                }), 'EX', 2592000);
                diagnostic.timeline.push({
                    step: 'Auto-Sync',
                    status: 'FIXED',
                    details: 'Redis updated to match Stripe'
                });
            }
        } else if (stripeStatus === 'pending') {
            diagnostic.diagnosis = 'PENDING_BANK';
            diagnostic.action_needed = 'Waiting for bank to process - typically 5-10 business days';
        } else if (stripeStatus === 'failed') {
            diagnostic.diagnosis = 'BANK_REJECTED';
            diagnostic.action_needed = `Bank rejected refund: ${stripeRefund.failure_reason || 'Unknown reason'}`;
        } else if (stripeStatus === 'canceled') {
            diagnostic.diagnosis = 'CANCELED';
            diagnostic.action_needed = 'Refund was canceled - may need to reissue';
        } else if (stripeStatus === 'requires_action') {
            diagnostic.diagnosis = 'REQUIRES_ACTION';
            diagnostic.action_needed = 'Refund requires manual action in Stripe dashboard';
        } else {
            diagnostic.diagnosis = `UNKNOWN_STATUS: ${stripeStatus}`;
            diagnostic.action_needed = 'Unknown Stripe status - check Stripe dashboard';
        }

        return res.json(diagnostic);

    } catch (error: any) {
        diagnostic.diagnosis = 'STRIPE_API_ERROR';
        diagnostic.action_needed = `Could not fetch from Stripe: ${error.message}`;
        diagnostic.timeline.push({
            step: 'Stripe API',
            status: 'ERROR',
            details: error.message
        });
        return res.status(500).json(diagnostic);
    }
});

export default StripeRefunds