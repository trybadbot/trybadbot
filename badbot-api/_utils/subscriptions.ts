import { Coupon, Order, OrderItem } from "@prisma/client";
import { redis } from "../base/redis";
import { signPublish } from "./internalSign";
import { prisma } from "../base/prisma";
import moment from "moment";
import { Logger } from "../base/logger";
import Stripe from "stripe";
import { differenceInDays } from "date-fns";
import { retryPrismaOperation } from "./utils";
import { AlertColors, sendAlert } from "./alerts";
import { TransactionTracker } from "./transactionTracker";
import { releasePremium, releasedPremiumData } from "./premiumLifecycle";
import { clearGrace, newPendingBotid } from "./premiumState";
import { publishRestartPremium } from "./publishRestartPremium";

const logger = Logger.get('Subscriptions');


export type StripeItemType = "prime" | "premium" | "silver" | "gold" | "diamond" | "unknown";

export const deleteSubscription = async (subscriptionId: string, userId: string, itemId: StripeItemType) => {
  if (itemId === "prime") {
    const prime = await prisma.prime.findFirst({ where: { sub_id: subscriptionId, user: userId } });
    if (!prime) {
      logger.info(`Prime subscription not found user ${userId} sub_id ${subscriptionId}`);
      return { approved: false, response_summary: `Prime subscription not found for user ${userId} sub_id ${subscriptionId}` };
    }
    await prisma.prime.delete({ where: { id: prime.id } });
    logger.info(`Prime subscription deleted for user ${userId}`);
    return { approved: true, response_summary: `Prime subscription deleted for user ${userId}` };
  } else if (itemId === "premium") {
    const premium = await prisma.premium.findFirst({ where: { sub_id: subscriptionId, billing: userId } });
    if (!premium) {
      logger.info(`Premium subscription not found for user ${userId} sub_id ${subscriptionId}`);
      return { approved: false, response_summary: `Premium subscription not found for user ${userId} sub_id ${subscriptionId}` };
    }

    await retryPrismaOperation(() =>
      prisma.premium.update({
        where: { n: premium.n },
        data: releasedPremiumData(),
      })
    );
    await releasePremium(premium.n, premium.serverid);

    const subscriberCount = await redis.publish("restart_premium", signPublish(JSON.stringify({ botnumber: premium.n })));
    if (subscriberCount === 0) {
      logger.error(`[CRITICAL] restart_premium published but 0 subscribers for bot #${premium.n}`);
      await sendAlert({
        title: 'CRITICAL: No Bot Restart Handler',
        description: `Premium bot #${premium.n} signal sent but no handler received it. Manual start may be needed.`,
        color: AlertColors.ERROR,
        fields: [
          { name: 'Bot Number', value: String(premium.n), inline: true },
          { name: 'User', value: userId, inline: true },
          { name: 'Sub ID', value: subscriptionId, inline: true }
        ]
      });
    }
    logger.info(`Premium #${premium.n} canceled for user ${userId}`);

    return { approved: true, response_summary: `Premium #${premium.n} canceled for user ${userId}` };

  } else if (['silver', 'gold', 'diamond'].includes(itemId)) {
    await retryPrismaOperation(() =>
      prisma.user.update({
        where: { id: userId },
        data: {
          membership_end: null,
          membership_tier: 0,
          membership_period: 0,
          membership_sub_id: null
        }
      })
    );

    logger.info(`Membership subscription deleted for user ${userId}`);
    return { approved: true, response_summary: `Membership subscription deleted for user ${userId}` };
  }

  return { approved: false, response_summary: `Unknown item type ${itemId}` };
}


