import { redis } from '../../base/redis';
import { io } from "../../index";
import { prisma } from '../../base/prisma';
import { Request, Response } from "express";
import { Logger } from "../../base/logger";

const logger = Logger.get('GuildTiktokNotifications');

export default async function NotificationsTikTok(req: Request, res: Response): Promise<Response | void> {
  try {
    await prisma.tikTokNotification.deleteMany({ where: { guild: req.params.guild_id } });

    if (req.body.length) {
      const data = req.body.map((n: any) => ({
        id: n.id,
        guild: req.params.guild_id,
        channel: n.channel,
        content: n.content,
        name: n.name
      }));
      await prisma.tikTokNotification.createMany({ data });
      logger.info(`[TikTok] Updated notifications for guild ${req.params.guild_id}`);
    }

    await prisma.panelLogs.create({
      data: {
        user: res.locals.user_id,
        guild: req.params.guild_id,
        action: "Updated TikTok notifications",
        time: new Date(),
      },
    });

    await redis.unlink(`guild_${req.params.guild_id}`);
    io.to(`guild_${req.params.guild_id}`).emit("guild", {
      id: req.params.guild_id,
      notifications_tiktok: req.body
    });

    return res.json({ success: true });
  } catch (error) {
    logger.error(`TikTok Notifications Error: ${error}`);
    return res.status(500).json({ error: "Internal server error" });
  }
}