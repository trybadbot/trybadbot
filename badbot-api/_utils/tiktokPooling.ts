import fetch from 'node-fetch';
import { prisma } from '../base/prisma';
import { io } from '../index';
import { getTikTokToken } from './tiktok';
import { Logger } from '../base/logger';

const logger = Logger.get('TiktokPooling');

export async function checkTikTokUpdates() {
  try {
    const token = await getTikTokToken();

    const guilds = await prisma.guild.findMany();

    for (const guild of guilds) {
      const channels = await prisma.tikTokNotification.findMany({
        where: { guild: guild.id },
        select: { channel: true }
      });

      const channelNames = channels.map((c: any) => c.channel);
      if (channelNames.length === 0) continue;

      for (const channel of channelNames) {
        const response = await fetch(`https://api.tiktok.com/channels/${channel}/videos`, {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (!response.ok) {
          logger.error(`TikTok API error for channel ${channel} guild ${guild.id}: ${response.status}`);
          continue;
        }

        const data = await response.json();

        const videoIds = data.videos.map((v: any) => v.id);
        const existing = await prisma.tikTokNotification.findMany({
          where: { id: { in: videoIds }, guild: guild.id },
          select: { id: true }
        });

        const existingIds = new Set(existing.map((v: any) => v.id));
        const newVideos = data.videos.filter((v: any) => !existingIds.has(v.id));

        if (newVideos.length === 0) continue;

        const notificationsData = newVideos.map((video: any) => ({
          id: video.id,
          guild: guild.id,
          channel: channel,
          name: video.title || '',
          content: video.description || '',
        }));

        await prisma.tikTokNotification.createMany({ data: notificationsData });

        newVideos.forEach((video: any) => {
          io.to(`guild_${guild.id}`).emit('tiktok_notification', video);
          logger.info(`Sent new TikTok notification for guild ${guild.id} video ${video.id}`);
        });
      }
    }
  } catch (error) {
    logger.error(`TikTok polling error: ${error}`);
  }
}
