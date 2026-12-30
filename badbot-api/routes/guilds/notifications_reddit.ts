import { redis } from '../../base/redis';
import { io } from "../../index";
import { prisma } from '../../base/prisma';
import { Request, Response } from "express";
import { Logger } from "../../base/logger";

const logger = Logger.get('GuildRedditNotifications');

export default async function NotificationsReddit(req: Request, res: Response): Promise<Response | void> {
  try {
    await prisma.redditNotification.deleteMany({ where: { guild: req.params.guild_id } });

    if (req.body.length) {
      const data = req.body.map((n: any) => ({
        subreddit: n.subreddit,
        guild: req.params.guild_id,
        channel: n.channel,
        content: n.content
      }));
      await prisma.redditNotification.createMany({ data });
      logger.info(`[Reddit] Updated notifications for guild ${req.params.guild_id}`);
    }

    await prisma.panelLogs.create({
      data: {
        user: res.locals.user_id,
        guild: req.params.guild_id,
        action: "Updated Reddit notifications",
        time: new Date(),
      },
    });

    await redis.unlink(`guild_${req.params.guild_id}`);
    io.to(`guild_${req.params.guild_id}`).emit("guild", {
      id: req.params.guild_id,
      notifications_reddit: req.body
    });

    return res.json({ success: true });
  } catch (error) {
    logger.error(`Reddit Notifications Error: ${error}`);
    return res.status(500).json({ error: "Internal server error" });
  }
}
