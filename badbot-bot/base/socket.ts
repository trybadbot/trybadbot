import { TextChannel } from 'eris';
import io from 'socket.io-client';
import bot from './bot';
import config from './config';
import { redis } from './redis';
import { setDailyStatsTTL } from './redis_utils';
import { Editor } from '../assets/Editor';
import getGuildSettings from '../shared_functions';
import { verifySocket, signEmit } from './internalSign';
import Logger from '@ayanaware/logger';
const logger = Logger.get();
const send = (channel: string, obj: any) => {
    if (channel.includes('guild_') && !socketGuilds.has(channel.replace(/[^0-9]/g, ''))) return;
    return socket.emit(`bot-msg`, signEmit({
        channel,
        auth: config.socket.auth,
        ...obj,
    }));
};
const sendDailyStats = async (guild_id: string) => {
    if (!socketGuilds.has(guild_id)) return;
    send(`guild_${guild_id}`, {
        type: 'daily_stats',
        msg: await redis.hgetall(`daily_${guild_id}`),
    });
};
process.env.DEBUG = "*";
const socket = io(config.socket.host, {
    path: '/ws',
    transports: ["websocket"]
});
socket.on("connect_error", (err) => {
    logger.error(`socket connect_error due to ${err.message}`);
});


// events
logger.info("socket connection establisihed");
socket.on('connect', () => {
    logger.info('socket connection success');
    socket.emit('iam-a-bot', config.socket.auth);
});
socket.on('connect_failed', function () {
    logger.error('socket connection failed');
});

const socketGuilds = new Map();

socket.on('guild_listen', async (raw) => {
    const v = verifySocket(raw);
    if (!v.accept) return;
    const guild_id = v.payload;
    if (!bot.guilds.has(guild_id)) return;
    logger.info(`listen to ${guild_id}`);
    socketGuilds.set(guild_id, true);
});

socket.on('daily_stats', async (raw) => {
    const v = verifySocket(raw);
    if (!v.accept) return;
    const guild_id = v.payload;
    if (!bot.guilds.has(guild_id)) return;
    redis.hset(`daily_${guild_id}`, `members`, `${bot.guilds.get(guild_id)?.memberCount}`);
    setDailyStatsTTL(guild_id);
    sendDailyStats(guild_id);
});
socket.on('twitch_notification', async (raw) => {
    const v = verifySocket(raw);
    if (!v.accept) return;
    const obj = v.payload;
    if (!bot.guilds.has(obj.guild)) return;

    // Deduplication: use Twitch's stream_id which is unique per stream session
    // This allows new notifications when streamer starts a new stream
    // Fallback to broadcaster ID for backwards compatibility
    const streamId = obj.stream_id || obj.id;
    const dedupKey = `twitch:${obj.guild}:${obj.channel}:stream:${streamId}`;
    const alreadySent = await redis.exists(dedupKey);
    if (alreadySent) {
        console.log(`🚫 Duplicate Twitch notification skipped: stream ${streamId} in ${obj.guild}/${obj.channel}`);
        return;
    }

    let result: any;
    try {
        result = await getGuildSettings(obj.guild);
    } catch (err) {
        console.error("❌ getGuildSettings failed:", err);
        return;
    }

    if (typeof result.modules?.notifications_twitch !== 'undefined' && result.modules.notifications_twitch === false) {
        console.log("⚠️ Twitch notifications disabled for guild:", obj.guild);
        return;
    }

    if (global.botnumber === 1 || result.botnumber !== global.botnumber) return;

    // Mark as sent with 24-hour TTL (prevents duplicates if streamer goes live again same day)
    await redis.set(dedupKey, "1", "EX", 60 * 60 * 24);

    try {
        const content = Editor(
            obj.content,
            ['[stream.name]', obj.name],
            ['[stream.link]', `https://twitch.tv/${obj.name}`]
        ) as any;

        const channel = bot.guilds.get(obj.guild)?.channels.get(obj.channel) as TextChannel;
        if (!channel) {
            console.warn("⚠️ Channel not found:", obj.channel);
            return;
        }

        await channel.createMessage({
            ...content,
            allowedMentions: { users: true, roles: true, everyone: true },
        });

        console.log(`✅ Twitch notification sent to guild ${obj.guild}, channel ${obj.channel}`);
    } catch (err) {
        console.error("❌ Failed to send Twitch notification:", err);
    }
});

