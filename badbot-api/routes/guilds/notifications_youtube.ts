import { Request, Response } from 'express';
import { prisma } from '../../base/prisma';
import { redis } from '../../base/redis';
import configs from '../../configs';
import axios from 'axios';
import qs from 'qs';
import { io } from "../../index";

type YoutubeChannelData = {
    name: string;
    id: string;
    avatar: string;
}

async function pubsubhubbub(channel: YoutubeChannelData) {
    if (!channel.id) throw new Error('Unable to get channel data');

    const topic = `https://www.youtube.com/xml/feeds/videos.xml?channel_id=${channel.id}`;
    const data = qs.stringify({
        'hub.callback': configs.pubsubhub.host,
        'hub.mode': 'subscribe',
        'hub.topic': topic,
        'hub.verify': 'async',
        'hub.verify_token': configs.pubsubhub.verifyToken,
        'hub.secret': configs.pubsubhub.secret
    });

    try {
        await axios.post("https://pubsubhubbub.appspot.com/subscribe", data);
        return { success: true };
    } catch (err: any) {
        if (axios.isAxiosError(err) && err.response) {
            const status = err.response.status;
            if (status === 409) return { success: true }; // already subscribed
            if (status === 404) return { success: false, message: "Channel feed not found." };
        }
        console.error(`PubSub error for ${topic}:`, err.message);
        return { success: false, message: "Network error" };
    }
}

// Create / Update / Delete
export async function NotificationsYoutube(req: Request, res: Response) {

    if (res.locals.serverSettings.botnumber === 1) {
        return res.status(400).json({ error: "This feature only for premium." });
    }

    const guildId = req.params.guild_id;
    const sentChannels = req.body;

    // Check for duplicate channel IDs in request
    const channelIds = sentChannels.map((ch: any) => ch.id);
    const uniqueChannelIds = new Set(channelIds);
    if (channelIds.length !== uniqueChannelIds.size) {
        return res.status(400).json({ error: "Duplicate YouTube channels are not allowed in the same request." });
    }

    // Delete
    const existingChannels = await prisma.youtubeSubscription.findMany({
        where: { guild: guildId }
    });

    const toDelete = existingChannels
        .filter(e => !sentChannels.some((s: any) => s.id === e.youtubeChannelId))
        .map(d => d.id);

    if (toDelete.length) {
        await prisma.youtubeSubscription.deleteMany({
            where: { id: { in: toDelete } }
        });
    }

    // CREATE / UPDATE
    for (const ch of sentChannels) {
        const exists = existingChannels.find(e => e.youtubeChannelId === ch.id);

        if (!exists) {
            try {
                await pubsubhubbub({
                    id: ch.id,
                    name: ch.name,
                    avatar: ch.thumbnail_url
                });
            } catch (err) {
                console.error("PubSub error for channel", ch.id, err);
                continue;
            }

            await prisma.youtubeSubscription.create({
                data: {
                    youtubeChannelId: ch.id,
                    youtubeChannelName: ch.name,
                    guild: guildId,
                    channel: ch.channel,
                    content: ch.content || null,
                    youtubeChannelAvatar: ch.thumbnail_url || ''
                }
            });
        } else {
            await prisma.youtubeSubscription.update({
                where: { id: exists.id },
                data: {
                    channel: ch.channel,
                    content: ch.content || null,
                    youtubeChannelName: ch.name,
                    youtubeChannelAvatar: ch.thumbnail_url || ''
                }
            });
        }
    }

    await redis.unlink(`guild_${guildId}`);

    await prisma.panelLogs.create({
        data: {
            user: res.locals.user_id,
            guild: guildId,
            action: "Upserted YouTube notifications",
            time: new Date(),
        },
    });

    io.to(`guild_${guildId}`).emit("guild", { id: guildId, notifications_youtube: sentChannels });

    return res.json({ success: true, data: sentChannels });
}