export const payOrderStripe = async (userId: string, itemId: StripeItemType, recurring: Stripe.Price.Recurring, subId: string, oldSubId?: string | null, oldBotNumber?: number | null, tracker?: TransactionTracker) => {
  logger.info(`payOrderStripe initiated: user=${userId} item=${itemId} sub=${subId}`);

  logger.debug(`Looking up user: ${userId}`);
  tracker?.startStep('user_lookup', { userId });
  let user = await prisma.user.findUnique({ where: { id: userId } });
  logger.debug(`User lookup result: found=${!!user} id=${user?.id} tier=${user?.membership_tier}`);
  if (user) {
    tracker?.completeStep({ found: true });
  } else {
    tracker?.completeStep({ found: false });
  }

  if (!user && itemId === 'premium') {
    tracker?.failStep('User not found in database');
    return { approved: false, response_summary: `User ${userId} not found in database` };
  }

  logger.debug('Processing item type:', itemId);
  if (itemId === 'prime') {
    logger.info('PROCESSING PRIME');
    let myDate = moment();
    logger.debug(`Looking for existing prime: ${subId}`);
    let current = await prisma.prime.findUnique({ where: { sub_id: subId } });
    logger.debug(`Existing prime result: found=${!!current} id=${current?.id}`);

    // find the old sub
    if (!current && oldSubId) {
      // current sub is not found, try to find the old sub
      const oldSub = await prisma.prime.findFirst({ where: { OR: [{ id: oldSubId }, { paypal_sub_id: oldSubId }] } });

      // create a new sub
      if (oldSub) {
        const oldData = { ...oldSub, id: undefined, paypal_sub_id: null };
        delete oldData.id;

        current = await prisma.prime.create({
          data: {
            ...oldData,
            sub_id: subId,
          },
        });

        // end the old sub
        await prisma.prime.delete({ where: { id: oldSub.id } });
      }
    }

    if (current && moment(current.end).isAfter()) myDate = moment(current.end);
    let endDate = moment(myDate).add(recurring?.interval_count, recurring?.interval).toDate();
    if (current) {
      current = await retryPrismaOperation(() =>
        prisma.prime.update({ where: { id: current!.id }, data: { end: endDate } })
      );
    } else {
      current = await retryPrismaOperation(() =>
        prisma.prime.create({ data: { sub_id: subId, autorenew: true, user: userId, end: endDate, period: recurring?.interval === 'year' ? 2 : 1 } })
      );
    }
  } else if (itemId === 'premium') {
    logger.info(`PROCESSING PREMIUM: user=${userId} sub=${subId}`);

    let myDate = moment();
    tracker?.startStep('find_existing_premium', { subId });
    let premium = await prisma.premium.findFirst({ where: { sub_id: subId } });
    if (premium) {
      tracker?.completeStep({ found: true, botNumber: premium.n });
    } else {
      tracker?.completeStep({ found: false });
    }
    if (!premium) {
      // if we have an old sub, use guildId to find the premium
      if (oldSubId || oldBotNumber) {
        tracker?.startStep('find_by_old_sub', { oldSubId, oldBotNumber });
        // this wont work for checkout com subs
        if (oldSubId !== null && oldSubId !== undefined) {
          premium = await prisma.premium.findFirst({ where: { OR: [{ sub_id: oldSubId }, { paypal_sub_id: oldSubId }] } });
        }

        if (!premium && oldBotNumber) {
          // likely a checkout com sub
          premium = await prisma.premium.findFirst({ where: { n: oldBotNumber } });
        }
        if (premium) {
          tracker?.completeStep({ found: true, botNumber: premium.n });
        } else {
          tracker?.completeStep({ found: false });
        }
      } else {
        tracker?.skipStep('find_by_old_sub', 'No oldSubId or oldBotNumber provided');
      }

      // There is no pool to allocate from any more: the subscription gets its own row here and the
      // customer links their bot token afterwards. No restart_premium — there is nothing to start yet.
      if (!premium) {
        tracker?.startStep('create_premium_row');
        const created = await retryPrismaOperation(() =>
          prisma.premium.create({
            data: {
              billing: user?.id,
              end: moment().add(recurring?.interval_count, recurring?.interval).toDate(),
              period: recurring?.interval == 'year' ? 2 : 1,
              sub_id: subId,
              botid: newPendingBotid(),
              enabled_intents: 0
            }
          })
        );
        tracker?.completeStep({ botNumber: created.n });
        logger.info(`success gave user ${itemId} ${subId} — premium #${created.n} created, awaiting customer token`);
        return true;
      }
    }

    if (premium && moment(premium.end).isAfter()) myDate = moment(premium.end);
    let endDate = moment(myDate).add(recurring?.interval_count, recurring?.interval).toDate();

    const premiumBotNumber = premium.n;
    tracker?.startStep('update_premium_record', { botNumber: premiumBotNumber, endDate });
    await retryPrismaOperation(() =>
      // grace_until must be cleared: a renewal landing inside the grace window would otherwise have
      // its live token purged by the bot's grace cron a few days later.
      prisma.premium.update({ where: { n: premiumBotNumber }, data: { billing: user?.id, end: endDate, period: recurring?.interval == 'year' ? 2 : 1, sub_id: subId, paypal_sub_id: null } })
    );
    await clearGrace(premiumBotNumber);
    const subscriberCount2 = await redis.publish("restart_premium", signPublish(JSON.stringify({ botnumber: premiumBotNumber })));
    if (subscriberCount2 === 0) {
      logger.error(`[CRITICAL] restart_premium published but 0 subscribers for bot #${premiumBotNumber}`);
      await sendAlert({
        title: 'CRITICAL: No Bot Restart Handler',
        description: `Premium bot #${premiumBotNumber} renewed but no handler received restart signal. Manual start may be needed.`,
        color: AlertColors.ERROR,
        fields: [
          { name: 'Bot Number', value: String(premiumBotNumber), inline: true },
          { name: 'User', value: userId, inline: true },
          { name: 'Sub ID', value: subId, inline: true }
        ]
      });
    }
  } else if (['silver', 'gold', 'diamond'].includes(itemId)) {
    logger.info(`PROCESSING MEMBERSHIP: ${itemId}`);

    let myDate = moment();
    logger.debug(`Looking up user for membership: ${userId}`);
    const user = await prisma.user.findUnique({ where: { id: userId } });
    logger.debug(`User found result: found=${!!user} id=${user?.id} tier=${user?.membership_tier}`);
    if (!user) {
      await sendAlert({
        title: 'CRITICAL: User Not Found',
        description: `Membership payment received but user doesn't exist in DB`,
        color: AlertColors.ERROR,
        fields: [
          { name: 'User ID', value: userId, inline: true },
          { name: 'Item', value: itemId, inline: true },
          { name: 'Sub ID', value: subId, inline: true },
          { name: 'Provider', value: 'Stripe', inline: true }
        ]
      });
      return { approved: false, response_summary: 'User not found in database' };
    }

    if (user && moment(user.membership_end).isAfter()) myDate = moment(user.membership_end);
    myDate = moment(myDate).add(recurring?.interval_count, recurring?.interval);

    let membership_tier: number | null = null;
    switch (itemId) {
      case 'silver':
        membership_tier = 1001;
        break;

      case 'gold':
        membership_tier = 1002;
        break;

      case 'diamond':
        membership_tier = 1003;
        break;

      default:
        logger.error(`Invalid membership tier: ${itemId}`);
        return false;
    }

    const membership_period = recurring?.interval === 'year' ? 2 : 1;
    logger.debug(`Membership data details: tier=${membership_tier} period=${membership_period} end=${myDate.toDate()}`);

    if (membership_tier === null) {
      logger.error('Membership tier is null');
      return false;
    }

    const finalMembershipTier = membership_tier;
    logger.debug('Updating user with membership data...');
    await retryPrismaOperation(() =>
      prisma.user.update({
        where: { id: user.id },
        data: {
          membership_end: myDate.toDate(),
          membership_tier: finalMembershipTier,
          membership_period,
          membership_sub_id: subId
        }
      })
    );
    logger.info('User membership updated successfully');
  }
  logger.info(`success gave user ${itemId} ${subId}`);

  return true;
};

