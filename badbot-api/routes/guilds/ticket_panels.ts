import express, { Request, Response } from 'express';
import { prisma } from '../../base/prisma';
import { redis } from '../../base/redis';
import { io } from '../../index';
import { signEmit } from '../../_utils/internalSign';

const TicketPanelRoutes = express.Router({ mergeParams: true });

const VALID_TRANSCRIPT_FORMATS = ["html", "json", "text"];

function normalizeTranscriptFormat(value: any): string | null {
    if (value === undefined || value === null) return null;
    const str = String(value).trim().toLowerCase();
    if (!str || !VALID_TRANSCRIPT_FORMATS.includes(str)) return null;
    return str;
}

function filterNulls<T extends Record<string, any>>(obj: T): Partial<T> {
    return Object.fromEntries(
        Object.entries(obj).filter(([_, v]) => v !== null)
    ) as Partial<T>;
}

// GET /guilds/:guild_id/ticket-panels - List all panels with pagination
TicketPanelRoutes.get("/", async (req: Request, res: Response) => {
    try {
        const page = Math.max(1, parseInt(req.query.page as string) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 25));
        const skip = (page - 1) * limit;

        const [panels, total] = await Promise.all([
            prisma.ticketPanel.findMany({
                where: { guild_id: req.params.guild_id },
                orderBy: { created_at: 'desc' },
                skip,
                take: limit
            }),
            prisma.ticketPanel.count({
                where: { guild_id: req.params.guild_id }
            })
        ]);

        return res.json({
            panels,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit)
            }
        });
    } catch (err) {
        console.error("[Ticket Panels] Error listing panels:", err);
        return res.status(500).json({ error: true, message: "Failed to fetch ticket panels" });
    }
});

// GET /guilds/:guild_id/ticket-panels/:panel_id - Get single panel
TicketPanelRoutes.get("/:panel_id", async (req: Request, res: Response) => {
    try {
        const panel = await prisma.ticketPanel.findFirst({
            where: {
                id: req.params.panel_id,
                guild_id: req.params.guild_id
            }
        });

        if (!panel) {
            return res.status(404).json({ error: true, message: "Panel not found" });
        }

        return res.json({ panel });
    } catch (err) {
        console.error("[Ticket Panels] Error fetching panel:", err);
        return res.status(500).json({ error: true, message: "Failed to fetch ticket panel" });
    }
});

