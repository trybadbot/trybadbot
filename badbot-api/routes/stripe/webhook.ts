import { Request, Response } from 'express';
import Stripe from 'stripe';

import configs from "../../configs";
import { StripeItemType, deleteSubscription, payOrderStripe } from '../../_utils/subscriptions';
import { getProducts } from './products';
import { Logger } from '../../base/logger';
import { prisma } from '../../base/prisma';
import { redis } from '../../base/redis';
import { sendAlert, AlertColors } from '../../_utils/alerts';
import { markWebhookReceived, markWebhookReceivedByUser } from '../../cron/webhookMonitoring';
import { revokeSubscriptionForFailedPayment } from '../../_utils/revokeSubscription';
import { releasePremium, releasedPremiumData } from '../../_utils/premiumLifecycle';
import { TransactionTracker } from '../../_utils/transactionTracker';
import { publishRestartPremium } from "../../_utils/publishRestartPremium";

const stripe = new Stripe(configs.stripe.secret_key);
const logger = Logger.get('StripeWebhook');

export default async function handleStripe(req: Request, res: Response) {
	logger.info('='.repeat(60));
	logger.info(`Request received at ${new Date().toISOString()}`);
	logger.info(`Headers: ${JSON.stringify({
		'stripe-signature': req.headers['stripe-signature'] ? 'present' : 'missing',
		'content-type': req.headers['content-type']
	})}`);

	const products: Array<Stripe.Product> = await getProducts();
	logger.info(`Products loaded: ${products.length}`);

	const sig = req.headers['stripe-signature'] as string;
	const endpointSecret = configs.stripe.signing_secret;

	let event: Stripe.Event;

	try {
		logger.info('Verifying signature...');
		event = stripe.webhooks.constructEvent(req.body, sig, endpointSecret);
		logger.info('Signature verified successfully');
		logger.info(`Event type: ${event.type}`);
		logger.info(`Event ID: ${event.id}`);
	} catch (err) {
		if (!(err instanceof Error)) {
			throw new Error(`Unknown error ${err}`);
		}

		logger.info(`⚠️ Signature verification FAILED: ${err.message}`);
		return res.status(400).send(`Webhook Error: ${err.message}`);
	}

	// Idempotency claim - prevent duplicate processing.
	// SET NX *is* the claim. Reading the key and then setting it left a window in which two concurrent
	// deliveries of the same event.id both saw "not processed" and both went on to apply it — and
	// Stripe does redeliver, including in parallel after a timeout. For a payment event that means the
	// grant runs twice.
	const idempotencyKey = `stripe_webhook:${event.id}`;
	const claimed = await redis.set(idempotencyKey, '1', 'EX', 604800, 'NX'); // 7-day TTL
	if (claimed === null) {
		logger.info(`Duplicate webhook ignored: ${event.id}`);
		return res.json({ received: true, duplicate: true });
	}
	// Idempotency-key release (provider retry) is opt-in for the DELIVERY path only. invoice.paid sets
	// this false while attempting delivery (so a pre-grant failure retries) and true once the grant
	// commits (so a post-grant throw is deduped, not double-granted). Every other case stays true — a
	// throw there keeps the key so the provider does NOT retry into a non-idempotent re-apply loop
	// (e.g. re-running an already-applied prime.delete in the dispute/refund cases).
	let committed = true;

	try {
		// Handle the event
		logger.info(`Processing event type: ${event.type}`);
		switch (event.type) {
			case 'invoice.paid': {
				committed = false; // delivery path: allow a retry if it fails before the grant commits
				const invoice = event.data.object as Stripe.Invoice;
				logger.info('=== INVOICE.PAID ===');
				logger.info(`Invoice ID: ${invoice.id}`);
				logger.info(`Invoice customer: ${invoice.customer}`);
				logger.info(`Invoice subscription: ${invoice.subscription}`);
				logger.info(`Invoice lines count: ${invoice.lines.data.length}`);
				const subscriptionId = invoice.subscription as string;

				// Find the product associated with the invoice
				const line = invoice.lines.data[0];
				logger.info(`Line item: ${line ? JSON.stringify({ type: line.type, price: line.price?.id }) : 'null'}`);
				if (!line || line.type !== 'subscription') {
					logger.info('⚠️ EARLY EXIT: No subscription line item found');
					break;
				}
				const reccurring = line.price?.recurring as Stripe.Price.Recurring;

				let productId = line.plan?.product ?? line.price?.product;
				logger.info(`Raw productId: ${productId}`);
				if (!productId) {
					logger.info('⚠️ EARLY EXIT: No product ID found');
					break;
				} else if (typeof productId !== 'string') {
					productId = productId.id;
				}
				logger.info(`Looking for product: ${productId}`);
				const product = products.find(p => p.id === productId);
				logger.info(`Found product: ${product ? JSON.stringify({ id: product.id, name: product.name, metadata: product.metadata }) : 'NOT FOUND'}`);
				const itemId = (product?.metadata?.item ?? 'unknown') as StripeItemType;
				logger.info(`Item ID resolved to: ${itemId}`);

				if (itemId === 'unknown') {
					logger.info('⚠️ EARLY EXIT: Unknown item type');
					return res.status(400).json({ error: 'unknown_item' });
				}

				// Item can be: prime, premium, silver, gold, diamond

				// Get customer
				logger.info(`Retrieving customer: ${invoice.customer}`);
				const customer = await stripe.customers.retrieve(invoice.customer as string) as Stripe.Customer;
				logger.info(`Customer metadata: ${JSON.stringify(customer.metadata)}`);

				const userId = customer.metadata?.userId;
				if (!userId) {
					logger.info('⚠️ EARLY EXIT: No userId in customer metadata');
					return res.status(400).json({ error: 'no_user_id' });
				}
				logger.info(`User ID: ${userId}`);

				logger.info(`Retrieving subscription: ${subscriptionId}`);
				const subscription = await stripe.subscriptions.retrieve(subscriptionId);
				logger.info(`Subscription metadata: ${JSON.stringify(subscription.metadata)}`);
				const oldSubId = subscription.metadata?.old_sub_id ?? null;
				const oldBotNumber = Number(subscription.metadata?.old_bot_number) || null;

				// Create lifecycle tracker for premium purchases
				const tracker = itemId === 'premium' ? new TransactionTracker({
					transactionId: subscription.metadata?.checkout_id || event.id,
					provider: 'stripe',
					itemId,
					userId,
					subId: subscriptionId,
				}) : undefined;

				try {
					tracker?.startStep('webhook_received');
					tracker?.completeStep({ eventId: event.id, invoiceId: invoice.id });

					logger.info(`Calling payOrderStripe with: ${JSON.stringify({
						userId, itemId, recurring: reccurring, subscriptionId, oldSubId, oldBotNumber
					})}`);
					const state = await payOrderStripe(userId, itemId, reccurring, subscriptionId, oldSubId, oldBotNumber, tracker);
					logger.info(`payOrderStripe returned: ${state}`);

					if (state === true) {
						committed = true; // grant applied — a retry after this must be deduped, not re-granted
						// Clear any payment failure tracking on successful payment
						const failureKey = `payment_failure:stripe:${subscriptionId}`;
						await redis.del(failureKey);
						logger.info(`Cleared payment failure tracking for: ${subscriptionId}`);

						// Success - clear webhook tracking using checkoutId from metadata
						const checkoutId = subscription.metadata?.checkout_id;
						if (checkoutId) {
							await markWebhookReceived('stripe', checkoutId);
						} else {
							// Fallback for subscriptions created before checkoutId was added
							await markWebhookReceivedByUser('stripe', userId, itemId);
						}

						await sendAlert({
							title: 'Subscription Delivered',
							description: `User ${userId} received ${itemId}`,
							color: AlertColors.SUCCESS,
							fields: [
								{ name: 'Type', value: itemId, inline: true },
								{ name: 'Sub ID', value: subscriptionId, inline: true }
							]
						});

						let customerTrack;
						if (['silver', 'gold', 'diamond'].includes(itemId)) {
							customerTrack = await prisma.customerTracking.findFirst({ where: { user_id: userId, is_membership: true } });
						} else {
							customerTrack = await prisma.customerTracking.findFirst({ where: { user_id: userId, is_membership: false } });
						}

						if (customerTrack) {
							await prisma.customerTracking.update({ where: { id: customerTrack.id }, data: { stripe_flow_completed_at: new Date() } });
						}

						return res.json({ received: true, delivered: true });
					}

					// Handle failures
					const summary = typeof state === 'object' ? state.response_summary : 'Unknown error';
					tracker?.setFailed('delivery', summary || 'Unknown error');

					// Transient failure - return 500 for automatic retry
					logger.error(`Delivery failed: ${summary}`);
					// No grant happened here; release the key so the provider's retry is re-processed.
					if (!committed) await redis.del(idempotencyKey);
					return res.status(500).json({ error: 'delivery_failed', retryable: true });
				} catch (invoiceErr: any) {
					tracker?.setFailed('invoice_paid_handler', invoiceErr.message || 'Unknown error');
					throw invoiceErr;
				} finally {
					if (tracker) {
						await tracker.finalize().catch(() => { });
					}
				}
			}
			case 'customer.subscription.deleted': {
				const subscription = event.data.object as Stripe.Subscription;
				logger.info(`Subscription deleted: ${subscription.id}`);

				const productId = subscription.items.data[0].plan.product;
				const products = await getProducts();
				const product = products.find(product => product.id === productId);
				const itemId = (product?.metadata?.item ?? 'unknown') as StripeItemType;

				// Get customer
				const customer = await stripe.customers.retrieve(subscription.customer as string) as Stripe.Customer;
				logger.info(`Customer metadata: ${JSON.stringify(customer.metadata)}`);
				const userId = customer.metadata?.userId;

				logger.info(`Subscription has item: ${itemId}`);
				logger.info(`Subscription has product: ${JSON.stringify(product)}`);

				if (itemId === 'unknown') {
					logger.info('Unknown item');
					return res.status(400).json({ error: 'unknown_item' });
				}

				const state = await deleteSubscription(subscription.id, userId, itemId);
				return res.json(state);
			}
			case 'customer.subscription.updated': {
				const subscription = event.data.object as Stripe.Subscription;
				logger.info(`Subscription updated: ${subscription.id}`);

				const productId = subscription.items.data[0].plan.product;
				const products = await getProducts();
				const product = products.find(product => product.id === productId);
				const itemId = (product?.metadata?.item ?? 'unknown') as StripeItemType;

				const customer = await stripe.customers.retrieve(subscription.customer as string) as Stripe.Customer;
				const userId = customer.metadata?.userId;

				if (!userId) {
					logger.info('No user ID found');
					return res.status(400).json({ error: 'no_user_id' });
				}

				if (subscription.cancel_at_period_end) {
					logger.info(`Subscription ${subscription.id} set to cancel at period end`);

					if (itemId === "prime") {
						await prisma.prime.updateMany({
							where: { sub_id: subscription.id, user: userId },
							data: { autorenew: false },
						});
					} else if (itemId === "premium") {
						await prisma.premium.updateMany({
							where: { sub_id: subscription.id, billing: userId },
							data: { autorenew: 0 },
						});
					} else if (["silver", "gold", "diamond"].includes(itemId)) {
						await prisma.user.update({
							where: { id: userId },
							data: { membership_autorenew: false },
						});
					}
				}

				return res.json({ received: true });
			}

			case 'charge.dispute.created': {
				try {
					const dispute = event.data.object as Stripe.Dispute;
					let customerId: string | null = null;
					let subscription: Stripe.Subscription | null = null;

					if (dispute.charge) {
						const charge = await stripe.charges.retrieve(dispute.charge as string);
						const invoice = await stripe.invoices.retrieve(charge.invoice as string);
						subscription = invoice.subscription as Stripe.Subscription;
						logger.info(`Subscription from dispute charge: ${JSON.stringify(subscription)}`);
						customerId = charge.customer as string;
					} else if (dispute.payment_intent) {
						const paymentIntent = await stripe.paymentIntents.retrieve(dispute.payment_intent as string);
						customerId = paymentIntent.customer as string;
					}

					const customer = await stripe.customers.retrieve(customerId!) as Stripe.Customer;
					const userId = customer.metadata.userId;

					const item = (subscription?.metadata?.item ?? 'unknown');

					if (item === "prime") {
						await prisma.prime.delete({
							where: { sub_id: subscription!.id }
						});
					} else if (item === "premium") {
						await prisma.premium.update({
							where: { sub_id: subscription!.id },
							data: {
								end: new Date(),
							}
						});
					} else if (["silver", "gold", "diamond"].includes(item)) {
						await prisma.user.update({
							where: { id: userId },
							data: {
								membership_end: null,
								membership_tier: 0
							}
						});
					}

					// blacklist user from buying again
					await prisma.user.update({
						where: { id: userId },
						data: {
							billing_blacklist: true
						}
					});
				} catch (err) {
					logger.error(`Internal error: ${err}`);
				}

				break;
			}
			case 'refund.updated': {
				const refundObj = event.data.object as Stripe.Refund;
				logger.info(`Refund updated: ${refundObj.id} ${refundObj.status}`);

				// Update refund status in Redis
				const refundStatusKey = `refund_status:${refundObj.id}`;
				const existingData = await redis.get(refundStatusKey);

				if (existingData) {
					const parsed = JSON.parse(existingData);
					parsed.status = refundObj.status;
					parsed.updated_at = new Date().toISOString();
					await redis.set(refundStatusKey, JSON.stringify(parsed), 'EX', 2592000);
					logger.info(`Refund status updated to: ${refundObj.status}`);
				}

				if (refundObj.status === 'failed') {
					await sendAlert({
						title: 'Refund Failed',
						description: 'A refund failed to process with the bank',
						color: AlertColors.ERROR,
						fields: [
							{ name: 'Refund ID', value: refundObj.id, inline: true },
							{ name: 'Reason', value: refundObj.failure_reason || 'Unknown', inline: true },
							{ name: 'Amount', value: `${(refundObj.amount / 100).toFixed(2)} ${refundObj.currency.toUpperCase()}`, inline: true }
						]
					});
				}

				break;
			}
			case 'charge.refunded': {
				logger.info('=== CHARGE REFUNDED ===');
				const charge = event.data.object as Stripe.Charge;
				const chargeId = charge.id;
				const refundAmount = charge.amount_refunded;

				logger.info(`Charge ID: ${chargeId}`);
				logger.info(`Refund amount: ${refundAmount}`);

				// Get customer ID and user ID
				let userId: string | null = null;
				if (charge.customer) {
					try {
						const customer = await stripe.customers.retrieve(charge.customer as string) as Stripe.Customer;
						userId = customer.metadata?.userId || null;
						logger.info(`User ID from customer: ${userId}`);
					} catch (e) {
						logger.warn('Could not retrieve customer');
					}
				}

				// Trace to subscription via invoice
				let subscriptionId: string | null = null;
				let itemId: StripeItemType = 'unknown';

				if (charge.invoice) {
					try {
						const invoice = await stripe.invoices.retrieve(charge.invoice as string);
						subscriptionId = invoice.subscription as string;
						logger.info(`Subscription ID from invoice: ${subscriptionId}`);

						if (subscriptionId) {
							const subscription = await stripe.subscriptions.retrieve(subscriptionId);
							const productId = subscription.items.data[0]?.plan?.product;
							if (productId) {
								const product = products.find(p => p.id === productId);
								itemId = (product?.metadata?.item ?? 'unknown') as StripeItemType;
							}
						}
					} catch (e) {
						logger.error(`Could not retrieve invoice/subscription: ${e}`);
					}
				}

				logger.info(`Item type: ${itemId}`);

				if (!subscriptionId) {
					logger.warn('No subscription ID found for refunded charge');
					await sendAlert({
						title: 'Refund - No Subscription Found',
						description: 'Stripe refund received but could not trace to subscription',
						color: AlertColors.WARNING,
						fields: [
							{ name: 'Charge ID', value: chargeId, inline: true },
							{ name: 'User ID', value: userId || 'N/A', inline: true },
							{ name: 'Amount', value: `${refundAmount / 100}`, inline: true }
						]
					});
					break;
				}

				let found = false;
				let subscriptionType = 'unknown';

				// 1. Check for Membership
				const membershipUser = await prisma.user.findFirst({
					where: { membership_sub_id: subscriptionId }
				});

				if (membershipUser) {
					found = true;
					subscriptionType = `membership-tier-${membershipUser.membership_tier}`;
					logger.info(`Found membership for user: ${membershipUser.id}`);

					await prisma.user.update({
						where: { id: membershipUser.id },
						data: {
							membership_end: null,
							membership_tier: 0,
							membership_period: 0,
							membership_sub_id: null
						}
					});
					logger.info(`Membership cancelled for user: ${membershipUser.id}`);
					userId = userId || membershipUser.id;
				}

				// 2. Check for Prime
				if (!found) {
					const primeRecord = await prisma.prime.findUnique({
						where: { sub_id: subscriptionId }
					});

					if (primeRecord) {
						found = true;
						subscriptionType = 'prime';
						logger.info(`Found prime for user: ${primeRecord.user}`);

						await prisma.prime.delete({
							where: { id: primeRecord.id }
						});
						logger.info(`Prime deleted for user: ${primeRecord.user}`);
						userId = userId || primeRecord.user;
					}
				}

				// 3. Check for Premium
				if (!found) {
					const premiumRecord = await prisma.premium.findUnique({
						where: { sub_id: subscriptionId }
					});

					if (premiumRecord) {
						found = true;
						subscriptionType = 'premium';
						logger.info(`Found premium bot #: ${premiumRecord.n}`);

						await prisma.premium.update({
							where: { n: premiumRecord.n },
							data: releasedPremiumData()
						});
						await releasePremium(premiumRecord.n, premiumRecord.serverid);

						await publishRestartPremium(premiumRecord.n, "stripe webhook");
						logger.info(`Premium cancelled, bot #: ${premiumRecord.n}`);
						userId = userId || premiumRecord.billing || premiumRecord.billing2 || null;
					}
				}

				if (!found) {
					logger.warn(`No subscription found for sub_id: ${subscriptionId}`);
				}

				// Send alert
				await sendAlert({
					title: found ? 'Subscription Refunded (Stripe)' : 'Refund - No DB Record Found',
					description: found
						? `User ${userId || 'unknown'} subscription was refunded and cancelled`
						: `Refund received but no matching subscription in database`,
					color: found ? AlertColors.WARNING : AlertColors.ERROR,
					fields: [
						{ name: 'Type', value: subscriptionType, inline: true },
						{ name: 'Sub ID', value: subscriptionId || 'N/A', inline: true },
						{ name: 'Charge ID', value: chargeId, inline: true },
						{ name: 'User ID', value: userId || 'N/A', inline: true }
					]
				});

				// Update refund status in Redis if we have a record
				// Note: charge.refunded fires when refund is created, not settled
				// Only mark as succeeded if the refund status is actually succeeded
				if (charge.refunds?.data?.[0]) {
					const latestRefund = charge.refunds.data[0];
					const stripeRefundId = latestRefund.id;
					const refundStatusKey = `refund_status:${stripeRefundId}`;
					const existingData = await redis.get(refundStatusKey);
					if (existingData) {
						const parsed = JSON.parse(existingData);
						// Only update to succeeded if Stripe confirms it
						parsed.status = latestRefund.status || 'pending';
						parsed.updated_at = new Date().toISOString();
						await redis.set(refundStatusKey, JSON.stringify(parsed), 'EX', 2592000);
						logger.info(`Refund status updated to: ${parsed.status}`);
					}
				}

				break;
			}
			case 'invoice.payment_failed': {
				const invoice = event.data.object as Stripe.Invoice;
				const subscriptionId = invoice.subscription as string;
				if (!subscriptionId) {
					logger.warn('invoice.payment_failed - no subscription ID');
					break;
				}

				logger.warn(`Payment failed for subscription: ${subscriptionId}`);

				// Get customer for user ID
				const customer = await stripe.customers.retrieve(invoice.customer as string) as Stripe.Customer;
				const userId = customer.metadata?.userId;

				// Track failure in Redis
				const failureKey = `payment_failure:stripe:${subscriptionId}`;
				const existingData = await redis.get(failureKey);

				let failureData: { first_failure_time: number; failure_count: number; last_failure_time: number; userId?: string };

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

				await redis.set(failureKey, JSON.stringify(failureData), 'EX', 604800); // 7-day TTL
				committed = true; // failure count persisted — a retry must not increment it again

				logger.info(`Payment failure tracked: ${subscriptionId}, count: ${failureData.failure_count}`);

				// Check if 3 consecutive days have passed since first failure
				const daysSinceFirstFailure = (Date.now() - failureData.first_failure_time) / (24 * 60 * 60 * 1000);

				if (daysSinceFirstFailure >= 3 || failureData.failure_count >= 3) {
					logger.info(`3-day limit reached for ${subscriptionId}, revoking...`);

					// Determine subscription type and revoke
					const productId = invoice.lines.data[0]?.price?.product;
					const product = products.find(p => p.id === productId);
					const itemId = product?.metadata?.item ?? 'unknown';

					await revokeSubscriptionForFailedPayment(subscriptionId, itemId, userId, 'stripe');

					// Cancel the Stripe subscription
					try {
						await stripe.subscriptions.cancel(subscriptionId);
						logger.info(`Cancelled Stripe subscription: ${subscriptionId}`);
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
							{ name: 'Provider', value: 'Stripe', inline: true },
							{ name: 'Days', value: Math.ceil(daysSinceFirstFailure).toString(), inline: true }
						]
					});
				}

				break;
			}
			default:
				logger.info(`Unhandled event type: ${event.type}`);
		}

		return res.json({ received: true });
	} catch (err) {
		logger.error(`Internal error: ${err}`);
		// Release the key ONLY if nothing irreversible committed — a post-commit throw keeps the key so
		// the provider's retry is deduped instead of re-applying the grant (double-billing).
		if (!committed) await redis.del(idempotencyKey);
		return res.status(500).json({ error: 'internal_error' });
	}
}
