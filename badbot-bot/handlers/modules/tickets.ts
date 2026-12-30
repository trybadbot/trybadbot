import Logger from '@ayanaware/logger';
import { ComponentInteraction, ComponentInteractionSelectMenuData, TextChannel, Constants, Member, Guild, Message, User } from "eris";
import { Prisma } from "@prisma/client";
import { GuildResult } from "../../types/guild_result";
import { database } from "../../base/prisma";
import bot from "../../base/bot";
import { redis } from "../../base/redis";
import { Editor } from "../../assets/Editor";
import { generateTranscript, sendTranscript } from "./tickets/transcript";

// Custom type for modal submit interactions (eris 0.17.x doesn't export this)
// We use 'any' for methods and properties not fully typed to maintain compatibility
interface ModalSubmitInteraction {
    id: string;
    type: 5;
    guildID?: string;
    member?: Member;
    user?: User;
    channel: any;
    data: {
        custom_id: string;
        components?: Array<{
            type: number;
            components?: Array<{
                type: number;
                custom_id: string;
                value: string;
            }>;
        }>;
    };
    defer(flags?: number): Promise<void>;
    createMessage(content: any, file?: any): Promise<void>;
    editOriginalMessage(content: any, file?: any): Promise<Message>;
    acknowledge(): Promise<void>;
}

// Permission overwrite structure for channel creation
interface PermissionOverwriteData {
    id: string;
    type: 0 | 1;  // 0 = role, 1 = member
    allow: bigint;
    deny: bigint;
}

const logger = Logger.get();
const cooldowns = new Map<string, number>();

// Helper to format emoji for Discord API
// Custom emojis need { id, name }, Unicode emojis need only { name }
function formatEmoji(emoji: any): { id?: string; name: string } | undefined {
    if (!emoji) return undefined;

    // Custom emoji: has a snowflake ID (numeric string)
    if (emoji.id && /^\d+$/.test(emoji.id)) {
        const name = emoji.name || emoji.native;
        if (!name) return undefined;
        return { id: emoji.id, name };
    }

    // Unicode emoji: prefer native character over shortcode name
    const name = emoji.native || emoji.name;
    if (!name) return undefined;
    return { name };
}

// ============ MAIN HANDLERS ============

export async function handleInteraction(
    __: any,
    interaction: ComponentInteraction | ModalSubmitInteraction,
    result: GuildResult
) {
    if (result.botnumber === 1) return;

    const customId = interaction.data.custom_id;

    if (interaction.type === 3) {
        const compInteraction = interaction as ComponentInteraction;

        if (customId.startsWith('tkt:create:')) {
            return handlePanelButton(__, compInteraction, result);
        }

        if (customId.startsWith('tkt:panel:')) {
            return handlePanelDropdown(__, compInteraction, result);
        }

        if (customId.startsWith('tkt:close:') ||
            customId.startsWith('tkt:claim:') ||
            customId.startsWith('tkt:unclaim:') ||
            customId.startsWith('tkt:lock:') ||
            customId.startsWith('tkt:unlock:') ||
            customId.startsWith('tkt:reopen:') ||
            customId.startsWith('tkt:transcript:') ||
            customId.startsWith('tkt:delete:') ||
            customId.startsWith('tkt:confirm_close:') ||
            customId.startsWith('tkt:cancel_close:') ||
            customId.startsWith('tkt:close_reason:') ||
            customId.startsWith('tkt:transfer:') ||
            customId.startsWith('tkt:transfer_select:')) {
            return handleTicketAction(__, compInteraction, result);
        }
    }

    if (interaction.type === 5) {
        const modalInteraction = interaction as ModalSubmitInteraction;

        if (customId.startsWith('tkt:form:') ||
            customId.startsWith('tkt:close_reason_input:')) {
            return handleTicketModal(__, modalInteraction, result);
        }
    }
}

// ============ PANEL HANDLERS ============

async function handlePanelButton(
    __: any,
    interaction: ComponentInteraction,
    result: GuildResult
) {
    const panelId = interaction.data.custom_id.split(':')[2];
    const panel = await getPanel(panelId);

    if (!panel || !panel.enabled) {
        return interaction.createMessage({
            content: "This ticket panel is no longer available.",
            flags: 64
        });
    }

    await createTicketFromPanel(__, interaction, panel, result);
}

async function handlePanelDropdown(
    __: any,
    interaction: ComponentInteraction,
    result: GuildResult
) {
    const data = interaction.data as ComponentInteractionSelectMenuData;
    const customId = interaction.data.custom_id;
    const selectedValue = data.values[0];

    let panelId: string;
    let originalValue: string;

    // Check if this is a combined dropdown (format: tkt:panel:combined:{hostPanelId})
    if (customId.startsWith('tkt:panel:combined:')) {
        // Combined dropdown: value format is {panelId}:{originalValue}
        const valueParts = selectedValue.split(':');
        panelId = valueParts[0];
        originalValue = valueParts.slice(1).join(':'); // Handle values with colons
    } else {
        // Legacy single panel dropdown (format: tkt:panel:{panelId})
        panelId = customId.split(':')[2];
        originalValue = selectedValue;
    }

    const panel = await getPanel(panelId);

    if (!panel || !panel.enabled) {
        return interaction.createMessage({
            content: "This ticket panel is no longer available.",
            flags: 64
        });
    }

    // Pass original value to createTicketFromPanel for topic tracking
    await createTicketFromPanel(__, interaction, panel, result, originalValue);
}

async function createTicketFromPanel(
    __: any,
    interaction: ComponentInteraction,
    panel: any,
    result: GuildResult,
    selectedOption?: string
) {
    const member = interaction.member;
    if (!member) return;

    const guild = bot.guilds.get(interaction.guildID!);
    if (!guild) return;

    if (isBlacklisted(member, panel)) {
        return interaction.createMessage({
            content: "You are not allowed to create tickets.",
            flags: 64
        });
    }

    if (!canCreateTicket(member, panel)) {
        return interaction.createMessage({
            content: "You don't have permission to create tickets.",
            flags: 64
        });
    }

    if (!isWhitelisted(member, panel) && panel.cooldown > 0) {
        const cooldownKey = `${interaction.guildID}:${member.id}:${panel.id}`;
        const lastCreated = cooldowns.get(cooldownKey);

        if (lastCreated) {
            const elapsed = Date.now() - lastCreated;
            const remaining = panel.cooldown * 1000 - elapsed;

            if (remaining > 0) {
                const seconds = Math.ceil(remaining / 1000);
                return interaction.createMessage({
                    content: `Please wait ${seconds} seconds before creating another ticket.`,
                    flags: 64
                });
            }
        }
    }

    if (panel.user_limit > 0) {
        const openTickets = await getUserOpenTickets(interaction.guildID!, member.id, panel.id);
        if (openTickets >= panel.user_limit) {
            return interaction.createMessage({
                content: `You already have ${openTickets} open ticket(s). Maximum allowed: ${panel.user_limit}`,
                flags: 64
            });
        }
    }

    // Check if modal would have any content
    const hasTopicField = panel.require_topic;
    const hasFormFields = panel.require_form && panel.form_fields &&
        (Array.isArray(panel.form_fields) ? panel.form_fields.length > 0 :
         (typeof panel.form_fields === 'string' && panel.form_fields.trim() !== '[]' && panel.form_fields.trim() !== ''));

    // Only show modal if there's content to display
    if (hasTopicField || hasFormFields) {
        return showTicketModal(interaction, panel, selectedOption);
    }

    // Skip modal - create ticket directly
    await interaction.defer(64);
    await createTicket(interaction, panel, result, member, guild, undefined, undefined, selectedOption);
}

async function showTicketModal(interaction: ComponentInteraction, panel: any, selectedOption?: string) {
    const components: any[] = [];

    if (panel.require_topic) {
        components.push({
            type: 1,
            components: [{
                type: 4,
                custom_id: "topic",
                label: "What is your ticket about?",
                style: 2,
                min_length: 10,
                max_length: 1000,
                placeholder: "Please describe your issue or question...",
                required: true
            }]
        });
    }

    if (panel.require_form && panel.form_fields) {
        const formFields = typeof panel.form_fields === 'string'
            ? JSON.parse(panel.form_fields)
            : panel.form_fields;

        // Discord modal limit is 5 components total - account for topic field
        const maxFormFields = panel.require_topic ? 4 : 5;
        const seenIds = new Set<string>();

        for (let i = 0; i < Math.min(formFields.length, maxFormFields); i++) {
            const field = formFields[i];
            // Ensure unique custom_id using index as prefix to avoid duplicates
            let customId = `field_${i}_${field.id || 'f'}`;

            // Extra safety: check for duplicates
            if (seenIds.has(customId)) {
                customId = `field_${i}_${Date.now()}`;
            }
            seenIds.add(customId);

            components.push({
                type: 1,
                components: [{
                    type: 4,
                    custom_id: customId,
                    label: (field.label || `Field ${i + 1}`).substring(0, 45),
                    style: field.style || 1,
                    min_length: field.min_length || 1,
                    max_length: field.max_length || 1000,
                    placeholder: field.placeholder,
                    required: field.required !== false
                }]
            });
        }
    }

    // Include selectedOption in custom_id if present (format: tkt:form:{panelId}:{selectedOption})
    const customId = selectedOption
        ? `tkt:form:${panel.id}:${selectedOption}`
        : `tkt:form:${panel.id}`;

    // Use raw request handler since Eris doesn't have createModal method
    await bot.requestHandler.request(
        "POST",
        `/interactions/${interaction.id}/${interaction.token}/callback`,
        true,
        {
            type: 9, // MODAL
            data: {
                title: (panel.form_title || `Create Ticket - ${panel.name}`).substring(0, 45),
                custom_id: customId,
                components
            }
        }
    );
}