// POST /guilds/:guild_id/ticket-panels - Create panel
TicketPanelRoutes.post("/", async (req: Request, res: Response) => {
    try {
        // Check panel limit (if any)
        const existingPanels = await prisma.ticketPanel.count({
            where: { guild_id: req.params.guild_id }
        });

        // Default max 25 panels per guild
        const maxPanels = 25;
        if (existingPanels >= maxPanels) {
            return res.status(400).json({
                error: true,
                message: `Maximum ${maxPanels} panels allowed per server`
            });
        }

        if (req.body.transcript_format !== undefined) {
            const normalized = normalizeTranscriptFormat(req.body.transcript_format);
            if (normalized === null) {
                return res.status(400).json({
                    error: true,
                    message: `Invalid transcript format. Must be one of: ${VALID_TRANSCRIPT_FORMATS.join(", ")}`
                });
            }
            req.body.transcript_format = normalized;
        }

        const panel = await prisma.ticketPanel.create({
            data: {
                guild_id: req.params.guild_id,
                name: req.body.name || "New Panel",
                enabled: req.body.enabled ?? true,

                // Category settings
                category_open: req.body.category_open,
                category_closed: req.body.category_closed,
                category_claimed: req.body.category_claimed,

                // Panel appearance
                panel_embed: req.body.panel_embed,
                button_style: req.body.button_style ?? 1,
                button_label: req.body.button_label ?? "Create Ticket",
                button_emoji: req.body.button_emoji,
                use_dropdown: req.body.use_dropdown ?? false,
                dropdown_placeholder: req.body.dropdown_placeholder,
                dropdown_description: req.body.dropdown_description,

                // Permission roles
                staff_roles: req.body.staff_roles ?? [],
                admin_roles: req.body.admin_roles ?? [],
                blacklisted_roles: req.body.blacklisted_roles ?? [],
                whitelisted_roles: req.body.whitelisted_roles ?? [],
                allowed_roles: req.body.allowed_roles ?? [],
                ping_roles: req.body.ping_roles ?? [],

                // Ticket settings
                naming_scheme: req.body.naming_scheme ?? "ticket-{number}",
                user_limit: req.body.user_limit ?? 1,
                cooldown: req.body.cooldown ?? 0,

                // Form/Modal settings
                require_topic: req.body.require_topic ?? false,
                require_form: req.body.require_form ?? false,
                form_fields: req.body.form_fields,

                // Automation
                auto_close_hours: req.body.auto_close_hours,
                auto_delete_hours: req.body.auto_delete_hours,
                auto_pin_first: req.body.auto_pin_first ?? true,

                // Claiming settings
                claiming_enabled: req.body.claiming_enabled ?? true,
                claim_mode: req.body.claim_mode ?? "toggle",
                only_claimer_unclaim: req.body.only_claimer_unclaim ?? true,
                only_claimer_actions: req.body.only_claimer_actions ?? false,
                claimer_permissions: req.body.claimer_permissions,
                claim_name_format: req.body.claim_name_format,

                // Close settings
                two_step_close: req.body.two_step_close ?? false,
                close_reasons: req.body.close_reasons,

                // Messages
                ticket_message: req.body.ticket_message,
                open_message: req.body.open_message,
                close_message: req.body.close_message,
                claim_message: req.body.claim_message,
                unclaim_message: req.body.unclaim_message,
                greeting_message: req.body.greeting_message,

                // Transcript settings
                transcript_channel: req.body.transcript_channel,
                transcript_format: req.body.transcript_format ?? "html",
                dm_transcript_close: req.body.dm_transcript_close ?? false,
                dm_transcript_delete: req.body.dm_transcript_delete ?? false,
                auto_transcript_close: req.body.auto_transcript_close ?? true,
                auto_transcript_delete: req.body.auto_transcript_delete ?? false,
                include_attachments: req.body.include_attachments ?? true,

                // Logging
                log_channel: req.body.log_channel,

                // Additional panel options
                dropdown_options: req.body.dropdown_options,
                form_title: req.body.form_title,
                attached_panels: req.body.attached_panels ?? []
            }
        });

        // Log the action
        await prisma.panelLogs.create({
            data: {
                user: res.locals.user_id,
                guild: req.params.guild_id,
                action: `Created ticket panel: ${panel.name}`
            }
        });

        // Invalidate cache
        await redis.unlink(`guild_${req.params.guild_id}`);

        return res.json({ panel });
    } catch (err: any) {
        console.error("[Ticket Panels] Error creating panel:", err);

        return res.status(500).json({ error: true, message: "Failed to create ticket panel", errorMessage: err });
    }
});

