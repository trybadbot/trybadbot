import { prisma } from '../base/prisma';
import { Logger } from '../base/logger';
import { releasePremium, releasedPremiumData } from './premiumLifecycle';
import { publishRestartPremium } from "./publishRestartPremium";

const logger = Logger.get('RevokeSubscription');

/**
 * Revokes a subscription after 3 consecutive days of payment failure.
 * Handles Premium, Prime, and Membership subscriptions.
 */
export async function revokeSubscriptionForFailedPayment(
    subscriptionId: string,
    itemId: string,
    userId: string | null | undefined,
    provider: 'stripe' | 'paypal'
): Promise<void> {
    const subIdField = provider === 'stripe' ? 'sub_id' : 'paypal_sub_id';
    const membershipSubIdField = provider === 'stripe' ? 'membership_sub_id' : 'paypal_membership_sub_id';

    // 1. Check and revoke Membership
    if (['silver', 'gold', 'diamond', 'probot-membership-silver', 'probot-membership-gold', 'probot-membership-diamond'].includes(itemId)) {
        const user = await prisma.user.findFirst({
            where: { [membershipSubIdField]: subscriptionId }
        });

        if (user) {
            await prisma.user.update({
                where: { id: user.id },
                data: {
                    membership_tier: 0,
                    membership_end: null,
                    membership_period: 0,
                    membership_autorenew: false,
                    membership_sub_id: null,
                    paypal_membership_sub_id: null
                }
            });
            logger.info(`Membership revoked for user: ${user.id}`);
            return;
        }
    }

    // 2. Check and revoke Prime
    if (itemId === 'prime' || itemId === 'probot-bot-prime') {
        const prime = await prisma.prime.findFirst({
            where: { [subIdField]: subscriptionId }
        });

        if (prime) {
            await prisma.prime.delete({ where: { id: prime.id } });
            logger.info(`Prime deleted for user: ${prime.user}`);
            return;
        }
    }

    // 3. Check and revoke Premium
    if (itemId === 'premium' || itemId === 'probot-bot-premium') {
        const premium = await prisma.premium.findFirst({
            where: { [subIdField]: subscriptionId }
        });

        if (premium) {
            await prisma.premium.update({
                where: { n: premium.n },
                data: releasedPremiumData()
            });
            await releasePremium(premium.n, premium.serverid);

            // Notify bot to restart
            await publishRestartPremium(premium.n, "subscription revoke");
            logger.info(`Premium revoked, bot #: ${premium.n}`);
            return;
        }
    }

    // Fallback: search by user ID if subscription ID didn't match
    if (userId) {
        // Try membership by user ID
        const user = await prisma.user.findUnique({ where: { id: userId } });
        if (user && user.membership_tier > 0) {
            await prisma.user.update({
                where: { id: userId },
                data: {
                    membership_tier: 0,
                    membership_end: null,
                    membership_period: 0,
                    membership_autorenew: false,
                    membership_sub_id: null,
                    paypal_membership_sub_id: null
                }
            });
            logger.info(`Membership revoked by user ID: ${userId}`);
            return;
        }

        // Try Prime by user ID
        const prime = await prisma.prime.findFirst({ where: { user: userId } });
        if (prime) {
            await prisma.prime.delete({ where: { id: prime.id } });
            logger.info(`Prime deleted by user ID: ${userId}`);
            return;
        }

        // Try Premium by billing user ID
        const premium = await prisma.premium.findFirst({
            where: { OR: [{ billing: userId }, { billing2: userId }] }
        });
        if (premium) {
            await prisma.premium.update({
                where: { n: premium.n },
                data: releasedPremiumData()
            });
            await releasePremium(premium.n, premium.serverid);
            await publishRestartPremium(premium.n, "subscription revoke");
            logger.info(`Premium revoked by user ID: ${userId}`);
        }
    }
}
