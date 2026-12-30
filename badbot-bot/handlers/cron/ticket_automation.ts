import Logger from '@ayanaware/logger';
import schedule from "node-schedule";
import bot from "../../base/bot";
import { database } from "../../base/prisma";
import { TextChannel, Constants } from "eris";

const logger = Logger.get();

export default async function ticketAutomation() {
    // Only run on premium bots (botnumber > 1)
    if (botnumber === 1) return;

    // Run every 15 minutes for auto-close
    schedule.scheduleJob('*/15 * * * *', async () => {
        if (bot.options.firstShardID !== 0) return; // Only run on first shard

        logger.info("[Tickets] Running auto-close check...");
        await handleAutoClose();
    });

    // Run every hour for auto-delete
    schedule.scheduleJob('0 * * * *', async () => {
        if (bot.options.firstShardID !== 0) return;

        logger.info("[Tickets] Running auto-delete check...");
        await handleAutoDelete();
    });
}

async function handleAutoClose() {
    try {
        // Get all panels with auto_close_hours configured
        const panels = await database.ticketPanel.findMany({
            where: {
                auto_close_hours: { not: null },
                enabled: true
            },
            select: {
                id: true,
                guild_id: true,
                auto_close_hours: true,
                category_closed: true,
                auto_transcript_close: true,
                transcript_channel: true,
                log_channel: true,
                dm_transcript_close: true
            }
        });

        for (const panel of panels) {
            if (!panel.auto_close_hours) continue;

            const guild = bot.guilds.get(panel.guild_id);
            if (!guild) continue;

            // Calculate the cutoff time
            const cutoffTime = new Date();
            cutoffTime.setHours(cutoffTime.getHours() - panel.auto_close_hours);

            // Find tickets that should be auto-closed
            const tickets = await database.ticket.findMany({
                where: {
                    panel_id: panel.id,
                    status: { in: ['open', 'claimed'] },
                    OR: [
                        { last_message_at: { lte: cutoffTime } },
                        { last_message_at: null, created_at: { lte: cutoffTime } }
                    ]
                },
                take: 10 // Process 10 at a time to avoid rate limits
            });

            for (const ticket of tickets) {
                try {
                    const channel = guild.channels.get(ticket.channel_id) as TextChannel;
                    if (!channel) {
                        // Channel doesn't exist, mark ticket as closed
                        await database.ticket.update({
                            where: { id: ticket.id },
                            data: {
                                status: 'closed',
                                closed_at: new Date(),
                                close_reason: 'Auto-closed: Channel not found'
                            }
                        });
                        continue;
                    }

                    // Generate transcript if enabled
                    if (panel.auto_transcript_close) {
                        try {
                            const { sendTranscript } = await import('../modules/tickets/transcript');
                            await sendTranscript(channel, ticket as any, panel as any, 'close');
                        } catch (err: any) {
                            logger.warn(`[Tickets] Failed to generate transcript for auto-close: ${err}`);
                        }
                    }

                    // Update ticket status
                    await database.ticket.update({
                        where: { id: ticket.id },
                        data: {
                            status: 'closed',
                            closed_at: new Date(),
                            close_reason: 'Auto-closed due to inactivity'
                        }
                    });

                    // Log the close action
                    await database.ticketLog.create({
                        data: {
                            ticket_id: ticket.id,
                            guild_id: panel.guild_id,
                            user_id: bot.user.id,
                            action: 'closed',
                            details: JSON.stringify({ reason: 'Auto-closed due to inactivity', auto: true })
                        }
                    });

                    // Move to closed category if configured
                    if (panel.category_closed) {
                        await channel.edit({
                            parentID: panel.category_closed
                        }).catch(() => { });
                    }

                    // Lock channel permissions
                    await channel.editPermission(guild.id, BigInt(0), BigInt(Constants.Permissions.sendMessages), 0);
                    await channel.editPermission(ticket.creator_id, BigInt(Constants.Permissions.viewChannel | Constants.Permissions.readMessageHistory), BigInt(Constants.Permissions.sendMessages), 1);

                    // Rename channel
                    const newName = `closed-${ticket.ticket_number.toString().padStart(4, '0')}`;
                    await channel.edit({ name: newName }).catch(() => { });

                    // Send close message
                    await channel.createMessage({
                        embeds: [{
                            title: "Ticket Auto-Closed",
                            description: "This ticket has been automatically closed due to inactivity.",
                            color: 0xFF0000,
                            fields: [
                                { name: "Inactivity Period", value: `${panel.auto_close_hours} hours`, inline: true }
                            ],
                            timestamp: new Date().toISOString()
                        }],
                        components: [{
                            type: 1,
                            components: [
                                {
                                    type: 2,
                                    style: 3,
                                    label: "Reopen",
                                    emoji: { name: "🔓" },
                                    custom_id: `tkt:reopen:${ticket.channel_id}`
                                },
                                {
                                    type: 2,
                                    style: 2,
                                    label: "Transcript",
                                    emoji: { name: "📝" },
                                    custom_id: `tkt:transcript:${ticket.channel_id}`
                                },
                                {
                                    type: 2,
                                    style: 4,
                                    label: "Delete",
                                    emoji: { name: "🗑️" },
                                    custom_id: `tkt:delete:${ticket.channel_id}`
                                }
                            ]
                        }]
                    });

                    logger.info(`[Tickets] Auto-closed ticket #${ticket.ticket_number} in guild ${panel.guild_id}`);

                    // Small delay to avoid rate limits
                    await new Promise(resolve => setTimeout(resolve, 1000));

                } catch (err: any) {
                    logger.error(`[Tickets] Error auto-closing ticket #${ticket.ticket_number}: ${err}`);
                }
            }
        }
    } catch (err: any) {
        logger.error("[Tickets] Auto-close cron error:", err);
    }
}