// PUT /guilds/:guild_id/ticket-panels/:panel_id - Update panel
TicketPanelRoutes.put("/:panel_id", async (req: Request, res: Response) => {
    try {
        // Verify panel exists and belongs to guild
        const existingPanel = await prisma.ticketPanel.findFirst({
            where: {
                id: req.params.panel_id,
                guild_id: req.params.guild_id
            }
        });

        if (!existingPanel) {
            return res.status(404).json({ error: true, message: "Panel not found" });
        }

        if (req.body.transcript_format !== undefined) {
            const normalized = normalizeTranscriptFormat(req.body.transcript_format);
            if (normalized === null) {
                return res.status(400).json({
                    error: true,
                    message: `Invalid transcript format. Must be one of: ${VALID_TRANSCRIPT_FORMATS.join(", ")}`
                });
            }
            req.body.transcript_format = normalized;
        }

        const panel = await prisma.ticketPanel.update({
            where: { id: req.params.panel_id },
            data: filterNulls({
                name: req.body.name,
                enabled: req.body.enabled,

                // Category settings
                category_open: req.body.category_open,
                category_closed: req.body.category_closed,
                category_claimed: req.body.category_claimed,

                // Panel appearance
                panel_embed: req.body.panel_embed,
                button_style: req.body.button_style,
                button_label: req.body.button_label,
                button_emoji: req.body.button_emoji,
                use_dropdown: req.body.use_dropdown,
                dropdown_placeholder: req.body.dropdown_placeholder,
                dropdown_description: req.body.dropdown_description,

                // Permission roles
                staff_roles: req.body.staff_roles,
                admin_roles: req.body.admin_roles,
                blacklisted_roles: req.body.blacklisted_roles,
                whitelisted_roles: req.body.whitelisted_roles,
                allowed_roles: req.body.allowed_roles,
                ping_roles: req.body.ping_roles,

                // Ticket settings
                naming_scheme: req.body.naming_scheme,
                user_limit: req.body.user_limit,
                cooldown: req.body.cooldown,

                // Form/Modal settings
                require_topic: req.body.require_topic,
                require_form: req.body.require_form,
                form_fields: req.body.form_fields,

                // Automation
                auto_close_hours: req.body.auto_close_hours,
                auto_delete_hours: req.body.auto_delete_hours,
                auto_pin_first: req.body.auto_pin_first,

                // Claiming settings
                claiming_enabled: req.body.claiming_enabled,
                claim_mode: req.body.claim_mode,
                only_claimer_unclaim: req.body.only_claimer_unclaim,
                only_claimer_actions: req.body.only_claimer_actions,
                claimer_permissions: req.body.claimer_permissions,
                claim_name_format: req.body.claim_name_format,

                // Close settings
                two_step_close: req.body.two_step_close,
                close_reasons: req.body.close_reasons,

                // Messages
                ticket_message: req.body.ticket_message,
                open_message: req.body.open_message,
                close_message: req.body.close_message,
                claim_message: req.body.claim_message,
                unclaim_message: req.body.unclaim_message,
                greeting_message: req.body.greeting_message,

                // Transcript settings
                transcript_channel: req.body.transcript_channel,
                transcript_format: req.body.transcript_format,
                dm_transcript_close: req.body.dm_transcript_close,
                dm_transcript_delete: req.body.dm_transcript_delete,
                auto_transcript_close: req.body.auto_transcript_close,
                auto_transcript_delete: req.body.auto_transcript_delete,
                include_attachments: req.body.include_attachments,

                // Logging
                log_channel: req.body.log_channel,

                // Additional panel options
                dropdown_options: req.body.dropdown_options,
                form_title: req.body.form_title,
                attached_panels: req.body.attached_panels
            })
        });

        // Log the action
        await prisma.panelLogs.create({
            data: {
                user: res.locals.user_id,
                guild: req.params.guild_id,
                action: `Updated ticket panel: ${panel.name}`
            }
        });

        // Invalidate cache
        await redis.unlink(`guild_${req.params.guild_id}`);

        // Notify bot to update panel message if it exists
        if (panel.message_id && panel.channel_id) {
            io.to("bots-shards").emit("ticket_panel_update", signEmit({
                guild_id: req.params.guild_id,
                panel_id: panel.id,
                panel: panel,
                botnumber: res.locals.serverSettings?.botnumber ?? 1
            }));
        }

        return res.json({ panel });
    } catch (err: any) {
        console.error("[Ticket Panels] Error updating panel:", err);

        if (err.code === 'P2002') {
            return res.status(400).json({
                error: true,
                message: "A panel with this name already exists"
            });
        }

        if (err.code === 'P2009' || err.code === 'P2012' || err.code === 'P2019') {
            return res.status(400).json({
                error: true,
                message: "Invalid field value provided",
                details: err.meta?.target || err.message
            });
        }

        return res.status(500).json({
            error: true,
            message: "Failed to update ticket panel",
            errorMessage: err.message || String(err)
        });
    }
});

// DELETE /guilds/:guild_id/ticket-panels/:panel_id - Delete panel
TicketPanelRoutes.delete("/:panel_id", async (req: Request, res: Response) => {
    try {
        // Verify panel exists and belongs to guild
        const existingPanel = await prisma.ticketPanel.findFirst({
            where: {
                id: req.params.panel_id,
                guild_id: req.params.guild_id
            }
        });

        if (!existingPanel) {
            return res.status(404).json({ error: true, message: "Panel not found" });
        }

        await prisma.ticketPanel.delete({
            where: { id: req.params.panel_id }
        });

        // Log the action
        await prisma.panelLogs.create({
            data: {
                user: res.locals.user_id,
                guild: req.params.guild_id,
                action: `Deleted ticket panel: ${existingPanel.name}`
            }
        });

        // Invalidate cache
        await redis.unlink(`guild_${req.params.guild_id}`);

        return res.status(204).send();
    } catch (err) {
        console.error("[Ticket Panels] Error deleting panel:", err);
        return res.status(500).json({ error: true, message: "Failed to delete ticket panel" });
    }
});

