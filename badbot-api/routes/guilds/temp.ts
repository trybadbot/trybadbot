import express, { Request, Response } from 'express';
import { prisma } from '../../base/prisma';
import { io } from '../../index';
import { Logger } from '../../base/logger';
import { signEmit } from '../../_utils/internalSign';

const logger = Logger.get('GuildTempChannels');

const TempChannelRoutes = express.Router({ mergeParams: true });

// POST /guilds/:guild_id/temp/send-interface - Send interface panel to a channel
TempChannelRoutes.post("/send-interface", async (req: Request, res: Response) => {
    try {
        const { channel_id } = req.body;

        if (!channel_id) {
            return res.status(400).json({ error: true, message: "Channel ID is required" });
        }

        // Get the guild's temp settings to access the interface config
        const guild = await prisma.guild.findUnique({
            where: { id: req.params.guild_id },
            select: { temp: true }
        });

        if (!guild || !guild.temp) {
            return res.status(404).json({ error: true, message: "Temporary channels not configured for this guild" });
        }

        let tempConfig: any;
        try {
            tempConfig = typeof guild.temp === 'string' ? JSON.parse(guild.temp) : guild.temp;
        } catch (e) {
            return res.status(500).json({ error: true, message: "Invalid temp configuration" });
        }

        if (!tempConfig.interface || !tempConfig.interface.buttons || tempConfig.interface.buttons.length === 0) {
            return res.status(400).json({ error: true, message: "No interface panel configured" });
        }

        // Get the number of sockets in the bots-shards room for diagnostics (across all workers)
        let connectedBots = 0;
        try {
            const sockets = await io.in("bots-shards").fetchSockets();
            connectedBots = sockets.length;
        } catch (e) {
            // Fallback to local room check if fetchSockets fails
            const botsRoom = io.sockets.adapter.rooms.get("bots-shards");
            connectedBots = botsRoom ? botsRoom.size : 0;
        }

        if (connectedBots === 0) {
            logger.error(`[Temp] No bots connected to socket (guild: ${req.params.guild_id})`);
            return res.status(503).json({
                error: true,
                message: "No bots are currently connected. Please try again later."
            });
        }

        // Emit to bot with acknowledgment callback
        const result = await new Promise<{ message_id: string; channel_id: string } | null>((resolve) => {
            io.to("bots-shards").timeout(30000).emit("temp_interface_send", signEmit({
                guild_id: req.params.guild_id,
                channel_id: channel_id,
                interface_config: tempConfig.interface,
                botnumber: res.locals.serverSettings?.botnumber ?? 1
            }), (err: any, responses: any[]) => {
                if (err) {
                    // Timeout or error
                    logger.error(`[Temp] Socket emit error for guild ${req.params.guild_id}: ${err}`);
                    resolve(null);
                    return;
                }

                // Log response details for debugging
                const responseCount = responses?.length || 0;
                const nullResponses = responses?.filter((r: any) => r === null).length || 0;
                logger.info(`[Temp] Received ${responseCount} responses (${nullResponses} null) for guild ${req.params.guild_id}`);

                // Find successful response from bot that handled the guild
                const successResponse = responses.find((r: any) => r?.message_id);
                resolve(successResponse || null);
            });
        });

        if (!result) {
            logger.error(`[Temp] No bot could handle guild ${req.params.guild_id} (connected bots: ${connectedBots})`);
            return res.status(503).json({
                error: true,
                message: "No bot is currently serving this guild. The bot may be restarting or the guild's premium bot is offline."
            });
        }

        // Log the action
        await prisma.panelLogs.create({
            data: {
                user: res.locals.user_id,
                guild: req.params.guild_id,
                action: `Sent TempVoice interface panel to channel ${channel_id}`
            }
        });

        return res.json({
            success: true,
            message_id: result.message_id,
            channel_id: result.channel_id
        });
    } catch (err: any) {
        logger.error(`[Temp] Error sending interface: ${err}`);
        return res.status(500).json({ error: true, message: "Failed to send interface panel" });
    }
});

// GET /guilds/:guild_id/temp - Get temp channel settings
TempChannelRoutes.get("/", async (req: Request, res: Response) => {
    try {
        const guild = await prisma.guild.findUnique({
            where: { id: req.params.guild_id },
            select: { temp: true }
        });

        if (!guild) {
            return res.status(404).json({ error: true, message: "Guild not found" });
        }

        let tempConfig = null;
        if (guild.temp) {
            try {
                tempConfig = typeof guild.temp === 'string' ? JSON.parse(guild.temp) : guild.temp;
            } catch (e) {
                tempConfig = null;
            }
        }

        return res.json({ temp: tempConfig });
    } catch (err) {
        logger.error(`[Temp] Error fetching temp settings: ${err}`);
        return res.status(500).json({ error: true, message: "Failed to fetch temp settings" });
    }
});

export default TempChannelRoutes;