export const payOrder = async (order: Order & { items: OrderItem[], coupon: Coupon | null }) => {

  let item = order.items[0];
  let myDate = moment();

  logger.info(`paying order: ${order.id}`);
  if (order.items[0] && order.items[0].type === "verify") return true;

  let user = await prisma.user.findUnique({ where: { id: order.user_id } });

  await prisma.order.update({
    where: {
      id: order.id,
    },
    data: {
      status: 5
    },
  });

  logger.info(`paid ${item.price} for ${item.type} ${item.item}`);

  if (item.item === 5) {

    await prisma.user.update({
      where: { id: order.user_id },
      data: { balance: { increment: Number(item.price) } }
    });
  }
  if (item.item === 1) {

    let current = item.type === "renew" && item.sub_id ? await prisma.prime.findUnique({ where: { id: item.sub_id } }) : undefined;
    if (current && moment(current.end).isAfter()) myDate = moment(current.end);
    let endDate = moment(myDate).add(1, item["period"] === 2 ? "year" : "month").toDate();
    if (current) {
      await retryPrismaOperation(() =>
        prisma.prime.update({ where: { id: current!.id }, data: { end: endDate } })
      );
    } else {
      await retryPrismaOperation(() =>
        prisma.prime.create({ data: { autorenew: true, user: order.user_id, end: endDate, period: item["period"] === 2 ? 2 : 1, sub_id: item.sub_id || undefined } })
      );
    }

  }
  if (item.item === 2) {
    let sub = item.type === "upgrade" && item.sub_id ? await prisma.prime.findUnique({ where: { id: item.sub_id } }) : undefined;
    if (sub) await prisma.prime.delete({ where: { id: sub.id } });
    // A renewal resolves the existing row; anything else creates one for the customer to link a bot to.
    const premium = item.type === "renew" && item.sub_id
      ? await prisma.premium.findUnique({ where: { n: parseInt(item.sub_id) } })
      : await prisma.premium.create({
        data: { billing: user?.id, end: myDate.toDate(), botid: newPendingBotid(), enabled_intents: 0 },
      });
    if (!premium) {
      logger.error(`No Premium bot has been found for order ${order.id}`);
      return { approved: false, response_summary: "No premium row could be resolved" };
    }
    if (item.type === "renew" && moment(premium.end).isAfter()) myDate = moment(premium.end);
    if (item.type === "upgrade") myDate = moment(sub?.end);
    if (["new", "renew"].includes(item.type)) myDate = moment(myDate).add(1, item["period"] === 2 ? "year" : "month");

    await retryPrismaOperation(() =>
      prisma.premium.update({ where: { n: premium.n }, data: { billing: user?.id, end: myDate.toDate(), period: item["period"] === 2 ? 2 : 1, sub_id: item.sub_id || undefined } })
    );

    await publishRestartPremium(premium.n, "subscription update");
  }
  if ([1001, 1002, 1003].includes(item.item)) {
    const item = order.items[0];
    let myDate = moment();
    const user = await prisma.user.findUnique({ where: { id: order.user_id } });
    if (!user) return false;

    if (user && moment(user.membership_end).isAfter()) myDate = moment(user.membership_end);
    if (["new", "renew"].includes(item.type)) myDate = moment(myDate).add(1, item["period"] === 2 ? "year" : "month");
    await retryPrismaOperation(() =>
      prisma.user.update({
        where: { id: user.id },
        data: {
          membership_end: myDate.toDate(),
          membership_tier: item.item,
          membership_period: item.period || 1
        }
      })
    )
  }
  logger.info(`success gave user ${item.type} ${item.item}`);

  return true;
}