// POST /guilds/:guild_id/ticket-panels/:panel_id/send - Send panel to channel
TicketPanelRoutes.post("/:panel_id/send", async (req: Request, res: Response) => {
    try {
        const panel = await prisma.ticketPanel.findFirst({
            where: {
                id: req.params.panel_id,
                guild_id: req.params.guild_id
            }
        });

        if (!panel) {
            return res.status(404).json({ error: true, message: "Panel not found" });
        }

        const targetChannelId = req.body.channel_id;
        if (!targetChannelId) {
            return res.status(400).json({ error: true, message: "Channel ID is required" });
        }

        // Emit to bot with acknowledgment callback
        const result = await new Promise<{ message_id: string; channel_id: string } | null>((resolve) => {
            io.to("bots-shards").timeout(30000).emit("ticket_panel_send", signEmit({
                guild_id: req.params.guild_id,
                panel_id: panel.id,
                channel_id: targetChannelId,
                panel: panel,
                botnumber: res.locals.serverSettings?.botnumber ?? 1
            }), (err: any, responses: any[]) => {
                if (err) {
                    // Timeout or error
                    resolve(null);
                    return;
                }
                // Find successful response from bot that handled the guild
                const successResponse = responses.find((r: any) => r?.message_id);
                resolve(successResponse || null);
            });
        });

        if (!result) {
            return res.status(500).json({ error: true, message: "No bot available to handle this guild or request timed out" });
        }

        // Update panel with the message location
        await prisma.ticketPanel.update({
            where: { id: panel.id },
            data: {
                channel_id: result.channel_id,
                message_id: result.message_id
            }
        });

        // Log the action
        await prisma.panelLogs.create({
            data: {
                user: res.locals.user_id,
                guild: req.params.guild_id,
                action: `Sent ticket panel to channel: ${panel.name}`
            }
        });

        // Invalidate cache
        await redis.unlink(`guild_${req.params.guild_id}`);

        return res.json({ message_id: result.message_id, channel_id: result.channel_id });
    } catch (err) {
        console.error("[Ticket Panels] Error sending panel:", err);
        return res.status(500).json({ error: true, message: "Failed to send ticket panel" });
    }
});

// POST /guilds/:guild_id/ticket-panels/:panel_id/clone - Clone panel
TicketPanelRoutes.post("/:panel_id/clone", async (req: Request, res: Response) => {
    try {
        const sourcePanel = await prisma.ticketPanel.findFirst({
            where: {
                id: req.params.panel_id,
                guild_id: req.params.guild_id
            }
        });

        if (!sourcePanel) {
            return res.status(404).json({ error: true, message: "Panel not found" });
        }

        // Check panel limit
        const existingPanels = await prisma.ticketPanel.count({
            where: { guild_id: req.params.guild_id }
        });

        const maxPanels = 25;
        if (existingPanels >= maxPanels) {
            return res.status(400).json({
                error: true,
                message: `Maximum ${maxPanels} panels allowed per server`
            });
        }

        // Create clone (without id, channel_id, message_id)
        const { id, channel_id, message_id, created_at, updated_at, ...panelData } = sourcePanel;

        const clonedPanel = await prisma.ticketPanel.create({
            data: {
                ...panelData as any,
                name: req.body.name || `${sourcePanel.name} (Copy)`
            }
        });

        // Log the action
        await prisma.panelLogs.create({
            data: {
                user: res.locals.user_id,
                guild: req.params.guild_id,
                action: `Cloned ticket panel: ${sourcePanel.name} -> ${clonedPanel.name}`
            }
        });

        // Invalidate cache
        await redis.unlink(`guild_${req.params.guild_id}`);

        return res.json({ panel: clonedPanel });
    } catch (err: any) {
        console.error("[Ticket Panels] Error cloning panel:", err);

        if (err.code === 'P2002') {
            return res.status(400).json({
                error: true,
                message: "A panel with this name already exists"
            });
        }

        return res.status(500).json({ error: true, message: "Failed to clone ticket panel" });
    }
});

export default TicketPanelRoutes;