socket.on('youtube_notification', async (raw) => {
    const v = verifySocket(raw);
    if (!v.accept) return;
    const obj = v.payload;
    if (!bot.guilds.has(obj.guild)) return;

    const baseKey = `yt:${obj.guild}:${obj.channel}`;
    const videoKey = `${baseKey}:video:${obj.id}`;
    const rateKey = `${baseKey}:rate`;

    try {
        const alreadySent = await redis.exists(videoKey);
        if (alreadySent) {
            console.log(`🚫 Duplicate YouTube notification skipped: ${obj.id} in ${obj.guild}/${obj.channel}`);
            return;
        }

        const blocked = await redis.get(`${baseKey}:blocked`);
        if (blocked) {
            console.warn(`⚠️ YouTube spam protection active — skipping guild ${obj.guild}, channel ${obj.channel}`);
            return;
        }

        await redis.set(videoKey, "1", "EX", 60 * 60 * 24);

        const count = await redis.incr(rateKey);
        if (count === 1) {
            await redis.expire(rateKey, 60);
        }

        if (count > 3) {
            await redis.set(`${baseKey}:blocked`, "1", "EX", 600);
            console.warn(`🚫 Too many YouTube notifications — guild ${obj.guild}, channel ${obj.channel} blocked for 10 minutes`);
            return;
        }

    } catch (err) {
        console.error("❌ Error checking Redis:", err);
    }

    let result: any;
    try {
        result = await getGuildSettings(obj.guild);
    } catch (err) {
        console.error("❌ getGuildSettings failed:", err);
        return;
    }

    if (typeof result.modules?.notifications_youtube !== 'undefined' && result.modules.notifications_youtube === false) {
        console.log("⚠️ YouTube notifications disabled for guild:", obj.guild);
        return;
    }

    if (global.botnumber === 1 || result.botnumber !== global.botnumber) return;

    try {
        const content = Editor(
            obj.content,
            ['[video.title]', obj.name],
            ['[video.link]', `https://www.youtube.com/watch?v=${obj.id}`]
        ) as any;

        const channel = bot.guilds.get(obj.guild)?.channels.get(obj.channel) as TextChannel;
        if (!channel) {
            console.warn("⚠️ Channel not found:", obj.channel);
            return;
        }

        await channel.createMessage({
            ...content,
            allowedMentions: { users: true, roles: true, everyone: true },
        });

        console.log(`✅ YouTube notification sent to guild ${obj.guild}, channel ${obj.channel}`);
    } catch (err) {
        console.error("❌ Failed to send YouTube notification:", err);
    }
});

socket.on('guild_unlisten', (raw) => {
    const v = verifySocket(raw);
    if (!v.accept) return;
    const guild_id = v.payload;
    if (!bot.guilds.has(guild_id)) return;
    logger.info(`Stop listen to ${guild_id}`);
    socketGuilds.delete(guild_id);
});

// Ticket system socket events
socket.on('ticket_panel_send', async (raw, callback) => {
    const v = verifySocket(raw);
    if (!v.accept) { if (callback) callback(null); return; }
    const data = v.payload;
    if (!bot.guilds.has(data.guild_id)) {
        if (callback) callback(null);
        return;
    }
    try {
        const { handlePanelSend } = await import('../handlers/modules/tickets');
        const result = await handlePanelSend(data);
        if (callback) callback(result || null);
    } catch (err: any) {
        logger.error("[Tickets] Error handling panel send:", err);
        if (callback) callback(null);
    }
});

socket.on('ticket_panel_update', async (raw, callback) => {
    const v = verifySocket(raw);
    if (!v.accept) { if (callback) callback(null); return; }
    const data = v.payload;
    if (!bot.guilds.has(data.guild_id)) {
        if (callback) callback(null);
        return;
    }
    try {
        const { handlePanelUpdate } = await import('../handlers/modules/tickets');
        const result = await handlePanelUpdate(data);
        if (callback) callback(result || null);
    } catch (err: any) {
        logger.error("[Tickets] Error handling panel update:", err);
        if (callback) callback(null);
    }
});

// TempVoice interface socket event
socket.on('temp_interface_send', async (raw, callback) => {
    const v = verifySocket(raw);
    if (!v.accept) { if (callback) callback(null); return; }
    const data = v.payload;
    const hasGuild = bot.guilds.has(data.guild_id);
    logger.info(`[TempVoice] Received interface send request for guild ${data.guild_id} (has guild: ${hasGuild}, bot: ${global.botnumber})`);

    if (!hasGuild) {
        if (callback) callback(null);
        return;
    }
    try {
        const { handleInterfaceSend } = await import('../handlers/modules/tempvoice');
        const result = await handleInterfaceSend(data);
        logger.info(`[TempVoice] Interface send result for guild ${data.guild_id}: ${result ? 'success' : 'failed'}`);
        if (callback) callback(result || null);
    } catch (err: any) {
        logger.error(`[TempVoice] Error handling interface send for guild ${data.guild_id}:`, err);
        if (callback) callback(null);
    }
});

export default {
    on: (ev: string, listener: any) => socket.on(ev, listener),
    send,
    socketGuilds,
    sendDailyStats
};