async function createTicket(
    interaction: ComponentInteraction,
    panel: any,
    _result: GuildResult,
    member: any,
    guild: any,
    topic?: string,
    formData?: any,
    selectedOption?: string
) {
    try {
        const ticketNumber = await getNextTicketNumber(interaction.guildID!);
        const channelName = formatChannelName(
            panel.naming_scheme || 'ticket-{number}',
            ticketNumber,
            member.username
        );

        const permissionOverwrites = buildTicketPermissions(guild, member.id, panel);

        const channel = await guild.createChannel(channelName, 0, {
            parentID: panel.category_open || undefined,
            permissionOverwrites,
            topic: topic || `Ticket created by ${member.username}`,
            reason: `Ticket #${ticketNumber} created by ${member.username}`
        }) as TextChannel;

        const ticket = await database.ticket.create({
            data: {
                guild_id: interaction.guildID!,
                channel_id: channel.id,
                panel_id: panel.id,
                creator_id: member.id,
                ticket_number: ticketNumber,
                topic,
                status: 'open',
                priority: 'normal'
            }
        });

        await createTicketLog(ticket.id, interaction.guildID!, member.id, 'created', {
            panel_id: panel.id,
            panel_name: panel.name,
            topic,
            selected_option: selectedOption
        });

        if (panel.cooldown > 0) {
            const cooldownKey = `${interaction.guildID}:${member.id}:${panel.id}`;
            cooldowns.set(cooldownKey, Date.now());
            setTimeout(() => cooldowns.delete(cooldownKey), panel.cooldown * 1000);
        }

        const ticketEmbed = buildTicketEmbed(panel, ticket, member, topic, formData);
        const ticketComponents = buildTicketComponents(panel, ticket);

        const ticketMessage = await channel.createMessage({
            ...ticketEmbed,
            components: ticketComponents
        });

        if (panel.auto_pin_first) {
            await ticketMessage.pin().catch(() => { });
        }

        if (panel.ping_roles && panel.ping_roles.length > 0) {
            const pingMentions = panel.ping_roles
                .filter((roleId: string) => guild.roles.has(roleId))
                .map((roleId: string) => `<@&${roleId}>`)
                .join(' ');

            if (pingMentions) {
                const pingMsg = await channel.createMessage({
                    content: pingMentions,
                    allowedMentions: { roles: panel.ping_roles }
                });
                setTimeout(() => pingMsg.delete().catch(() => { }), 1000);
            }
        }

        if (panel.greeting_message) {
            const greeting = typeof panel.greeting_message === 'string'
                ? JSON.parse(panel.greeting_message)
                : panel.greeting_message;

            await channel.createMessage({
                ...Editor(
                    greeting,
                    ['[user]', member.mention],
                    ['[username]', member.username],
                    ['[ticket]', `#${ticketNumber}`],
                    ['[channel]', channel.mention]
                ) as any
            });
        }

        await interaction.editOriginalMessage({
            content: `Your ticket has been created: ${channel.mention}`,
        });

        await redis.unlink(`guild_${interaction.guildID}`);

        await sendTicketLog({
            guild,
            ticket,
            panel,
            userId: member.id,
            action: 'created',
            guildSettings: _result
        });

        logger.info(`[Tickets] Created ticket #${ticketNumber} for user ${member.id} in guild ${interaction.guildID}`);

    } catch (err: any) {
        logger.error("[Tickets] Error creating ticket:", err);
        await interaction.editOriginalMessage({
            content: "Failed to create ticket. Please try again later.",
        }).catch(() => { });
    }
}

// ============ MODAL HANDLERS ============

async function handleTicketModal(
    __: any,
    interaction: ModalSubmitInteraction,
    result: GuildResult
) {
    const customId = interaction.data.custom_id;

    if (customId.startsWith('tkt:form:')) {
        return handleTicketFormSubmit(interaction, result);
    }

    if (customId.startsWith('tkt:close_reason_input:')) {
        return handleCloseReasonInput(interaction, result);
    }
}

async function handleTicketFormSubmit(
    interaction: ModalSubmitInteraction,
    _result: GuildResult
) {
    // Extract panelId and optional selectedOption from custom_id
    // Format: tkt:form:{panelId} or tkt:form:{panelId}:{selectedOption}
    const customIdParts = interaction.data.custom_id.split(':');
    const panelId = customIdParts[2];
    const selectedOption = customIdParts[3]; // May be undefined if not from dropdown

    const panel = await getPanel(panelId);

    if (!panel || !panel.enabled) {
        return interaction.createMessage({
            content: "This ticket panel is no longer available.",
            flags: 64
        });
    }

    const member = interaction.member;
    if (!member) return;

    const guild = bot.guilds.get(interaction.guildID!);
    if (!guild) return;

    // Permission checks (same as createTicketFromPanel)
    if (isBlacklisted(member, panel)) {
        return interaction.createMessage({
            content: "You are not allowed to create tickets.",
            flags: 64
        });
    }

    if (!canCreateTicket(member, panel)) {
        return interaction.createMessage({
            content: "You don't have permission to create tickets.",
            flags: 64
        });
    }

    // Cooldown check with whitelist bypass
    if (!isWhitelisted(member, panel) && panel.cooldown > 0) {
        const cooldownKey = `${interaction.guildID}:${member.id}:${panel.id}`;
        const lastCreated = cooldowns.get(cooldownKey);

        if (lastCreated) {
            const elapsed = Date.now() - lastCreated;
            const remaining = panel.cooldown * 1000 - elapsed;

            if (remaining > 0) {
                const seconds = Math.ceil(remaining / 1000);
                return interaction.createMessage({
                    content: `Please wait ${seconds} seconds before creating another ticket.`,
                    flags: 64
                });
            }
        }
    }

    // User limit check
    if (panel.user_limit > 0) {
        const openTickets = await getUserOpenTickets(interaction.guildID!, member.id, panel.id);
        if (openTickets >= panel.user_limit) {
            return interaction.createMessage({
                content: `You already have ${openTickets} open ticket(s). Maximum allowed: ${panel.user_limit}`,
                flags: 64
            });
        }
    }

    await interaction.defer(64);

    let topic: string | undefined;
    const formData: Record<string, string> = {};

    for (const row of interaction.data.components || []) {
        for (const component of row.components || []) {
            if (component.custom_id === 'topic') {
                topic = component.value;
            } else if (component.custom_id.startsWith('field_')) {
                // custom_id format: field_{index}_{id} or field_{id} (legacy)
                const parts = component.custom_id.split('_');
                const fieldIndex = parts.length >= 3 ? parseInt(parts[1], 10) : -1;
                const fieldId = parts.length >= 3 ? parts.slice(2).join('_') : parts[1];

                if (panel.form_fields) {
                    const fields = typeof panel.form_fields === 'string'
                        ? JSON.parse(panel.form_fields)
                        : panel.form_fields;

                    // Try to match by id first, fallback to index
                    let field = fields.find((f: any) => f.id === fieldId);
                    if (!field && fieldIndex >= 0 && fieldIndex < fields.length) {
                        field = fields[fieldIndex];
                    }

                    if (field) {
                        formData[field.label || `Field ${fieldIndex + 1}`] = component.value;
                    }
                }
            }
        }
    }

    try {
        const ticketNumber = await getNextTicketNumber(interaction.guildID!);
        const channelName = formatChannelName(
            panel.naming_scheme || 'ticket-{number}',
            ticketNumber,
            member.username
        );

        const permissionOverwrites = buildTicketPermissions(guild, member.id, panel);

        const channel = await guild.createChannel(channelName, 0, {
            parentID: panel.category_open || undefined,
            permissionOverwrites,
            topic: topic || `Ticket created by ${member.username}`,
            reason: `Ticket #${ticketNumber} created by ${member.username}`
        }) as TextChannel;

        const ticket = await database.ticket.create({
            data: {
                guild_id: interaction.guildID!,
                channel_id: channel.id,
                panel_id: panel.id,
                creator_id: member.id,
                ticket_number: ticketNumber,
                topic,
                status: 'open',
                priority: 'normal'
            }
        });

        await createTicketLog(ticket.id, interaction.guildID!, member.id, 'created', {
            panel_id: panel.id,
            panel_name: panel.name,
            topic,
            form_data: formData,
            selected_option: selectedOption
        });

        const ticketEmbed = buildTicketEmbed(panel, ticket, member, topic, formData);
        const ticketComponents = buildTicketComponents(panel, ticket);

        const ticketMessage = await channel.createMessage({
            ...ticketEmbed,
            components: ticketComponents
        });

        if (panel.auto_pin_first) {
            await ticketMessage.pin().catch(() => { });
        }

        if (panel.ping_roles && panel.ping_roles.length > 0) {
            const pingMentions = panel.ping_roles
                .filter((roleId: string) => guild.roles.has(roleId))
                .map((roleId: string) => `<@&${roleId}>`)
                .join(' ');

            if (pingMentions) {
                const pingMsg = await channel.createMessage({
                    content: pingMentions,
                    allowedMentions: { roles: panel.ping_roles }
                });
                setTimeout(() => pingMsg.delete().catch(() => { }), 1000);
            }
        }

        if (panel.greeting_message) {
            const greeting = typeof panel.greeting_message === 'string'
                ? JSON.parse(panel.greeting_message)
                : panel.greeting_message;

            await channel.createMessage({
                ...Editor(
                    greeting,
                    ['[user]', member.mention],
                    ['[username]', member.username],
                    ['[ticket]', `#${ticketNumber}`],
                    ['[channel]', channel.mention]
                ) as any
            });
        }

        await interaction.editOriginalMessage({
            content: `Your ticket has been created: ${channel.mention}`,
        });

        await redis.unlink(`guild_${interaction.guildID}`);

        await sendTicketLog({
            guild,
            ticket,
            panel,
            userId: member.id,
            action: 'created',
            guildSettings: _result
        });

        logger.info(`[Tickets] Created ticket #${ticketNumber} for user ${member.id} in guild ${interaction.guildID} (via modal)`);

    } catch (err: any) {
        logger.error("[Tickets] Error creating ticket via modal:", err);
        await interaction.editOriginalMessage({
            content: "Failed to create ticket. Please try again later.",
        }).catch(() => { });
    }
}

