import { sendEmail } from "../../_utils/emails";
import { prisma } from "../../base/prisma";
import { redis } from "../../base/redis";
import { signPublish } from "../../_utils/internalSign";
import configs from "../../configs";
import { Logger } from "../../base/logger";

const logger = Logger.get('CustomerTracking');

export async function fetchAndInsertCustomersMemberships(sampleSize: number): Promise<number> {

  const users: any = await prisma.$queryRaw`
    SELECT DISTINCT
      u.id as "userId",
      u.email as "userEmail"
    FROM "users" u
    WHERE 
      u.membership_sub_id IS NULL
      AND u.membership_end BETWEEN NOW() - INTERVAL '1 MONTH' AND NOW() + INTERVAL '14 days'
      AND NOT EXISTS (
        SELECT 1
        FROM "payment_methods" pm
        WHERE pm.user_id = u.id
        AND pm.scheme = 'paypal'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM "customer_tracking" ct
        WHERE ct.user_id = u.id AND ct.is_membership = true
      )
      AND u.email IS NOT NULL
    LIMIT ${sampleSize}`;

  logger.info(`Will sample ${users.length} users`);

  const promises = users.map((user: any) => {
    logger.debug(`Processing user ${user.userId}`);

    return Promise.all([
      prisma.customerTracking.create({
        data: {
          user_id: user.userId,
          user_email: user.userEmail,
          guild_id: null,
          premium_guild_id: null,
          is_membership: true,
          message_type: 'email',
          message_sent_at: null,
          message_opened_at: null,
          link_clicked_at: null,
          stripe_flow_started_at: null,
          stripe_flow_completed_at: null,
        },
      }),
      prisma.customerTracking.create({
        data: {
          user_id: user.userId,
          user_email: user.userEmail,
          guild_id: null,
          premium_guild_id: null,
          is_membership: true,
          message_type: 'discord',
          message_sent_at: null,
          message_opened_at: null,
          link_clicked_at: null,
          stripe_flow_started_at: null,
          stripe_flow_completed_at: null,
        },
      })
    ]);
  });

  await Promise.all(promises);

  return users.length;
}

export async function fetchAndInsertCustomerBots(sampleSize: number): Promise<number> {

  const users: any = await prisma.$queryRaw`
    SELECT DISTINCT
      u.id as "userId",
      u.email as "userEmail",
      p.serverid as "premiumGuildId",
      p."end" as "premiumEndsAt",
      pr.guild as "primeGuildId",
      pr."end" as "primeEndsAt"
    FROM "users" u
    LEFT JOIN "premium" p ON u.id = p.billing
    LEFT JOIN "prime" pr ON u.id = pr."user"
    WHERE (
      (p.sub_id IS NULL AND p.paypal_sub_id IS NULL AND p.end BETWEEN NOW() - INTERVAL '1 MONTH' AND NOW() + INTERVAL '2 years')
      OR
      (pr.sub_id IS NULL AND pr.paypal_sub_id IS NULL AND pr.end BETWEEN NOW() - INTERVAL '1 MONTH' AND NOW() + INTERVAL '2 years')
    )
    AND NOT EXISTS (
      SELECT 1
      FROM "customer_tracking" ct
      WHERE ct.user_id = u.id AND ct.is_membership = false
    )
    AND u.email IS NOT NULL
    LIMIT ${sampleSize}`;

  logger.info(`Will sample ${users.length} users`);

  const promises = users.map((user: any) => {
    return Promise.all([
      prisma.customerTracking.create({
        data: {
          user_id: user.userId,
          user_email: user.userEmail,
          guild_id: user.primeGuildId || null,
          premium_guild_id: user.premiumGuildId || null,
          message_type: 'email',
          message_sent_at: null,
          message_opened_at: null,
          link_clicked_at: null,
          stripe_flow_started_at: null,
          stripe_flow_completed_at: null,
        },
      }),
      prisma.customerTracking.create({
        data: {
          user_id: user.userId,
          user_email: user.userEmail,
          guild_id: user.primeGuildId || null,
          premium_guild_id: user.premiumGuildId || null,
          message_type: 'discord',
          message_sent_at: null,
          message_opened_at: null,
          link_clicked_at: null,
          stripe_flow_started_at: null,
          stripe_flow_completed_at: null,
        },
      })
    ]);
  });

  await Promise.all(promises);

  return users.length;
}


