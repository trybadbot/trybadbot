import { redis } from '../../base/redis';
import { io } from "../../index";
import { prisma } from '../../base/prisma';
import { Request, Response } from "express";
import { Logger } from "../../base/logger";

const logger = Logger.get('GuildKickNotifications');

export default async function NotificationsKick(req: Request, res: Response): Promise<Response | void> {
  try {
    const newChannels = req.body
      .filter((d: any) => !res.locals.serverSettings.notifications_kick?.some((c: any) => c.id === d.id))
      .map((d: any) => d.id) || [];

    for (const channelId of newChannels) {
      const exists = await prisma.kickNotification.findFirst({ where: { id: channelId, guild: req.params.guild_id } });
      if (!exists) {
        await prisma.kickNotification.create({
          data: {
            id: channelId,
            guild: req.params.guild_id,
            channel: req.body.find((n: any) => n.id === channelId)?.channel,
            content: req.body.find((n: any) => n.id === channelId)?.content,
            name: req.body.find((n: any) => n.id === channelId)?.name
          }
        });
        logger.info(`[Kick] Subscribed to ${channelId}`);
      }
    }

    await prisma.kickNotification.deleteMany({ where: { guild: req.params.guild_id } });

    if (req.body.length) {
      const data = req.body.map((n: any) => ({
        id: n.id,
        guild: req.params.guild_id,
        channel: n.channel,
        content: n.content,
        name: n.name
      }));
      await prisma.kickNotification.createMany({ data });
    }

    await prisma.panelLogs.create({
      data: {
        user: res.locals.user_id,
        guild: req.params.guild_id,
        action: "Updated Kick notifications",
        time: new Date(),
      },
    });

    await redis.unlink(`guild_${req.params.guild_id}`);
    io.to(`guild_${req.params.guild_id}`).emit("guild", {
      id: req.params.guild_id,
      notifications_kick: req.body
    });

    return res.json({ success: true });
  } catch (error) {
    logger.error(`Kick Notifications Error: ${error}`);
    return res.status(500).json({ error: "Internal server error" });
  }
}