async function handleCloseReasonInput(
    interaction: ModalSubmitInteraction,
    _result: GuildResult
) {
    const channelId = interaction.data.custom_id.split(':')[2];
    const ticket = await getTicketByChannel(channelId);

    if (!ticket) {
        return interaction.createMessage({
            content: "This ticket no longer exists.",
            flags: 64
        });
    }

    const member = interaction.member;
    if (!member) return;

    const guild = bot.guilds.get(interaction.guildID!);
    if (!guild) return;

    let reason: string | null = null;
    for (const row of interaction.data.components || []) {
        for (const component of row.components || []) {
            if (component.custom_id === 'reason') {
                reason = component.value;
            }
        }
    }

    await interaction.defer(64);

    let panel: any = null;
    if (ticket.panel_id) {
        panel = await getPanel(ticket.panel_id);
    }

    try {
        const channel = guild.channels.get(ticket.channel_id) as TextChannel;
        if (!channel) return;

        if (panel?.auto_transcript_close) {
            await sendTranscript(channel, ticket, panel, 'close');
        }

        await database.ticket.update({
            where: { id: ticket.id },
            data: {
                status: 'closed',
                closed_at: new Date(),
                close_reason: reason
            }
        });

        await createTicketLog(ticket.id, guild.id, member.id, 'closed', { reason });

        if (panel?.category_closed) {
            await channel.edit({
                parentID: panel.category_closed
            }).catch(() => { });
        }

        // CRITICAL: Deny BOTH viewChannel and sendMessages for @everyone to keep ticket private
        await channel.editPermission(guild.id, BigInt(0), BigInt(Constants.Permissions.viewChannel | Constants.Permissions.sendMessages), 0);
        // CRITICAL: Deny creator ALL access - closed tickets are staff-only
        await channel.editPermission(ticket.creator_id, BigInt(0), BigInt(Constants.Permissions.viewChannel | Constants.Permissions.sendMessages), 1);

        const newName = `closed-${ticket.ticket_number.toString().padStart(4, '0')}`;
        await channel.edit({ name: newName }).catch(() => { });

        const components: any[] = [{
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
        }];

        // Check if panel has custom close_message
        if (panel?.close_message) {
            const closeMessage = typeof panel.close_message === 'string'
                ? JSON.parse(panel.close_message)
                : panel.close_message;

            const processedMessage = Editor(
                closeMessage,
                ['[user]', member.mention],
                ['[username]', member.username],
                ['[ticket]', `#${ticket.ticket_number}`],
                ['[reason]', reason || 'No reason provided'],
                ['[duration]', formatDuration(Date.now() - new Date(ticket.created_at).getTime())]
            ) as any;

            await channel.createMessage({
                ...processedMessage,
                components
            });
        } else {
            // Fallback to default embed
            const closeEmbed = {
                embeds: [{
                    title: "Ticket Closed",
                    description: reason ? `Reason: ${reason}` : "This ticket has been closed.",
                    color: 0xFF0000,
                    fields: [
                        { name: "Closed By", value: member.mention, inline: true },
                        { name: "Duration", value: formatDuration(Date.now() - new Date(ticket.created_at).getTime()), inline: true }
                    ],
                    timestamp: new Date().toISOString()
                }]
            };

            await channel.createMessage({
                ...closeEmbed,
                components
            });
        }

        await interaction.editOriginalMessage({
            content: "Ticket has been closed.",
        });

        await redis.unlink(`guild_${guild.id}`);

        logger.info(`[Tickets] Closed ticket #${ticket.ticket_number} in guild ${guild.id} with reason: ${String(reason)}`);

    } catch (err: any) {
        logger.error("[Tickets] Error closing ticket via modal:", err);
        await interaction.editOriginalMessage({
            content: "Failed to close ticket."
        }).catch(() => { });
    }
}

// ============ ACTION HANDLERS ============

async function handleTicketAction(
    __: any,
    interaction: ComponentInteraction,
    result: GuildResult
) {
    const customId = interaction.data.custom_id;
    const [, action, channelId] = customId.split(':');

    const ticket = await getTicketByChannel(channelId);
    if (!ticket) {
        return interaction.createMessage({
            content: "This ticket no longer exists.",
            flags: 64
        });
    }

    let panel: any = null;
    if (ticket.panel_id) {
        panel = await getPanel(ticket.panel_id);
    }

    const member = interaction.member;
    if (!member) return;

    const guild = bot.guilds.get(interaction.guildID!);
    if (!guild) return;

    switch (action) {
        case 'close':
            return handleClose(interaction, ticket, panel, member, guild, result);
        case 'confirm_close':
            return handleConfirmClose(interaction, ticket, panel, member, guild, result);
        case 'cancel_close':
            return handleCancelClose(interaction);
        case 'claim':
            return handleClaim(interaction, ticket, panel, member, guild, result);
        case 'unclaim':
            return handleUnclaim(interaction, ticket, panel, member, guild, result);
        case 'lock':
            return handleLock(interaction, ticket, panel, member, guild, result);
        case 'unlock':
            return handleUnlock(interaction, ticket, panel, member, guild, result);
        case 'reopen':
            return handleReopen(interaction, ticket, panel, member, guild, result);
        case 'transcript':
            return handleTranscript(interaction, ticket, panel, member, guild);
        case 'delete':
            return handleDelete(interaction, ticket, panel, member, guild, result);
        case 'close_reason':
            return handleCloseReasonSelect(interaction, ticket, panel, member, guild, result);
        case 'transfer':
            return handleTransferButton(interaction, ticket, panel, member, guild);
        case 'transfer_select':
            return handleTransferSelect(interaction, ticket, panel, member, guild, result);
        default:
            return interaction.createMessage({
                content: "Unknown action.",
                flags: 64
            });
    }
}

async function handleClose(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any,
    _result: GuildResult
) {
    // Check if ticket is already closed
    if (ticket.status === 'closed') {
        return interaction.createMessage({
            content: "This ticket is already closed.",
            flags: 64
        });
    }

    const isCreator = ticket.creator_id === member.id;
    const staffMember = panel ? isStaff(member, panel) : false;
    const adminMember = panel ? isAdmin(member, panel) : false;

    if (!isCreator && !staffMember && !adminMember) {
        return interaction.createMessage({
            content: "You don't have permission to close this ticket.",
            flags: 64
        });
    }

    if (panel?.only_claimer_actions && ticket.claimed_by && ticket.claimed_by !== member.id && !adminMember) {
        return interaction.createMessage({
            content: "Only the staff member who claimed this ticket can close it.",
            flags: 64
        });
    }

    if (panel?.two_step_close) {
        return showCloseConfirmation(interaction, ticket);
    }

    if (panel?.close_reasons) {
        const reasons = typeof panel.close_reasons === 'string'
            ? JSON.parse(panel.close_reasons)
            : panel.close_reasons;

        if (reasons.length > 0) {
            return showCloseReasonSelect(interaction, ticket, reasons);
        }
    }

    // Acknowledge interaction before closing
    await interaction.deferUpdate();
    await closeTicket(interaction, ticket, panel, member, guild, null, _result);
}

async function showCloseConfirmation(interaction: ComponentInteraction, ticket: any) {
    await interaction.createMessage({
        content: "Are you sure you want to close this ticket?",
        flags: 64,
        components: [{
            type: 1,
            components: [
                {
                    type: 2,
                    style: 4,
                    label: "Confirm Close",
                    custom_id: `tkt:confirm_close:${ticket.channel_id}`
                },
                {
                    type: 2,
                    style: 2,
                    label: "Cancel",
                    custom_id: `tkt:cancel_close:${ticket.channel_id}`
                }
            ]
        }]
    });
}

async function showCloseReasonSelect(interaction: ComponentInteraction, ticket: any, reasons: any[]) {
    const options = reasons.slice(0, 25).map((reason: any) => ({
        label: reason.label.substring(0, 100),
        value: reason.id || reason.label,
        emoji: formatEmoji(reason.emoji)
    }));

    options.push({
        label: "Custom reason",
        value: "custom",
        emoji: { id: undefined, name: "📝" }
    });

    await interaction.createMessage({
        content: "Please select a reason for closing this ticket:",
        flags: 64,
        components: [{
            type: 1,
            components: [{
                type: 3,
                custom_id: `tkt:close_reason:${ticket.channel_id}`,
                placeholder: "Select a reason...",
                options
            }]
        }]
    });
}