export async function sendTrackingEmails(subject?: string, text?: string, memberships: boolean = false): Promise<number> {
  
  let trackings;

  if(memberships === true) {
    trackings = await prisma.customerTracking.findMany({ where: { message_sent_at: null, message_type: 'email', is_membership: true }});
  } else {
    trackings = await prisma.customerTracking.findMany({ where: { message_sent_at: null, message_type: 'email', is_membership: false }});
  }

  let processedEmails = 0;

  if (!trackings || trackings.length === 0) {
    return processedEmails;
  }


  const subjectPayload = subject ? subject : "An email from Badbot";
  const textPayload = text ? text : '';

  const promises = trackings.map(async (tracking) => {

    const htmlPayload = `<img src="${configs.pixel_url}?userId=${tracking.user_id}&source=email&membership=${memberships}">`;

    let targetUrl = memberships === true ? configs.upgrade_membership_payment_url : configs.upgrade_bot_payment_url;
    targetUrl = `${targetUrl}?source=email`

    const rawContent = htmlPayload + textPayload;

    const content: string = rawContent.replace(/{{url}}/g, targetUrl);

    try {
      await sendEmail(tracking.user_email, { subject: subjectPayload, text: content })
      logger.info(`Email sent to ${tracking.user_email}`);

      await prisma.customerTracking.update({
        where: { id: tracking.id },
        data: { message_sent_at: new Date() },
      });
      processedEmails = processedEmails + 1;
    } catch (error) {
      logger.error(`Error sending email to ${tracking.user_email}: ${error}`);
    }

  });

  await Promise.all(promises);

  logger.info('All emails processed.');

  return processedEmails;
}

export async function sendOneTrackingEmail(userId: string, subject?: string, text?: string, memberships: boolean = false): Promise<number> {
  const user = await prisma.user.findUnique({ where: { id: userId }});

  if(!user)
    return 0;

  let processedEmails = 0;

  const subjectPayload = subject ? subject : "An email from Badbot";
  const textPayload = text ? text : '';

  const htmlPayload = `<img src="${configs.pixel_url}?userId=${userId}&source=email&membership=${memberships}">`;

  let targetUrl = memberships === true ? configs.upgrade_membership_payment_url : configs.upgrade_bot_payment_url;
  targetUrl = `${targetUrl}?source=email`

  const rawContent = htmlPayload + textPayload;

  const content: string = rawContent.replace(/{{url}}/g, targetUrl);

  try {
    await sendEmail(user.email, { subject: subjectPayload, text: content })
    logger.info(`Email sent to ${user.email}`);
    processedEmails = processedEmails + 1;
  } catch (error) {
    logger.error(`Error sending email to ${user.email}: ${error}`);
  }
  logger.info('All emails processed.');

  return processedEmails;

}

export async function sendTrackDM(userId: string, isMembership: boolean = false): Promise<boolean> {
    logger.info(`Sending DM to user with ID: ${userId}`);
    // send a message to redis pubsub
    // that will be picked up by the bot
    // and sent to the user

  const embedLink = isMembership === true ? configs.upgrade_bot_payment_url : configs.upgrade_membership_payment_url;

  const embed = {
      title: "Update Your Payment Method!",
      description: "Your subscription using our old platform.",
      fields: [
          {
              name: "Update to Stripe link",
              value: `[Click here to update your payment method](${embedLink}?source=discord)`,
              inline: true
          }
      ],
      image: {
          url: `${configs.pixel_url}?userId=${userId}&source=discord`
      }
  };

    try {
      await redis.publish("track_user", signPublish(JSON.stringify({ userId, embed })))
    } catch (err) {
      return false;
    }

    return true;
}

export async function sendTrackingMessages(memberships: boolean = false): Promise<number> {

  let trackings;

  if (memberships === true) {
    trackings = await prisma.customerTracking.findMany({ where: { message_sent_at: null, message_type: 'discord', is_membership: true }});
  }


  let sentMessages = 0;

  if (!trackings || trackings.length === 0) {
    return sentMessages;
  }

  const promises = trackings.map(async (tracking) => {

    try {
      await sendTrackDM(tracking.user_id, memberships);
      logger.info(`Discord DM sent to ${tracking.user_email}`);

      await prisma.customerTracking.update({
        where: { id: tracking.id },
        data: { message_sent_at: new Date() },
      });
      sentMessages = sentMessages + 1;
    } catch (error) {
      logger.error(`Error publishing message to ${tracking.user_id}: ${error}`);
    }

  });

  await Promise.all(promises);

  logger.info('All DMs published.');

  return sentMessages;
}

export async function sendOneTrackingMessages(userId: string): Promise<number> {
  const user = await prisma.user.findUnique({ where: { id: userId }});

  let sentMessages = 0;

  if(!user)
    return 0;

  try {
    await sendTrackDM(user.id);
    logger.info(`Discord DM sent to ${user.email}`);
    sentMessages = sentMessages + 1;
  } catch (error) {
    logger.error(`Error publishing message to ${user.id}: ${error}`);
  }
  logger.info('All DMs published.');

  return sentMessages;
}