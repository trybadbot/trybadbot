import { redis } from '../../base/redis';
import { io } from "../../index";

import fetch from "node-fetch";
import configs from '../../configs';
import { getToken } from '../../_utils/twitch';
import { prisma } from '../../base/prisma';
import { Logger } from "../../base/logger";

const logger = Logger.get('GuildTwitchNotifications');

export default async function NotificationsTwitch(req: any, res: any) {
  try {
    
    if (res.locals.serverSettings.botnumber === 1) {
        return res.status(400).json({ error: "This feature only for premium." });
    }

    if (req.body.length > 25) {
        return res.status(400).json({ error: "Maximum 25 Twitch channels allowed." });
    }

    // subscribe (string ids from req.body)
    const subscribe = req.body
      .filter((d: any) => !res.locals.serverSettings.notifications_twitch?.some((c: any) => c.id === d.id))
      .map((d: any) => d.id) || [];

    const client = await prisma.twitchApp.findFirst({ where: { total: { lte: 9995 } } });
    if (!client) {
      logger.info("No available Twitch client for subscription.");
      return res.status(500).json({ error: "Try again later" });
    }

    const { client_id, client_secret } = client;

    // Subscribe loop
    for (const ch of subscribe) {
      // twitchSubscription.id is Int => convert ch to Number here
      const subId = Number(ch);
      if (isNaN(subId)) {
        logger.warn(`[Subscribe] Invalid channel ID (not a number): ${ch}, skipping...`);
        continue;
      }

      const count = await prisma.twitchSubscription.count({ where: { id: subId } });
      if (count === 0) {
        logger.info(`[Subscribe] Channel ID: ${ch} subscribing...`);
        try {
          const token = await getToken(client_id, client_secret);
          const response = await fetch(`https://api.twitch.tv/helix/eventsub/subscriptions`, {
            method: "POST",
            headers: {
              "Client-Id": client_id,
              "Authorization": `Bearer ${token}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              "type": "stream.online",
              "version": "1",
              "condition": { "broadcaster_user_id": ch },
              "transport": {
                "method": "webhook",
                "callback": "https://api.probot.io/webhooks/twitch",
                "secret": configs.twitch.webhook_secret
              }
            })
          });

          const data = await response.json();

          if (response.ok && data.data?.[0]) {
            await prisma.twitchApp.update({ where: { client_id }, data: { total: data.total } });
            await prisma.twitchSubscription.create({
              data: {
                id: subId,
                sub_id: data.data[0].id,
                client_id
              }
            });
            logger.info(`[Subscribe] Successfully subscribed channel ${ch}, subscription ID: ${data.data[0].id}`);
          } else {
            logger.error(`[Subscribe] Failed to subscribe channel ${ch}: ${JSON.stringify(data)}`);
            return res.status(500).json({ error: "Try again later" });
          }
        } catch (error) {
          logger.error(`[Subscribe] Error subscribing channel ${ch}: ${error}`);
          return res.status(500).json({ error: "Try again later" });
        }
      }
    }

    // Update notifications in DB
    await prisma.twitchNotification.deleteMany({ where: { guild: req.params.guild_id } });

    if (req.body.length) {
      // twitchNotification.id is string, so use directly
      const notificationsData = req.body.map((n: any) => ({
        id: n.id,
        guild: req.params.guild_id,
        channel: JSON.stringify(Array.isArray(n.channel) ? n.channel : [n.channel]),
        content: n.content,
        name: n.name
      }));

      await prisma.twitchNotification.createMany({ data: notificationsData });
      logger.info(`[Notifications] Updated notifications for guild ${req.params.guild_id}`);
    }

    // Unsubscribe
    const unsubscribe = res.locals.serverSettings.notifications_twitch
      ?.filter((d: any) => !req.body.some((c: any) => c.id === d.id))
      .map((d: any) => d.id) || [];

    for (const c of unsubscribe) {
      // twitchNotification.id is string, no Number() here
      const count = await prisma.twitchNotification.count({ where: { id: c } });
      if (count === 0) {
        logger.info(`[Unsubscribe] Channel ID: ${c} unsubscribing...`);

        // twitchSubscription.id is Int, so convert to number
        const subId = Number(c);
        if (isNaN(subId)) {
          logger.warn(`[Unsubscribe] Invalid channel ID (not a number): ${c}, skipping...`);
          continue;
        }

        const sub = await prisma.twitchSubscription.findUnique({ where: { id: subId }, include: { client: true } });
        if (sub) {
          try {
            const token = await getToken(sub.client.client_id, sub.client.client_secret);
            const response = await fetch(`https://api.twitch.tv/helix/eventsub/subscriptions?id=${sub.sub_id}`, {
              method: "DELETE",
              headers: {
                "Client-Id": client_id,
                "Authorization": `Bearer ${token}`,
                "Content-Type": "application/json"
              }
            });

            if (response.ok) {
              await prisma.twitchSubscription.delete({ where: { id: subId } });
              logger.info(`[Unsubscribe] Successfully unsubscribed channel ${c}`);
            } else {
              const errorData = await response.json();
              logger.error(`[Unsubscribe] Failed to unsubscribe channel ${c}: ${JSON.stringify(errorData)}`);
            }
          } catch (error) {
            logger.error(`[Unsubscribe] Error unsubscribing channel ${c}: ${error}`);
          }
        }
      }
    }

    // Log action
    await prisma.panelLogs.create({
      data: {
        user: res.locals.user_id,
        guild: req.params.guild_id,
        action: "Updated twitch notifications",
        time: new Date(),
      },
    });

    // Clear cache and emit update
    await redis.unlink(`guild_${req.params.guild_id}`);
    io.to(`guild_${req.params.guild_id}`).emit("guild", { id: req.params.guild_id, notifications_twitch: req.body });

    res.json({ success: true });
  } catch (error) {
    logger.error(`Unexpected error in NotificationsTwitch: ${error}`);
    return res.status(500).json({ error: "Internal server error" });
  }
}