async function handleConfirmClose(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any,
    _result: GuildResult
) {
    // Check if ticket is already closed
    if (ticket.status === 'closed') {
        return interaction.editParent({
            content: "This ticket is already closed.",
            components: []
        });
    }

    await interaction.deferUpdate();
    await closeTicket(interaction, ticket, panel, member, guild, null, _result);
}

async function handleCancelClose(interaction: ComponentInteraction) {
    await interaction.editParent({
        content: "Ticket close cancelled.",
        components: []
    });
}

async function handleCloseReasonSelect(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any,
    _result: GuildResult
) {
    // Check if ticket is already closed
    if (ticket.status === 'closed') {
        return interaction.editParent({
            content: "This ticket is already closed.",
            components: []
        });
    }

    const data = interaction.data as ComponentInteractionSelectMenuData;
    const reason = data.values[0];

    if (reason === 'custom') {
        // Use raw request handler since Eris doesn't have createModal method
        await bot.requestHandler.request(
            "POST",
            `/interactions/${interaction.id}/${interaction.token}/callback`,
            true,
            {
                type: 9, // MODAL
                data: {
                    title: "Close Ticket",
                    custom_id: `tkt:close_reason_input:${ticket.channel_id}`,
                    components: [{
                        type: 1,
                        components: [{
                            type: 4,
                            custom_id: "reason",
                            label: "Close Reason",
                            style: 2,
                            min_length: 1,
                            max_length: 500,
                            placeholder: "Enter a reason for closing this ticket...",
                            required: true
                        }]
                    }]
                }
            }
        );
        return;
    }

    await interaction.deferUpdate();
    await closeTicket(interaction, ticket, panel, member, guild, reason, _result);
}

async function closeTicket(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any,
    reason: string | null,
    _result: GuildResult
) {
    try {
        const channel = guild.channels.get(ticket.channel_id) as TextChannel;
        if (!channel) return;

        // Update the control panel message to disable buttons
        // Try to find the control panel by checking pinned messages first
        try {
            const controlPanelMessage = interaction.message;
            // Check if this message has the close button (it's the control panel)
            const hasCloseButton = controlPanelMessage?.components?.some((row: any) =>
                row.components?.some((comp: any) => comp.custom_id?.startsWith('tkt:close:'))
            );

            if (hasCloseButton) {
                // Disable all buttons on the control panel
                const disabledComponents = controlPanelMessage.components?.map((row: any) => ({
                    ...row,
                    components: row.components?.map((comp: any) => ({
                        ...comp,
                        disabled: true
                    }))
                })) || [];

                await interaction.editParent({
                    components: disabledComponents
                }).catch(() => { });
            } else {
                // The interaction came from an ephemeral message (confirmation/reason select)
                // Try to find the control panel message via pinned messages
                const pinnedMessages = await channel.getPins().catch(() => []);
                for (const msg of pinnedMessages) {
                    const isControlPanel = msg.components?.some((row: any) =>
                        row.components?.some((comp: any) => comp.custom_id?.startsWith('tkt:close:'))
                    );
                    if (isControlPanel) {
                        const disabledComponents = msg.components?.map((row: any) => ({
                            ...row,
                            components: row.components?.map((comp: any) => ({
                                ...comp,
                                disabled: true
                            }))
                        })) || [];

                        await msg.edit({ components: disabledComponents }).catch(() => { });
                        break;
                    }
                }
            }
        } catch { }

        if (panel?.auto_transcript_close) {
            await sendTranscript(channel, ticket, panel, 'close');
        }

        await database.ticket.update({
            where: { id: ticket.id },
            data: {
                status: 'closed',
                closed_at: new Date(),
                close_reason: reason
            }
        });

        await createTicketLog(ticket.id, guild.id, member.id, 'closed', { reason });

        if (panel?.category_closed) {
            await channel.edit({
                parentID: panel.category_closed
            }).catch(() => { });
        }

        // CRITICAL: Deny BOTH viewChannel and sendMessages for @everyone to keep ticket private
        await channel.editPermission(guild.id, BigInt(0), BigInt(Constants.Permissions.viewChannel | Constants.Permissions.sendMessages), 0);
        // CRITICAL: Deny creator ALL access - closed tickets are staff-only
        await channel.editPermission(ticket.creator_id, BigInt(0), BigInt(Constants.Permissions.viewChannel | Constants.Permissions.sendMessages), 1);

        const newName = `closed-${ticket.ticket_number.toString().padStart(4, '0')}`;
        await channel.edit({ name: newName }).catch(() => { });

        const components: any[] = [{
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
        }];

        // Check if panel has custom close_message
        if (panel?.close_message) {
            const closeMessage = typeof panel.close_message === 'string'
                ? JSON.parse(panel.close_message)
                : panel.close_message;

            const processedMessage = Editor(
                closeMessage,
                ['[user]', member.mention],
                ['[username]', member.username],
                ['[ticket]', `#${ticket.ticket_number}`],
                ['[reason]', reason || 'No reason provided'],
                ['[duration]', formatDuration(Date.now() - new Date(ticket.created_at).getTime())]
            ) as any;

            await channel.createMessage({
                ...processedMessage,
                components
            });
        } else {
            // Fallback to default embed
            const closeEmbed = {
                embeds: [{
                    title: "Ticket Closed",
                    description: reason ? `Reason: ${reason}` : "This ticket has been closed.",
                    color: 0xFF0000,
                    fields: [
                        { name: "Closed By", value: member.mention, inline: true },
                        { name: "Duration", value: formatDuration(Date.now() - new Date(ticket.created_at).getTime()), inline: true }
                    ],
                    timestamp: new Date().toISOString()
                }]
            };

            await channel.createMessage({
                ...closeEmbed,
                components
            });
        }

        await redis.unlink(`guild_${guild.id}`);

        await sendTicketLog({
            guild,
            ticket,
            panel,
            userId: member.id,
            action: 'closed',
            details: { reason },
            guildSettings: _result
        });

        logger.info(`[Tickets] Closed ticket #${ticket.ticket_number} in guild ${guild.id}`);

    } catch (err: any) {
        logger.error("[Tickets] Error closing ticket:", err);
    }
}

async function handleClaim(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any,
    result: GuildResult
) {
    if (panel && !panel.claiming_enabled) {
        return interaction.createMessage({
            content: "Claiming is not enabled for this ticket type.",
            flags: 64
        });
    }

    if (panel && !isStaff(member, panel)) {
        return interaction.createMessage({
            content: "Only staff members can claim tickets.",
            flags: 64
        });
    }

    if (ticket.claimed_by) {
        if (ticket.claimed_by === member.id) {
            return interaction.createMessage({
                content: "You have already claimed this ticket.",
                flags: 64
            });
        }

        if (panel?.claim_mode === 'toggle') {
            return interaction.createMessage({
                content: `This ticket is already claimed by <@${ticket.claimed_by}>. They must unclaim it first.`,
                flags: 64
            });
        }
    }

    await interaction.defer(64);

    try {
        const channel = guild.channels.get(ticket.channel_id) as TextChannel;

        await database.ticket.update({
            where: { id: ticket.id },
            data: {
                claimed_by: member.id,
                claimed_at: new Date(),
                status: 'claimed',
                first_response_at: ticket.first_response_at || new Date()
            }
        });

        await createTicketLog(ticket.id, guild.id, member.id, 'claimed');

        if (panel?.category_claimed && channel) {
            await channel.edit({
                parentID: panel.category_claimed
            }).catch(() => { });
        }

        if (panel?.claim_name_format && channel) {
            const newName = panel.claim_name_format
                .replace('{number}', ticket.ticket_number.toString().padStart(4, '0'))
                .replace('{username}', member.username)
                .toLowerCase()
                .replace(/[^a-z0-9-_]/g, '-')
                .substring(0, 100);

            await channel.edit({ name: newName }).catch(() => { });
        }

        if (channel) {
            await channel.createMessage({
                embeds: [{
                    description: `${member.mention} has claimed this ticket.`,
                    color: 0x0099FF,
                    timestamp: new Date().toISOString()
                }]
            });
        }

        await interaction.editOriginalMessage({
            content: "You have claimed this ticket."
        });

        await sendTicketLog({
            guild,
            ticket,
            panel,
            userId: member.id,
            action: 'claimed',
            guildSettings: result
        });

        logger.info(`[Tickets] ${member.id} claimed ticket #${ticket.ticket_number} in guild ${guild.id}`);

    } catch (err: any) {
        logger.error("[Tickets] Error claiming ticket:", err);
        await interaction.editOriginalMessage({
            content: "Failed to claim ticket."
        });
    }
}