function enforceMaxEndDate(
  baseDate: Date,
  recurring: Paypal.RecurringData
): Date {
  const now = moment();
  let maxEnd: moment.Moment | null = null;

  if (recurring.interval === 'month' && recurring.interval_count === 1) {
    maxEnd = now.clone().add(1, 'month');
  } else if (recurring.interval === 'year' && recurring.interval_count === 1) {
    maxEnd = now.clone().add(1, 'year');
  }

  if (maxEnd && moment(baseDate).isAfter(maxEnd)) {
    return maxEnd.toDate();
  }
  return baseDate;
}

export const payOrderPaypal = async (userId: string, itemId: Paypal.PaypalItemType, recurring: Paypal.RecurringData, subId: string, startDate: Date, oldSubId?: string | null, oldBotNumber?: number | null, tracker?: TransactionTracker) => {
  logger.info(`payOrderPaypal initiated: user=${userId} item=${itemId} sub=${subId}`);

  logger.debug(`Checking subscription ownership...`);
  tracker?.startStep('ownership_check', { userId, oldSubId, oldBotNumber });
  const userOwns = await userOwnsSubscription(userId, oldSubId, oldBotNumber);
  logger.debug(`Ownership check result: ${userOwns}`);
  if (!userOwns) {
    tracker?.failStep(`User ${userId} does not own ${oldSubId} or ${oldBotNumber}`);
    logger.warn(`EARLY EXIT: User ${userId} does not own subscription ${subId}`);
    return {
      approved: false,
      response_summary: `User ${userId} does not own ${oldSubId} or ${oldBotNumber}`
    };
  }
  tracker?.completeStep({ owns: true });

  const invalidStartDateMessage = "Invalid start date";
  const now = new Date();
  logger.debug(`Looking up user: ${userId}`);
  tracker?.startStep('user_lookup', { userId });
  let user = await prisma.user.findUnique({ where: { id: userId } });
  logger.debug(`User found: found=${!!user} id=${user?.id}`);
  tracker?.completeStep({ found: !!user });

  const calculateEndDate = (currentEnd?: Date | null) => {
    let baseDate = currentEnd && moment(currentEnd).isAfter(now)
      ? moment(currentEnd)
      : moment(now);

    let endDate = baseDate.add(recurring.interval_count, recurring.interval).toDate();

    return enforceMaxEndDate(endDate, recurring);
  };

  if (!user && (itemId === 'probot-bot-premium' || itemId === 'bot-premium' || itemId === 'premium')) {
    tracker?.failStep('User not found in database');
    return { approved: false, response_summary: `User ${userId} not found in database` };
  }

  logger.debug('Processing item type:', itemId);
  if (itemId === 'probot-bot-prime' || itemId === 'bot-prime' || itemId === 'prime') {
    logger.info('PROCESSING PRIME (PayPal)');
    logger.debug(`Looking for existing prime: ${subId}`);
    let current = await prisma.prime.findFirst({ where: { paypal_sub_id: subId } });
    logger.debug(`Existing prime result: found=${!!current} id=${current?.id}`);

    if (!current && oldSubId) {
      const oldSub = await prisma.prime.findFirst({
        where: { OR: [{ id: oldSubId }, { sub_id: oldSubId }, { paypal_sub_id: oldSubId }] }
      });
      if (oldSub) {
        if (!acceptableStartDate(oldSub.end, startDate)) {
          return { approved: false, response_summary: `${invalidStartDateMessage} for prime ${oldSub.id}` };
        }
        const oldData = { ...oldSub, id: undefined, sub_id: null };
        delete oldData.id;
        current = await prisma.prime.create({
          data: {
            ...oldData,
            paypal_sub_id: subId,
          },
        });
        await prisma.prime.delete({ where: { id: oldSub.id } });
      }
    }

    const isExpired = current?.end && now > current.end;
    if (!current || isExpired) {
      if (!acceptableStartDate(now, startDate)) {
        return { approved: false, response_summary: `${invalidStartDateMessage} for prime, passed ${startDate}` };
      }
    }

    const endDate = calculateEndDate(current?.end);

    if (current) {
      await retryPrismaOperation(() =>
        prisma.prime.update({ where: { id: current!.id }, data: { end: endDate } })
      );
    } else {
      await retryPrismaOperation(() =>
        prisma.prime.create({
          data: {
            paypal_sub_id: subId,
            autorenew: true,
            user: userId,
            end: endDate,
            period: recurring.interval === 'year' ? 2 : 1
          }
        })
      );
    }

  } else if (itemId === 'probot-bot-premium' || itemId === 'bot-premium' || itemId === 'premium') {
    logger.info(`PROCESSING PREMIUM (PayPal): user=${userId} sub=${subId}`);
    tracker?.startStep('find_existing_premium', { paypal_sub_id: subId });
    let premium = await prisma.premium.findFirst({ where: { paypal_sub_id: subId } });
    if (premium) {
      tracker?.completeStep({ found: true, botNumber: premium.n });
    } else {
      tracker?.completeStep({ found: false });
    }

    const isPremiumExpired = premium?.end && now > premium.end;

    if (!premium || isPremiumExpired) {
      if (oldSubId || oldBotNumber) {
        tracker?.startStep('find_by_old_sub', { oldSubId, oldBotNumber });
        if (oldSubId) {
          premium = await prisma.premium.findFirst({ where: { sub_id: oldSubId } });
        }
        if (!premium && oldBotNumber) {
          premium = await prisma.premium.findFirst({ where: { n: oldBotNumber } });
        }
        if (premium) {
          tracker?.completeStep({ found: true, botNumber: premium.n });
        } else {
          tracker?.completeStep({ found: false });
        }
      } else {
        tracker?.skipStep('find_by_old_sub', 'No oldSubId or oldBotNumber provided');
      }

      const stillInactive = !premium || (premium.end && now > premium.end);
      if (stillInactive) {
        tracker?.startStep('validate_start_date', { startDate });
        if (!acceptableStartDate(now, startDate)) {
          tracker?.failStep(`Invalid start date: passed ${startDate} but bot date is ${now}`);
          return { approved: false, response_summary: `${invalidStartDateMessage} for premium passed ${startDate}` };
        }
        tracker?.completeStep({ targetPremiumDate: now, accepted: true });
      }

      // There is no pool to allocate from any more: the subscription gets its own row here and the
      // customer links their bot token afterwards. No restart_premium — there is nothing to start yet.
      if (!premium) {
        tracker?.startStep('create_premium_row');
        const created = await retryPrismaOperation(() =>
          prisma.premium.create({
            data: {
              billing: user?.id,
              end: calculateEndDate(null),
              period: recurring.interval == 'year' ? 2 : 1,
              paypal_sub_id: subId,
              botid: newPendingBotid(),
              enabled_intents: 0
            }
          })
        );
        tracker?.completeStep({ botNumber: created.n });
        logger.info(`success gave user ${itemId} ${subId} — premium #${created.n} created, awaiting customer token`);
        return true;
      }
    }

    const endDate = calculateEndDate(premium?.end);
    const premiumBotNumber = premium.n;

    tracker?.startStep('update_premium_record', { botNumber: premiumBotNumber, endDate });
    await retryPrismaOperation(() =>
      prisma.premium.update({
        where: { n: premiumBotNumber },
        data: {
          billing: user?.id,
          end: endDate,
          period: recurring.interval == 'year' ? 2 : 1,
          paypal_sub_id: subId
        }
      })
    );
    await clearGrace(premiumBotNumber);
    const ppRenewSubCount = await redis.publish("restart_premium", signPublish(JSON.stringify({ botnumber: premiumBotNumber })));
    if (ppRenewSubCount === 0) {
      logger.error(`[CRITICAL] restart_premium published but 0 subscribers for bot #${premiumBotNumber}`);
      await sendAlert({
        title: 'CRITICAL: No Bot Restart Handler',
        description: `Premium bot #${premiumBotNumber} renewed (PayPal) but no handler received restart signal. Manual start may be needed.`,
        color: AlertColors.ERROR,
        fields: [
          { name: 'Bot Number', value: String(premiumBotNumber), inline: true },
          { name: 'User', value: userId, inline: true },
          { name: 'Sub ID', value: subId, inline: true }
        ]
      });
    }

  } else if (['probot-membership-silver', 'probot-membership-gold', 'probot-membership-diamond', 'membership-silver', 'membership-gold', 'membership-diamond'].includes(itemId)) {
    logger.info(`PROCESSING MEMBERSHIP (PayPal): ${itemId}`);
    if (!user) {
      logger.warn(`EARLY EXIT: User not found in database: ${userId}`);
      await sendAlert({
        title: 'CRITICAL: User Not Found',
        description: `Membership payment received but user doesn't exist in DB`,
        color: AlertColors.ERROR,
        fields: [
          { name: 'User ID', value: userId, inline: true },
          { name: 'Item', value: itemId, inline: true },
          { name: 'Sub ID', value: subId, inline: true },
          { name: 'Provider', value: 'PayPal', inline: true }
        ]
      });
      return { approved: false, response_summary: 'User not found in database' };
    }

    const isMembershipExpired = !user.membership_end || now > user.membership_end;
    if (isMembershipExpired) {
      logger.debug(`Membership expired or new: now=${now} start=${startDate}`);
      if (!acceptableStartDate(now, startDate)) {
        logger.warn(`EARLY EXIT: Invalid start date: now=${now} start=${startDate}`);
        return { approved: false, response_summary: `${invalidStartDateMessage} for membership of user ${user.id}` };
      }
    }

    const endDate = calculateEndDate(user.membership_end);
    logger.debug(`Calculated end date: ${endDate}`);

    let membership_tier: number | null = null;
    switch (itemId) {
      case 'probot-membership-silver':
      case 'membership-silver':
        membership_tier = 1001;
        break;

      case 'probot-membership-gold':
      case 'membership-gold':
        membership_tier = 1002;
        break;

      case 'probot-membership-diamond':
      case 'membership-diamond':
        membership_tier = 1003;
        break;

      default:
        logger.error(`Invalid membership tier: ${itemId}`);
        return false;
    }

    const membership_period = recurring.interval === 'year' ? 2 : 1;
    logger.debug(`Membership details matched: tier=${membership_tier} period=${membership_period}`);

    if (membership_tier === null) {
      logger.error('Membership tier is null');
      return false;
    }

    const finalMembershipTier = membership_tier;
    const userIdForUpdate = user.id;
    logger.debug('Updating user with membership data (PayPal)...');
    await retryPrismaOperation(() =>
      prisma.user.update({
        where: { id: userIdForUpdate },
        data: {
          membership_end: endDate,
          membership_tier: finalMembershipTier,
          membership_period,
          membership_sub_id: null,
          paypal_membership_sub_id: subId
        }
      })
    );
    logger.info('User membership updated successfully (PayPal)');
  }

  logger.info(`success gave user ${itemId} ${subId}`);
  return true;
};



function acceptableStartDate(existingStartDate: Date, newSubStartDate: Date): boolean {
  const today = new Date();
  const daysFromExisting = differenceInDays(newSubStartDate, existingStartDate);
  const daysFromToday = differenceInDays(newSubStartDate, today);
  return daysFromExisting >= -1 && daysFromToday >= -1;
}

async function userOwnsSubscription(userId: string, subId?: string | null, botNumber?: number | null): Promise<boolean> {
  if (subId) {
    const premiumSub = await prisma.premium.findFirst({ where: { OR: [{ paypal_sub_id: subId }, { sub_id: subId }] } });
    if (premiumSub && premiumSub.billing !== userId) {
      return false;
    }
    const primeSub = await prisma.prime.findFirst({ where: { OR: [{ id: subId }, { paypal_sub_id: subId }, { sub_id: subId }] } });
    if (primeSub && primeSub.user !== userId) {
      return false;
    }
  }
  if (botNumber) {
    const premiumSub = await prisma.premium.findFirst({ where: { n: botNumber } });
    if (premiumSub && premiumSub.billing !== userId) {
      return false;
    }
  }
  return true;
}