async function handleAutoDelete() {
    try {
        // Get all panels with auto_delete_hours configured
        const panels = await database.ticketPanel.findMany({
            where: {
                auto_delete_hours: { not: null },
                enabled: true
            },
            select: {
                id: true,
                guild_id: true,
                auto_delete_hours: true,
                auto_transcript_delete: true,
                transcript_channel: true,
                log_channel: true,
                dm_transcript_delete: true
            }
        });

        for (const panel of panels) {
            if (!panel.auto_delete_hours) continue;

            const guild = bot.guilds.get(panel.guild_id);
            if (!guild) continue;

            // Calculate the cutoff time
            const cutoffTime = new Date();
            cutoffTime.setHours(cutoffTime.getHours() - panel.auto_delete_hours);

            // Find closed tickets that should be auto-deleted
            const tickets = await database.ticket.findMany({
                where: {
                    panel_id: panel.id,
                    status: 'closed',
                    closed_at: { lte: cutoffTime }
                },
                take: 5 // Process 5 at a time to avoid rate limits
            });

            for (const ticket of tickets) {
                try {
                    const channel = guild.channels.get(ticket.channel_id) as TextChannel;

                    // Generate transcript before deletion if enabled
                    if (panel.auto_transcript_delete && channel) {
                        try {
                            const { sendTranscript } = await import('../modules/tickets/transcript');
                            await sendTranscript(channel, ticket as any, panel as any, 'delete');
                        } catch (err: any) {
                            logger.warn(`[Tickets] Failed to generate transcript for auto-delete: ${err}`);
                        }
                    }

                    // Log the deletion
                    await database.ticketLog.create({
                        data: {
                            ticket_id: ticket.id,
                            guild_id: panel.guild_id,
                            user_id: bot.user.id,
                            action: 'deleted',
                            details: JSON.stringify({ reason: 'Auto-deleted after closure period', auto: true })
                        }
                    });

                    // Delete ticket logs
                    await database.ticketLog.deleteMany({
                        where: { ticket_id: ticket.id }
                    });

                    // Delete ticket record
                    await database.ticket.delete({
                        where: { id: ticket.id }
                    });

                    // Delete channel if it exists
                    if (channel) {
                        await channel.delete(`Auto-deleted ticket #${ticket.ticket_number}`);
                    }

                    logger.info(`[Tickets] Auto-deleted ticket #${ticket.ticket_number} in guild ${panel.guild_id}`);

                    // Small delay to avoid rate limits
                    await new Promise(resolve => setTimeout(resolve, 2000));

                } catch (err: any) {
                    logger.error(`[Tickets] Error auto-deleting ticket #${ticket.ticket_number}: ${err}`);
                }
            }
        }
    } catch (err: any) {
        logger.error("[Tickets] Auto-delete cron error:", err);
    }
}