async function handleUnclaim(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any,
    result: GuildResult
) {
    if (!ticket.claimed_by) {
        return interaction.createMessage({
            content: "This ticket is not claimed.",
            flags: 64
        });
    }

    if (panel?.only_claimer_unclaim && ticket.claimed_by !== member.id) {
        const isAdminMember = panel ? isAdmin(member, panel) : false;
        if (!isAdminMember) {
            return interaction.createMessage({
                content: "Only the staff member who claimed this ticket can unclaim it.",
                flags: 64
            });
        }
    }

    await interaction.defer(64);

    try {
        const channel = guild.channels.get(ticket.channel_id) as TextChannel;
        const previousClaimer = ticket.claimed_by;

        await database.ticket.update({
            where: { id: ticket.id },
            data: {
                claimed_by: null,
                claimed_at: null,
                status: 'open'
            }
        });

        await createTicketLog(ticket.id, guild.id, member.id, 'unclaimed', {
            previous_claimer: previousClaimer
        });

        if (panel?.category_open && channel) {
            await channel.edit({
                parentID: panel.category_open
            }).catch(() => { });
        }

        if (channel) {
            await channel.createMessage({
                embeds: [{
                    description: `${member.mention} has unclaimed this ticket.`,
                    color: 0xFF9900,
                    timestamp: new Date().toISOString()
                }]
            });
        }

        await interaction.editOriginalMessage({
            content: "You have unclaimed this ticket."
        });

        await sendTicketLog({
            guild,
            ticket,
            panel,
            userId: member.id,
            action: 'unclaimed',
            details: { previous_claimer: previousClaimer },
            guildSettings: result
        });

        logger.info(`[Tickets] ${member.id} unclaimed ticket #${ticket.ticket_number} in guild ${guild.id}`);

    } catch (err: any) {
        logger.error("[Tickets] Error unclaiming ticket:", err);
        await interaction.editOriginalMessage({
            content: "Failed to unclaim ticket."
        });
    }
}

async function handleLock(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any,
    result: GuildResult
) {
    if (panel && !isStaff(member, panel)) {
        return interaction.createMessage({
            content: "Only staff members can lock tickets.",
            flags: 64
        });
    }

    await interaction.defer(64);

    try {
        const channel = guild.channels.get(ticket.channel_id) as TextChannel;

        await database.ticket.update({
            where: { id: ticket.id },
            data: { status: 'locked' }
        });

        await createTicketLog(ticket.id, guild.id, member.id, 'locked');

        if (channel) {
            await channel.editPermission(ticket.creator_id, BigInt(Constants.Permissions.viewChannel | Constants.Permissions.readMessageHistory), BigInt(Constants.Permissions.sendMessages), 1);

            await channel.createMessage({
                embeds: [{
                    description: `🔒 ${member.mention} has locked this ticket.`,
                    color: 0xFFFF00,
                    timestamp: new Date().toISOString()
                }]
            });
        }

        await interaction.editOriginalMessage({
            content: "Ticket has been locked."
        });

        await sendTicketLog({
            guild,
            ticket,
            panel,
            userId: member.id,
            action: 'locked',
            guildSettings: result
        });

        logger.info(`[Tickets] ${member.id} locked ticket #${ticket.ticket_number} in guild ${guild.id}`);

    } catch (err: any) {
        logger.error("[Tickets] Error locking ticket:", err);
        await interaction.editOriginalMessage({
            content: "Failed to lock ticket."
        });
    }
}

async function handleUnlock(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any,
    result: GuildResult
) {
    if (panel && !isStaff(member, panel)) {
        return interaction.createMessage({
            content: "Only staff members can unlock tickets.",
            flags: 64
        });
    }

    await interaction.defer(64);

    try {
        const channel = guild.channels.get(ticket.channel_id) as TextChannel;

        const newStatus = ticket.claimed_by ? 'claimed' : 'open';
        await database.ticket.update({
            where: { id: ticket.id },
            data: { status: newStatus }
        });

        await createTicketLog(ticket.id, guild.id, member.id, 'unlocked');

        if (channel) {
            await channel.editPermission(ticket.creator_id, BigInt(Constants.Permissions.viewChannel | Constants.Permissions.sendMessages | Constants.Permissions.readMessageHistory | Constants.Permissions.attachFiles), BigInt(0), 1);

            await channel.createMessage({
                embeds: [{
                    description: `🔓 ${member.mention} has unlocked this ticket.`,
                    color: 0x00FF00,
                    timestamp: new Date().toISOString()
                }]
            });
        }

        await interaction.editOriginalMessage({
            content: "Ticket has been unlocked."
        });

        await sendTicketLog({
            guild,
            ticket,
            panel,
            userId: member.id,
            action: 'unlocked',
            guildSettings: result
        });

        logger.info(`[Tickets] ${member.id} unlocked ticket #${ticket.ticket_number} in guild ${guild.id}`);

    } catch (err: any) {
        logger.error("[Tickets] Error unlocking ticket:", err);
        await interaction.editOriginalMessage({
            content: "Failed to unlock ticket."
        });
    }
}

async function handleReopen(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any,
    result: GuildResult
) {
    if (ticket.status !== 'closed') {
        return interaction.createMessage({
            content: "This ticket is not closed.",
            flags: 64
        });
    }

    const isCreator = ticket.creator_id === member.id;
    const staffMember = panel ? isStaff(member, panel) : false;

    if (!isCreator && !staffMember) {
        return interaction.createMessage({
            content: "You don't have permission to reopen this ticket.",
            flags: 64
        });
    }

    await interaction.defer(64);

    try {
        const channel = guild.channels.get(ticket.channel_id) as TextChannel;

        await database.ticket.update({
            where: { id: ticket.id },
            data: {
                status: 'open',
                closed_at: null,
                close_reason: null
            }
        });

        await createTicketLog(ticket.id, guild.id, member.id, 'reopened');

        if (panel?.category_open && channel) {
            await channel.edit({
                parentID: panel.category_open
            }).catch(() => { });
        }

        if (channel) {
            await channel.editPermission(ticket.creator_id, BigInt(Constants.Permissions.viewChannel | Constants.Permissions.sendMessages | Constants.Permissions.readMessageHistory | Constants.Permissions.attachFiles), BigInt(0), 1);

            const newName = `ticket-${ticket.ticket_number.toString().padStart(4, '0')}`;
            await channel.edit({ name: newName }).catch(() => { });

            await channel.createMessage({
                embeds: [{
                    description: `🔓 ${member.mention} has reopened this ticket.`,
                    color: 0x00FF00,
                    timestamp: new Date().toISOString()
                }]
            });
        }

        await interaction.editOriginalMessage({
            content: "Ticket has been reopened."
        });

        await sendTicketLog({
            guild,
            ticket,
            panel,
            userId: member.id,
            action: 'reopened',
            guildSettings: result
        });

        logger.info(`[Tickets] ${member.id} reopened ticket #${ticket.ticket_number} in guild ${guild.id}`);

    } catch (err: any) {
        logger.error("[Tickets] Error reopening ticket:", err);
        await interaction.editOriginalMessage({
            content: "Failed to reopen ticket."
        });
    }
}

async function handleTranscript(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any
) {
    const isCreator = ticket.creator_id === member.id;
    const staffMember = panel ? isStaff(member, panel) : false;

    if (!isCreator && !staffMember) {
        return interaction.createMessage({
            content: "You don't have permission to generate a transcript.",
            flags: 64
        });
    }

    await interaction.defer(64);

    try {
        const channel = guild.channels.get(ticket.channel_id) as TextChannel;
        if (!channel) {
            return interaction.editOriginalMessage({
                content: "Ticket channel not found."
            });
        }

        const { buffer: transcript, extension } = await generateTranscript(channel, ticket, panel);
        const filename = `transcript-${ticket.ticket_number}.${extension}`;

        try {
            const dmChannel = await member.user.getDMChannel();
            await dmChannel.createMessage({
                content: `Here is the transcript for ticket #${ticket.ticket_number}:`,
            }, {
                file: transcript,
                name: filename
            });

            await interaction.editOriginalMessage({
                content: "Transcript has been sent to your DMs."
            });
        } catch {
            await channel.createMessage({
                content: `${member.mention} Here is the transcript:`,
            }, {
                file: transcript,
                name: filename
            });

            await interaction.editOriginalMessage({
                content: "Transcript has been sent in the channel (DMs are disabled)."
            });
        }

        await createTicketLog(ticket.id, guild.id, member.id, 'transcript_generated');

        logger.info(`[Tickets] ${member.id} generated transcript for ticket #${ticket.ticket_number} in guild ${guild.id}`);

    } catch (err: any) {
        logger.error("[Tickets] Error generating transcript:", err);
        await interaction.editOriginalMessage({
            content: "Failed to generate transcript."
        });
    }
}

async function handleDelete(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any,
    result: GuildResult
) {
    if (panel && !isStaff(member, panel)) {
        return interaction.createMessage({
            content: "Only staff members can delete tickets.",
            flags: 64
        });
    }

    await interaction.defer(64);

    try {
        const channel = guild.channels.get(ticket.channel_id) as TextChannel;

        if (panel?.auto_transcript_delete && channel) {
            await sendTranscript(channel, ticket, panel, 'delete');
        }

        await createTicketLog(ticket.id, guild.id, member.id, 'deleted');

        await sendTicketLog({
            guild,
            ticket,
            panel,
            userId: member.id,
            action: 'deleted',
            guildSettings: result
        });

        await database.ticketLog.deleteMany({
            where: { ticket_id: ticket.id }
        });

        await database.ticket.delete({
            where: { id: ticket.id }
        });

        if (channel) {
            await channel.delete(`Ticket deleted by ${member.username}`);
        }

        logger.info(`[Tickets] ${member.id} deleted ticket #${ticket.ticket_number} in guild ${guild.id}`);

    } catch (err: any) {
        logger.error("[Tickets] Error deleting ticket:", err);
        await interaction.editOriginalMessage({
            content: "Failed to delete ticket."
        }).catch(() => { });
    }
}

