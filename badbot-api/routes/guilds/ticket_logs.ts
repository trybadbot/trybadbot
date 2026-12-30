import express, { Request, Response } from 'express';
import { prisma } from '../../base/prisma';
import { redis } from '../../base/redis';

const TicketLogsRoutes = express.Router({ mergeParams: true });
// GET /guilds/:guild_id/ticket-logs/settings - Get log settings
TicketLogsRoutes.get("/settings", async (_req: Request, res: Response) => {
    try {
        const serverSettings = res.locals.serverSettings;

        // Parse ticket settings from guild
        let ticketSettings: any = {};
        if (serverSettings.ticket) {
            try {
                ticketSettings = typeof serverSettings.ticket === 'string'
                    ? JSON.parse(serverSettings.ticket)
                    : serverSettings.ticket;
            } catch (e) {
                ticketSettings = {};
            }
        }

        const logSettings = ticketSettings.log_settings || {
            enabled_actions: ['created', 'closed', 'claimed', 'unclaimed', 'deleted'],
            log_channel: null
        };

        return res.json({ settings: logSettings });
    } catch (err) {
        console.error("[Ticket Logs] Error fetching settings:", err);
        return res.status(500).json({ error: true, message: "Failed to fetch log settings" });
    }
});

// POST /guilds/:guild_id/ticket-logs/settings - Update log settings
TicketLogsRoutes.post("/settings", async (req: Request, res: Response) => {
    try {
        const guildId = req.params.guild_id;
        const serverSettings = res.locals.serverSettings;
        const { enabled_actions, log_channel } = req.body;

        // Parse existing ticket settings
        let ticketSettings: any = {};
        if (serverSettings.ticket) {
            try {
                ticketSettings = typeof serverSettings.ticket === 'string'
                    ? JSON.parse(serverSettings.ticket)
                    : serverSettings.ticket;
            } catch (e) {
                ticketSettings = {};
            }
        }

        // Update log settings
        ticketSettings.log_settings = {
            enabled_actions: Array.isArray(enabled_actions) ? enabled_actions : ticketSettings.log_settings?.enabled_actions || [],
            log_channel: log_channel !== undefined ? log_channel : ticketSettings.log_settings?.log_channel || null
        };

        // Save to database
        await prisma.guild.update({
            where: { id: guildId },
            data: {
                ticket: JSON.stringify(ticketSettings)
            }
        });

        await redis.del(`guild_${guildId}`);

        return res.json({ settings: ticketSettings.log_settings });
    } catch (err) {
        console.error("[Ticket Logs] Error updating settings:", err);
        return res.status(500).json({ error: true, message: "Failed to update log settings" });
    }
});

export default TicketLogsRoutes;