async function handleTransferButton(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any
) {
    // Only current claimer or admin can transfer
    if (!ticket.claimed_by) {
        return interaction.createMessage({
            content: "This ticket is not claimed. Claim it first before transferring.",
            flags: 64
        });
    }

    const isClaimer = ticket.claimed_by === member.id;
    const adminMember = panel ? isAdmin(member, panel) : false;

    if (!isClaimer && !adminMember) {
        return interaction.createMessage({
            content: "Only the current claimer or an admin can transfer this ticket.",
            flags: 64
        });
    }

    // Get staff members from roles
    const staffRoles = [...(panel?.staff_roles || []), ...(panel?.admin_roles || [])];
    const staffMembers: { id: string; username: string }[] = [];

    for (const guildMember of guild.members.values()) {
        if (guildMember.id === ticket.claimed_by) continue; // Skip current claimer
        if (staffRoles.some((roleId: string) => guildMember.roles.includes(roleId))) {
            staffMembers.push({
                id: guildMember.id,
                username: guildMember.username
            });
        }
    }

    if (staffMembers.length === 0) {
        return interaction.createMessage({
            content: "No other staff members available for transfer.",
            flags: 64
        });
    }

    // Build select menu with up to 25 staff members
    const options = staffMembers.slice(0, 25).map(staff => ({
        label: staff.username.substring(0, 100),
        value: staff.id,
        description: `Transfer to ${staff.username}`
    }));

    await interaction.createMessage({
        content: "Select a staff member to transfer this ticket to:",
        flags: 64,
        components: [{
            type: 1,
            components: [{
                type: 3,
                custom_id: `tkt:transfer_select:${ticket.channel_id}`,
                placeholder: "Select a staff member...",
                options
            }]
        }]
    });
}

async function handleTransferSelect(
    interaction: ComponentInteraction,
    ticket: any,
    panel: any,
    member: any,
    guild: any,
    result: GuildResult
) {
    const data = interaction.data as ComponentInteractionSelectMenuData;
    const targetUserId = data.values[0];

    // Verify permission again
    const isClaimer = ticket.claimed_by === member.id;
    const adminMember = panel ? isAdmin(member, panel) : false;

    if (!isClaimer && !adminMember) {
        return interaction.editParent({
            content: "You no longer have permission to transfer this ticket.",
            components: []
        });
    }

    await interaction.deferUpdate();

    try {
        const channel = guild.channels.get(ticket.channel_id) as TextChannel;
        const previousClaimer = ticket.claimed_by;

        // Update ticket
        await database.ticket.update({
            where: { id: ticket.id },
            data: {
                claimed_by: targetUserId,
                claimed_at: new Date()
            }
        });

        // Log the transfer
        await createTicketLog(ticket.id, guild.id, member.id, 'transferred', {
            from_user: previousClaimer,
            to_user: targetUserId
        });

        // Update channel name if claim_name_format is set
        if (panel?.claim_name_format && channel) {
            const targetMember = guild.members.get(targetUserId);
            if (targetMember) {
                const newName = panel.claim_name_format
                    .replace('{number}', ticket.ticket_number.toString().padStart(4, '0'))
                    .replace('{username}', targetMember.username)
                    .toLowerCase()
                    .replace(/[^a-z0-9-_]/g, '-')
                    .substring(0, 100);

                await channel.edit({ name: newName }).catch(() => { });
            }
        }

        // Send notification in channel
        if (channel) {
            await channel.createMessage({
                embeds: [{
                    description: `Ticket transferred from <@${previousClaimer}> to <@${targetUserId}> by ${member.mention}`,
                    color: 0x00FFFF,
                    timestamp: new Date().toISOString()
                }]
            });
        }

        await interaction.editParent({
            content: `Ticket transferred to <@${targetUserId}>.`,
            components: []
        });

        // Send log with global fallback
        await sendTicketLog({
            guild,
            ticket,
            panel,
            userId: member.id,
            action: 'transferred',
            details: { from_user: previousClaimer, to_user: targetUserId },
            guildSettings: result
        });

        logger.info(`[Tickets] ${member.id} transferred ticket #${ticket.ticket_number} from ${previousClaimer} to ${targetUserId}`);

    } catch (err: any) {
        logger.error("[Tickets] Error transferring ticket:", err);
        await interaction.editParent({
            content: "Failed to transfer ticket.",
            components: []
        }).catch(() => { });
    }
}

// ============ SOCKET HANDLERS ============

export async function handlePanelSend(data: {
    guild_id: string;
    panel_id: string;
    channel_id: string;
    panel: any;
}): Promise<{ message_id: string; channel_id: string } | null> {
    try {
        const guild = bot.guilds.get(data.guild_id);
        if (!guild) return null;

        const channel = guild.channels.get(data.channel_id) as TextChannel;
        if (!channel) return null;

        const panel = data.panel;

        let embedContent: any;
        if (panel.panel_embed) {
            embedContent = typeof panel.panel_embed === 'string'
                ? JSON.parse(panel.panel_embed)
                : panel.panel_embed;
        } else {
            embedContent = {
                embeds: [{
                    title: panel.name,
                    description: "Click the button below to create a ticket.",
                    color: 0x5865F2
                }]
            };
        }

        // Collect buttons and combined dropdown options
        // Multiple dropdown panels are COMBINED into a single dropdown menu
        const buttons: any[] = [];
        const combinedDropdownOptions: any[] = [];
        let dropdownHostPanel: any = null; // The panel whose dropdown will host all options

        // Helper to get options from a panel for the combined dropdown
        const getPanelDropdownOptions = (p: any): any[] => {
            if (p.dropdown_options && Array.isArray(p.dropdown_options) && p.dropdown_options.length > 0) {
                return p.dropdown_options.map((opt: any) => ({
                    label: (opt.label || p.name).substring(0, 100),
                    // Encode panel ID in value: panelId:originalValue
                    value: `${p.id}:${opt.value || p.id}`,
                    description: opt.description?.substring(0, 100),
                    emoji: formatEmoji(opt.emoji)
                }));
            } else {
                return [{
                    label: p.name.substring(0, 100),
                    value: `${p.id}:${p.id}`, // panelId:panelId for default option
                    description: p.dropdown_description?.substring(0, 100),
                    emoji: formatEmoji(p.button_emoji)
                }];
            }
        };

        // Process main panel
        if (panel.use_dropdown) {
            dropdownHostPanel = panel;
            combinedDropdownOptions.push(...getPanelDropdownOptions(panel));
        } else {
            buttons.push({
                type: 2,
                style: panel.button_style || 1,
                label: (panel.button_label || "Create Ticket").substring(0, 80),
                emoji: formatEmoji(panel.button_emoji),
                custom_id: `tkt:create:${panel.id}`
            });
        }

        // Process attached panels
        if (panel.attached_panels && Array.isArray(panel.attached_panels) && panel.attached_panels.length > 0) {
            for (const attachedPanelId of panel.attached_panels) {
                const attachedPanel = await getPanel(attachedPanelId);
                if (!attachedPanel || !attachedPanel.enabled) continue;

                if (attachedPanel.use_dropdown) {
                    // If no host yet, this becomes the host
                    if (!dropdownHostPanel) {
                        dropdownHostPanel = attachedPanel;
                    }
                    // Add options to combined dropdown
                    combinedDropdownOptions.push(...getPanelDropdownOptions(attachedPanel));
                } else {
                    buttons.push({
                        type: 2,
                        style: attachedPanel.button_style || 1,
                        label: (attachedPanel.button_label || "Create Ticket").substring(0, 80),
                        emoji: formatEmoji(attachedPanel.button_emoji),
                        custom_id: `tkt:create:${attachedPanel.id}`
                    });
                }
            }
        }

        // Build components array
        // Discord limit: 5 rows max, 5 buttons per row, 25 options per dropdown
        const components: any[] = [];

        if (buttons.length > 0) {
            components.push({
                type: 1,
                components: buttons.slice(0, 5) // Max 5 buttons per row
            });
        }

        // Add single combined dropdown if we have dropdown options
        if (dropdownHostPanel && combinedDropdownOptions.length > 0) {
            components.push({
                type: 1,
                components: [{
                    type: 3,
                    custom_id: `tkt:panel:combined:${dropdownHostPanel.id}`,
                    placeholder: dropdownHostPanel.dropdown_placeholder || "Select a ticket type...",
                    options: combinedDropdownOptions.slice(0, 25) // Discord limit
                }]
            });
        }

        const message = await channel.createMessage({
            ...embedContent,
            components
        });

        logger.info(`[Tickets] Sent panel ${panel.name} to channel ${channel.id} in guild ${data.guild_id}`);

        return { message_id: message.id, channel_id: channel.id };

    } catch (err: any) {
        logger.error("[Tickets] Error sending panel:", err);
        return null;
    }
}

export async function handlePanelUpdate(data: {
    guild_id: string;
    panel_id: string;
    panel: any;
}): Promise<{ success: boolean } | null> {
    try {
        const guild = bot.guilds.get(data.guild_id);
        if (!guild) return null;

        const panel = data.panel;
        if (!panel.channel_id || !panel.message_id) return null;

        const channel = guild.channels.get(panel.channel_id) as TextChannel;
        if (!channel) return null;

        const message = await channel.getMessage(panel.message_id).catch(() => null);
        if (!message) return null;

        let embedContent: any;
        if (panel.panel_embed) {
            embedContent = typeof panel.panel_embed === 'string'
                ? JSON.parse(panel.panel_embed)
                : panel.panel_embed;
        } else {
            embedContent = {
                embeds: [{
                    title: panel.name,
                    description: "Click the button below to create a ticket.",
                    color: 0x5865F2
                }]
            };
        }

        // Collect buttons and combined dropdown options
        // Multiple dropdown panels are COMBINED into a single dropdown menu
        const buttons: any[] = [];
        const combinedDropdownOptions: any[] = [];
        let dropdownHostPanel: any = null; // The panel whose dropdown will host all options

        // Helper to get options from a panel for the combined dropdown
        const getPanelDropdownOptions = (p: any): any[] => {
            if (p.dropdown_options && Array.isArray(p.dropdown_options) && p.dropdown_options.length > 0) {
                return p.dropdown_options.map((opt: any) => ({
                    label: (opt.label || p.name).substring(0, 100),
                    // Encode panel ID in value: panelId:originalValue
                    value: `${p.id}:${opt.value || p.id}`,
                    description: opt.description?.substring(0, 100),
                    emoji: formatEmoji(opt.emoji)
                }));
            } else {
                return [{
                    label: p.name.substring(0, 100),
                    value: `${p.id}:${p.id}`, // panelId:panelId for default option
                    description: p.dropdown_description?.substring(0, 100),
                    emoji: formatEmoji(p.button_emoji)
                }];
            }
        };

        // Process main panel
        if (panel.use_dropdown) {
            dropdownHostPanel = panel;
            combinedDropdownOptions.push(...getPanelDropdownOptions(panel));
        } else {
            buttons.push({
                type: 2,
                style: panel.button_style || 1,
                label: (panel.button_label || "Create Ticket").substring(0, 80),
                emoji: formatEmoji(panel.button_emoji),
                custom_id: `tkt:create:${panel.id}`
            });
        }

        // Process attached panels
        if (panel.attached_panels && Array.isArray(panel.attached_panels) && panel.attached_panels.length > 0) {
            for (const attachedPanelId of panel.attached_panels) {
                const attachedPanel = await getPanel(attachedPanelId);
                if (!attachedPanel || !attachedPanel.enabled) continue;

                if (attachedPanel.use_dropdown) {
                    // If no host yet, this becomes the host
                    if (!dropdownHostPanel) {
                        dropdownHostPanel = attachedPanel;
                    }
                    // Add options to combined dropdown
                    combinedDropdownOptions.push(...getPanelDropdownOptions(attachedPanel));
                } else {
                    buttons.push({
                        type: 2,
                        style: attachedPanel.button_style || 1,
                        label: (attachedPanel.button_label || "Create Ticket").substring(0, 80),
                        emoji: formatEmoji(attachedPanel.button_emoji),
                        custom_id: `tkt:create:${attachedPanel.id}`
                    });
                }
            }
        }

        // Build components array
        // Discord limit: 5 rows max, 5 buttons per row, 25 options per dropdown
        const components: any[] = [];

        if (buttons.length > 0) {
            components.push({
                type: 1,
                components: buttons.slice(0, 5) // Max 5 buttons per row
            });
        }

        // Add single combined dropdown if we have dropdown options
        if (dropdownHostPanel && combinedDropdownOptions.length > 0) {
            components.push({
                type: 1,
                components: [{
                    type: 3,
                    custom_id: `tkt:panel:combined:${dropdownHostPanel.id}`,
                    placeholder: dropdownHostPanel.dropdown_placeholder || "Select a ticket type...",
                    options: combinedDropdownOptions.slice(0, 25) // Discord limit
                }]
            });
        }

        await message.edit({
            ...embedContent,
            components
        });

        logger.info(`[Tickets] Updated panel ${panel.name} in guild ${data.guild_id}`);

        return { success: true };

    } catch (err: any) {
        logger.error("[Tickets] Error updating panel:", err);
        return null;
    }
}

// ============ HELPER FUNCTIONS ============

async function getPanel(panelId: string): Promise<any> {
    try {
        const panel = await database.ticketPanel.findUnique({
            where: { id: panelId }
        });
        return panel;
    } catch (err: any) {
        logger.error("[Tickets] Error fetching panel:", err);
        return null;
    }
}

async function getTicketByChannel(channelId: string): Promise<any> {
    try {
        const ticket = await database.ticket.findUnique({
            where: { channel_id: channelId }
        });
        return ticket;
    } catch (err: any) {
        logger.error("[Tickets] Error fetching ticket by channel:", err);
        return null;
    }
}

function isStaff(member: Member, panel: any): boolean {
    const staffRoles = [...(panel.staff_roles || []), ...(panel.admin_roles || [])];
    return staffRoles.some((roleId: string) => member.roles.includes(roleId));
}

function isAdmin(member: Member, panel: any): boolean {
    return (panel.admin_roles || []).some((roleId: string) => member.roles.includes(roleId));
}

function isBlacklisted(member: Member, panel: any): boolean {
    return (panel.blacklisted_roles || []).some((roleId: string) => member.roles.includes(roleId));
}

function isWhitelisted(member: Member, panel: any): boolean {
    if (!panel.whitelisted_roles || panel.whitelisted_roles.length === 0) return false;
    return panel.whitelisted_roles.some((roleId: string) => member.roles.includes(roleId));
}

function canCreateTicket(member: Member, panel: any): boolean {
    if (isBlacklisted(member, panel)) return false;
    if (!panel.allowed_roles || panel.allowed_roles.length === 0) return true;
    return panel.allowed_roles.some((roleId: string) => member.roles.includes(roleId));
}

async function getUserOpenTickets(guildId: string, userId: string, panelId?: string): Promise<number> {
    try {
        const where: any = {
            guild_id: guildId,
            creator_id: userId,
            status: { in: ['open', 'claimed'] }
        };
        if (panelId) where.panel_id = panelId;

        // Fetch tickets to validate channel existence
        const tickets = await database.ticket.findMany({
            where,
            select: { id: true, channel_id: true, ticket_number: true }
        });

        // Validate channels actually exist
        const guild = bot.guilds.get(guildId);
        if (!guild) return 0;

        let validCount = 0;
        for (const ticket of tickets) {
            if (guild.channels.has(ticket.channel_id)) {
                validCount++;
            } else {
                // Auto-close orphaned ticket (channel no longer exists)
                try {
                    await database.ticket.update({
                        where: { id: ticket.id },
                        data: {
                            status: 'deleted',
                            closed_at: new Date(),
                            close_reason: 'Channel no longer exists'
                        }
                    });
                    logger.info(`[Tickets] Auto-closed orphaned ticket #${ticket.ticket_number} in guild ${guildId}`);
                } catch (updateErr) {
                    logger.error(`[Tickets] Error auto-closing orphaned ticket: ${updateErr}`);
                }
            }
        }

        return validCount;
    } catch (err: any) {
        logger.error("[Tickets] Error counting user tickets:", err);
        return 0;
    }
}

async function getNextTicketNumber(guildId: string): Promise<number> {
    try {
        const lastTicket = await database.ticket.findFirst({
            where: { guild_id: guildId },
            orderBy: { ticket_number: 'desc' },
            select: { ticket_number: true }
        });
        return (lastTicket?.ticket_number || 0) + 1;
    } catch (err: any) {
        logger.error("[Tickets] Error getting next ticket number:", err);
        return 1;
    }
}

function formatChannelName(scheme: string, ticketNumber: number, username?: string): string {
    let name = scheme
        .replace('{number}', String(ticketNumber).padStart(4, '0'))
        .replace('{username}', username || 'unknown')
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, '-')
        .substring(0, 100);

    return name;
}

function buildTicketPermissions(
    guild: Guild,
    creatorId: string,
    panel: any
): PermissionOverwriteData[] {
    const permissions: PermissionOverwriteData[] = [];

    permissions.push({
        id: guild.id,
        type: 0,
        allow: BigInt(0),
        deny: BigInt(Constants.Permissions.viewChannel)
    });

    permissions.push({
        id: creatorId,
        type: 1,
        allow: BigInt(
            Constants.Permissions.viewChannel |
            Constants.Permissions.sendMessages |
            Constants.Permissions.readMessageHistory |
            Constants.Permissions.attachFiles |
            Constants.Permissions.embedLinks
        ),
        deny: BigInt(0)
    });

    permissions.push({
        id: bot.user.id,
        type: 1,
        allow: BigInt(
            Constants.Permissions.viewChannel |
            Constants.Permissions.sendMessages |
            Constants.Permissions.readMessageHistory |
            Constants.Permissions.manageChannels |
            Constants.Permissions.manageMessages |
            Constants.Permissions.attachFiles |
            Constants.Permissions.embedLinks
        ),
        deny: BigInt(0)
    });

    const allStaffRoles = [...(panel.staff_roles || []), ...(panel.admin_roles || [])];
    for (const roleId of allStaffRoles) {
        if (guild.roles.has(roleId)) {
            permissions.push({
                id: roleId,
                type: 0,
                allow: BigInt(
                    Constants.Permissions.viewChannel |
                    Constants.Permissions.sendMessages |
                    Constants.Permissions.readMessageHistory |
                    Constants.Permissions.attachFiles |
                    Constants.Permissions.embedLinks
                ),
                deny: BigInt(0)
            });
        }
    }

    return permissions;
}

async function createTicketLog(
    ticketId: number,
    guildId: string,
    userId: string,
    action: string,
    details?: any
): Promise<void> {
    try {
        await database.ticketLog.create({
            data: {
                ticket_id: ticketId,
                guild_id: guildId,
                user_id: userId,
                action,
                details: details ? JSON.stringify(details) : Prisma.JsonNull
            }
        });
    } catch (err: any) {
        logger.error("[Tickets] Error creating ticket log:", err);
    }
}

function formatDuration(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) return `${days}d ${hours % 24}h`;
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
}

function buildTicketEmbed(panel: any, ticket: any, member: any, topic?: string, formData?: any): any {
    if (panel.ticket_message) {
        const msg = typeof panel.ticket_message === 'string'
            ? JSON.parse(panel.ticket_message)
            : panel.ticket_message;

        return Editor(
            msg,
            ['[user]', member.mention],
            ['[username]', member.username],
            ['[ticket]', `#${ticket.ticket_number}`],
            ['[topic]', topic || 'No topic provided']
        );
    }

    const embed: any = {
        embeds: [{
            title: `Ticket #${ticket.ticket_number}`,
            description: topic || "Please describe your issue and a staff member will assist you shortly.",
            color: 0x5865F2,
            fields: [
                { name: "Created By", value: member.mention, inline: true },
                { name: "Status", value: "🟢 Open", inline: true }
            ],
            footer: { text: `Panel: ${panel.name}` },
            timestamp: new Date().toISOString()
        }]
    };

    if (formData && Object.keys(formData).length > 0) {
        for (const [key, value] of Object.entries(formData)) {
            embed.embeds[0].fields.push({
                name: key,
                value: String(value).substring(0, 1024),
                inline: false
            });
        }
    }

    return embed;
}

function buildTicketComponents(panel: any, ticket: any): any[] {
    const row1: any[] = [];
    const row2: any[] = [];

    row1.push({
        type: 2,
        style: 4,
        label: "Close",
        emoji: { name: "🔒" },
        custom_id: `tkt:close:${ticket.channel_id}`
    });

    if (panel.claiming_enabled) {
        row1.push({
            type: 2,
            style: 1,
            label: "Claim",
            emoji: { name: "✋" },
            custom_id: `tkt:claim:${ticket.channel_id}`
        });

        // Add transfer button when claiming is enabled
        row1.push({
            type: 2,
            style: 2,
            label: "Transfer",
            emoji: { name: "🔄" },
            custom_id: `tkt:transfer:${ticket.channel_id}`
        });
    }

    row1.push({
        type: 2,
        style: 2,
        label: "Transcript",
        emoji: { name: "📝" },
        custom_id: `tkt:transcript:${ticket.channel_id}`
    });

    // Add lock button
    row2.push({
        type: 2,
        style: 2,
        label: "Lock",
        emoji: { name: "🔐" },
        custom_id: `tkt:lock:${ticket.channel_id}`
    });

    // Add unlock button
    row2.push({
        type: 2,
        style: 2,
        label: "Unlock",
        emoji: { name: "🔓" },
        custom_id: `tkt:unlock:${ticket.channel_id}`
    });

    const components: any[] = [{
        type: 1,
        components: row1.slice(0, 5)
    }];

    if (row2.length > 0) {
        components.push({
            type: 1,
            components: row2.slice(0, 5)
        });
    }

    return components;
}

// ============ LOG FUNCTIONS ============

const LOG_COLORS: Record<string, number> = {
    created: 0x00FF00,
    claimed: 0x0099FF,
    unclaimed: 0xFF9900,
    closed: 0xFF0000,
    reopened: 0x00FF00,
    locked: 0xFFFF00,
    unlocked: 0xFFFF00,
    deleted: 0x000000,
    priority_changed: 0x9900FF,
    user_added: 0x00FFFF,
    user_removed: 0x00FFFF,
    transcript_generated: 0x808080,
    updated: 0x5865F2,
    transferred: 0x00FFFF,
    renamed: 0xAA00FF,
    permissions_changed: 0xAA00FF
};

const LOG_TITLES: Record<string, string> = {
    created: 'Ticket Created',
    claimed: 'Ticket Claimed',
    unclaimed: 'Ticket Unclaimed',
    closed: 'Ticket Closed',
    reopened: 'Ticket Reopened',
    locked: 'Ticket Locked',
    unlocked: 'Ticket Unlocked',
    deleted: 'Ticket Deleted',
    priority_changed: 'Priority Changed',
    user_added: 'User Added',
    user_removed: 'User Removed',
    transcript_generated: 'Transcript Generated',
    updated: 'Ticket Updated',
    transferred: 'Ticket Transferred',
    renamed: 'Ticket Renamed',
    permissions_changed: 'Permissions Changed'
};

async function sendTicketLog(data: {
    guild: Guild;
    ticket: any;
    panel: any;
    userId: string;
    action: string;
    details?: Record<string, any>;
    guildSettings?: any;
}): Promise<void> {
    try {
        const { guild, ticket, panel, userId, action, details, guildSettings } = data;

        // Check if this action is enabled for logging
        const ticketLogSettings = guildSettings?.ticket?.log_settings;
        const enabledActions = ticketLogSettings?.enabled_actions;

        // If enabled_actions is configured, check if this action is enabled
        // If not configured (null/undefined), allow all actions for backward compatibility
        if (Array.isArray(enabledActions) && !enabledActions.includes(action)) {
            return; // Action not enabled, skip logging
        }

        const embed: any = {
            title: LOG_TITLES[action] || `Ticket ${action}`,
            color: LOG_COLORS[action] || 0x5865F2,
            fields: [
                { name: "Ticket", value: `#${ticket.ticket_number}`, inline: true },
                { name: "Action By", value: `<@${userId}>`, inline: true }
            ],
            timestamp: new Date().toISOString(),
            footer: { text: panel ? `Panel: ${panel.name}` : 'Ticket System' }
        };

        const ticketChannel = guild.channels.get(ticket.channel_id);
        if (ticketChannel && action !== 'deleted') {
            embed.fields.push({ name: "Channel", value: `<#${ticket.channel_id}>`, inline: true });
        }

        embed.fields.push({ name: "Ticket Creator", value: `<@${ticket.creator_id}>`, inline: true });

        switch (action) {
            case 'created':
                embed.fields.push({ name: "Topic", value: ticket.topic || 'No topic provided', inline: false });
                break;
            case 'claimed':
                embed.description = `Claimed by <@${userId}>`;
                break;
            case 'unclaimed':
                if (details?.previous_claimer) {
                    embed.description = `Unclaimed by <@${userId}> (was claimed by <@${details.previous_claimer}>)`;
                }
                break;
            case 'closed':
                embed.fields.push({ name: "Reason", value: details?.reason || 'No reason provided', inline: false });
                if (ticket.created_at) {
                    embed.fields.push({ name: "Duration", value: formatDuration(Date.now() - new Date(ticket.created_at).getTime()), inline: true });
                }
                break;
            case 'priority_changed':
                embed.fields.push({ name: "Old Priority", value: details?.old_priority || 'Unknown', inline: true });
                embed.fields.push({ name: "New Priority", value: details?.new_priority || 'Unknown', inline: true });
                break;
            case 'user_added':
            case 'user_removed':
                if (details?.target_user) {
                    embed.fields.push({ name: action === 'user_added' ? 'Added User' : 'Removed User', value: `<@${details.target_user}>`, inline: true });
                }
                break;
            case 'transferred':
                if (details?.from_user && details?.to_user) {
                    embed.description = `Transferred from <@${details.from_user}> to <@${details.to_user}>`;
                }
                break;
            case 'deleted':
                embed.description = `Ticket #${ticket.ticket_number} has been permanently deleted.`;
                break;
            case 'locked':
                embed.description = `Ticket locked by <@${userId}>`;
                break;
            case 'unlocked':
                embed.description = `Ticket unlocked by <@${userId}>`;
                break;
            case 'reopened':
                embed.description = `Ticket reopened by <@${userId}>`;
                break;
            case 'renamed':
                if (details?.old_name && details?.new_name) {
                    embed.fields.push({ name: "Old Name", value: details.old_name, inline: true });
                    embed.fields.push({ name: "New Name", value: details.new_name, inline: true });
                }
                break;
            case 'permissions_changed':
                if (details?.change_type && details?.target) {
                    embed.fields.push({ name: "Change", value: details.change_type, inline: true });
                    embed.fields.push({ name: "Target", value: `<@${details.target}>`, inline: true });
                }
                break;
            case 'transcript_generated':
                embed.description = `Transcript generated by <@${userId}>`;
                if (details?.transcript_url) {
                    embed.fields.push({ name: "Transcript", value: `[View Transcript](${details.transcript_url})`, inline: false });
                }
                break;
        }

        // Determine log channel: panel-specific first, then global fallback from ticket log settings
        const logChannelId = panel?.log_channel || ticketLogSettings?.log_channel;

        if (logChannelId) {
            const logChannel = guild.channels.get(logChannelId) as TextChannel;
            if (logChannel) {
                await logChannel.createMessage({ embeds: [embed] }).catch(err => {
                    logger.warn(`[Tickets] Failed to send log to channel: ${err.message}`);
                });
            }
        }

    } catch (err: any) {
        logger.error("[Tickets] Error sending ticket log:", err);
    }
}

// Re-export for external use
export { generateTranscript };
