import Logger from '@ayanaware/logger';
import { ComponentInteraction, VoiceChannel, Member, Constants } from "eris";
import { GuildResult } from "../../types/guild_result";
import { TempVoiceInterface, TempVoiceButtonId } from "../../types/temp-voice";
import bot from "../../base/bot";
import { redis } from "../../base/redis";
import { checkGuildPremiumStatus } from "../../assets/premium_check";
import { restoreUserPermission } from "./temp";

const logger = Logger.get();

// ============ TYPE DEFINITIONS ============

interface ModalSubmitInteraction {
    id: string;
    type: 5;
    guildID?: string;
    member?: Member;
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
    createMessage(content: any): Promise<void>;
    editOriginalMessage(content: any): Promise<any>;
}

// Discord voice regions
const VOICE_REGIONS = [
    { value: "automatic", label: "Automatic", emoji: "🌐" },
    { value: "brazil", label: "Brazil", emoji: "🇧🇷" },
    { value: "hongkong", label: "Hong Kong", emoji: "🇭🇰" },
    { value: "india", label: "India", emoji: "🇮🇳" },
    { value: "japan", label: "Japan", emoji: "🇯🇵" },
    { value: "rotterdam", label: "Rotterdam", emoji: "🇳🇱" },
    { value: "russia", label: "Russia", emoji: "🇷🇺" },
    { value: "singapore", label: "Singapore", emoji: "🇸🇬" },
    { value: "south-korea", label: "South Korea", emoji: "🇰🇷" },
    { value: "southafrica", label: "South Africa", emoji: "🇿🇦" },
    { value: "sydney", label: "Sydney", emoji: "🇦🇺" },
    { value: "us-central", label: "US Central", emoji: "🇺🇸" },
    { value: "us-east", label: "US East", emoji: "🇺🇸" },
    { value: "us-south", label: "US South", emoji: "🇺🇸" },
    { value: "us-west", label: "US West", emoji: "🇺🇸" }
];

// ============ PERMISSION CHECK HELPER ============

async function validateOwnership(
    interaction: ComponentInteraction | ModalSubmitInteraction,
    guildId: string,
    channelIdFromButton: string
): Promise<{ valid: boolean; channel?: VoiceChannel; ownerId?: string; error?: string }> {
    // Resolve the actual temp channel (with fallback to user's voice channel)
    const resolved = await resolveTempChannel(guildId, channelIdFromButton, interaction.member);
    if ('error' in resolved) {
        return { valid: false, error: resolved.error };
    }

    const { channelId, ownerId } = resolved;

    // Check user is the owner
    if (interaction.member?.id !== ownerId) {
        return { valid: false, error: "Only the channel owner can use these controls." };
    }

    // Get the channel
    const guild = bot.guilds.get(guildId);
    if (!guild) {
        return { valid: false, error: "Guild not found." };
    }

    const channel = guild.channels.get(channelId) as VoiceChannel;
    if (!channel) {
        return { valid: false, error: "Channel not found." };
    }

    // Check owner is present in the channel
    if (!channel.voiceMembers.has(ownerId)) {
        return { valid: false, error: "You must be in the channel to control it." };
    }

    return { valid: true, channel, ownerId };
}

/**
 * Resolves the actual temp voice channel to use.
 * If buttonChannelId is not a temp channel, falls back to user's current voice channel.
 */
async function resolveTempChannel(
    guildId: string,
    buttonChannelId: string,
    member: Member | undefined
): Promise<{ channelId: string; ownerId: string } | { error: string }> {
    const REDIS_KEY = `tempChannels_${guildId}`;

    // Try the channel ID from the button first
    let ownerId = await redis.hget(REDIS_KEY, buttonChannelId);
    if (ownerId) {
        return { channelId: buttonChannelId, ownerId };
    }

    // Fallback: check user's current voice channel
    if (!member) {
        return { error: "Could not identify user." };
    }

    const voiceChannelId = member.voiceState?.channelID;
    if (!voiceChannelId) {
        return { error: "You must be in a temporary voice channel to use these controls." };
    }

    ownerId = await redis.hget(REDIS_KEY, voiceChannelId);
    if (!ownerId) {
        return { error: "You are not in a temporary voice channel." };
    }

    return { channelId: voiceChannelId, ownerId };
}

// Helper to extract user ID from input (mention or raw ID)
function extractUserId(input: string): string | null {
    // Handle mention format: <@123456789012345678> or <@!123456789012345678>
    const mentionMatch = input.match(/<@!?(\d{17,19})>/);
    if (mentionMatch) return mentionMatch[1];

    // Handle plain ID
    const idMatch = input.match(/^(\d{17,19})$/);
    if (idMatch) return idMatch[1];

    return null;
}

// ============ MAIN INTERACTION HANDLER ============

export async function handleInteraction(
    __: any,
    interaction: ComponentInteraction | ModalSubmitInteraction,
    result: GuildResult
) {
    // Bot 1 doesn't handle temp voice panels
    if (result.botnumber === 1) return;

    // TempVoice panel is premium-only - verify guild has active subscription
    const premiumStatus = await checkGuildPremiumStatus(interaction.guildID!);
    if (!premiumStatus.allowed) {
        if ('createMessage' in interaction) {
            return interaction.createMessage({
                content: "The control panel is a Premium feature. Upgrade to use these controls.",
                flags: 64
            });
        }
        return;
    }

    const customId = interaction.data.custom_id;

    // Handle button clicks (type 3)
    if (interaction.type === 3) {
        const compInteraction = interaction as ComponentInteraction;

        // Parse custom_id: tv:{action}:{channelId}
        const parts = customId.split(':');
        if (parts.length < 3) return;

        const [, action, channelId] = parts;

        // Route to appropriate handler
        switch (action as TempVoiceButtonId | 'region_select') {
            case 'name':
                return handleNameButton(compInteraction, channelId);
            case 'limit':
                return handleLimitButton(compInteraction, channelId);
            case 'privacy':
                return handlePrivacyButton(__, compInteraction, channelId, result);
            case 'chat':
                return handleChatButton(__, compInteraction, channelId, result);
            case 'trust':
                return handleTrustButton(compInteraction, channelId);
            case 'untrust':
                return handleUntrustButton(compInteraction, channelId);
            case 'kick':
                return handleKickButton(compInteraction, channelId);
            case 'region':
                return handleRegionButton(compInteraction, channelId);
            case 'block':
                return handleBlockButton(compInteraction, channelId);
            case 'unblock':
                return handleUnblockButton(compInteraction, channelId);
            case 'claim':
                return handleClaimButton(__, compInteraction, channelId, result);
            case 'transfer':
                return handleTransferButton(compInteraction, channelId);
            case 'delete':
                return handleDeleteButton(__, compInteraction, channelId, result);
            case 'region_select':
                return handleRegionSelect(__, compInteraction, channelId, result);
            default:
                return compInteraction.createMessage({ content: "Unknown action.", flags: 64 });
        }
    }

    // Handle modal submissions (type 5)
    if (interaction.type === 5) {
        const modalInteraction = interaction as ModalSubmitInteraction;
        const parts = customId.split(':');
        if (parts.length < 3) return;

        const [, action, channelId] = parts;

        switch (action) {
            case 'name_input':
                return handleNameModal(__, modalInteraction, channelId, result);
            case 'limit_input':
                return handleLimitModal(__, modalInteraction, channelId, result);
            case 'trust_input':
                return handleTrustModal(__, modalInteraction, channelId, result);
            case 'untrust_input':
                return handleUntrustModal(__, modalInteraction, channelId, result);
            case 'kick_input':
                return handleKickModal(__, modalInteraction, channelId, result);
            case 'block_input':
                return handleBlockModal(__, modalInteraction, channelId, result);
            case 'unblock_input':
                return handleUnblockModal(__, modalInteraction, channelId, result);
            case 'transfer_input':
                return handleTransferModal(__, modalInteraction, channelId, result);
        }
    }
}

// ============ BUTTON HANDLERS ============

async function handleNameButton(interaction: ComponentInteraction, channelId: string) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    // Show modal for name input
    await (bot as any).requestHandler.request(
        "POST",
        `/interactions/${interaction.id}/${interaction.token}/callback`,
        true,
        {
            type: 9, // MODAL
            data: {
                title: "Rename Channel",
                custom_id: `tv:name_input:${channelId}`,
                components: [{
                    type: 1,
                    components: [{
                        type: 4,
                        custom_id: "name",
                        label: "New Channel Name",
                        style: 1,
                        min_length: 1,
                        max_length: 100,
                        placeholder: "Enter the new name for your channel...",
                        required: true
                    }]
                }]
            }
        }
    );
}

async function handleLimitButton(interaction: ComponentInteraction, channelId: string) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    await (bot as any).requestHandler.request(
        "POST",
        `/interactions/${interaction.id}/${interaction.token}/callback`,
        true,
        {
            type: 9,
            data: {
                title: "Set User Limit",
                custom_id: `tv:limit_input:${channelId}`,
                components: [{
                    type: 1,
                    components: [{
                        type: 4,
                        custom_id: "limit",
                        label: "User Limit (0-99, 0 = unlimited)",
                        style: 1,
                        min_length: 1,
                        max_length: 2,
                        placeholder: "Enter a number between 0 and 99...",
                        required: true
                    }]
                }]
            }
        }
    );
}

async function handlePrivacyButton(
    __: any,
    interaction: ComponentInteraction,
    channelId: string,
    _result: GuildResult
) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    await interaction.defer(64);

    const channel = validation.channel!;
    const guild = bot.guilds.get(interaction.guildID!)!;

    // Check current privacy state by looking at @everyone permission
    const everyoneOverwrite = channel.permissionOverwrites.get(guild.id);
    const isLocked = everyoneOverwrite && (BigInt(everyoneOverwrite.deny) & BigInt(Constants.Permissions.voiceConnect)) !== BigInt(0);

    try {
        if (isLocked) {
            // Unlock: Remove deny CONNECT from @everyone
            await channel.deletePermission(guild.id, "TempVoice: Unlocked");
            await interaction.editOriginalMessage({
                content: "🔓 Channel is now **unlocked**. Anyone can join."
            });
        } else {
            // Lock: Deny CONNECT to @everyone
            await channel.editPermission(
                guild.id,
                BigInt(0),
                BigInt(Constants.Permissions.voiceConnect),
                0,
                "TempVoice: Locked"
            );
            await interaction.editOriginalMessage({
                content: "🔒 Channel is now **locked**. Only trusted users can join."
            });
        }
    } catch (err: any) {
        logger.error(`[TempVoice] Error toggling privacy: ${err}`);
        await interaction.editOriginalMessage({ content: "Failed to change privacy settings." });
    }
}

async function handleChatButton(
    _: any,
    interaction: ComponentInteraction,
    channelId: string,
    _result: GuildResult
) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    await interaction.defer(64);

    const channel = validation.channel!;
    const guild = bot.guilds.get(interaction.guildID!)!;

    // Check current chat state by looking at @everyone SEND_MESSAGES permission
    const everyoneOverwrite = channel.permissionOverwrites.get(guild.id);
    const isChatDisabled = everyoneOverwrite && (BigInt(everyoneOverwrite.deny) & BigInt(Constants.Permissions.sendMessages)) !== BigInt(0);

    try {
        if (isChatDisabled) {
            // Enable chat: Remove deny SEND_MESSAGES from @everyone
            // Preserve other permissions by only modifying SEND_MESSAGES
            const currentAllow = everyoneOverwrite ? BigInt(everyoneOverwrite.allow) : BigInt(0);
            const currentDeny = everyoneOverwrite ? BigInt(everyoneOverwrite.deny) : BigInt(0);
            const newDeny = currentDeny & ~BigInt(Constants.Permissions.sendMessages);

            if (newDeny === BigInt(0) && currentAllow === BigInt(0)) {
                // No permissions left, remove the overwrite
                await channel.deletePermission(guild.id, "TempVoice: Chat enabled");
            } else {
                await channel.editPermission(
                    guild.id,
                    currentAllow,
                    newDeny,
                    0,
                    "TempVoice: Chat enabled"
                );
            }
            await interaction.editOriginalMessage({
                content: "💬 Text chat is now **enabled**."
            });
        } else {
            // Disable chat: Deny SEND_MESSAGES to @everyone
            const currentAllow = everyoneOverwrite ? BigInt(everyoneOverwrite.allow) : BigInt(0);
            const currentDeny = everyoneOverwrite ? BigInt(everyoneOverwrite.deny) : BigInt(0);
            const newDeny = currentDeny | BigInt(Constants.Permissions.sendMessages);

            await channel.editPermission(
                guild.id,
                currentAllow,
                newDeny,
                0,
                "TempVoice: Chat disabled"
            );
            await interaction.editOriginalMessage({
                content: "🔇 Text chat is now **disabled**."
            });
        }
    } catch (err: any) {
        logger.error(`[TempVoice] Error toggling chat: ${err}`);
        await interaction.editOriginalMessage({ content: "Failed to toggle text chat." });
    }
}

async function handleTrustButton(interaction: ComponentInteraction, channelId: string) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    await (bot as any).requestHandler.request(
        "POST",
        `/interactions/${interaction.id}/${interaction.token}/callback`,
        true,
        {
            type: 9,
            data: {
                title: "Trust User",
                custom_id: `tv:trust_input:${channelId}`,
                components: [{
                    type: 1,
                    components: [{
                        type: 4,
                        custom_id: "user",
                        label: "User ID or @mention",
                        style: 1,
                        min_length: 17,
                        max_length: 22,
                        placeholder: "Enter user ID (e.g., 123456789012345678)",
                        required: true
                    }]
                }]
            }
        }
    );
}

async function handleUntrustButton(interaction: ComponentInteraction, channelId: string) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    await (bot as any).requestHandler.request(
        "POST",
        `/interactions/${interaction.id}/${interaction.token}/callback`,
        true,
        {
            type: 9,
            data: {
                title: "Untrust User",
                custom_id: `tv:untrust_input:${channelId}`,
                components: [{
                    type: 1,
                    components: [{
                        type: 4,
                        custom_id: "user",
                        label: "User ID or @mention",
                        style: 1,
                        min_length: 17,
                        max_length: 22,
                        placeholder: "Enter user ID (e.g., 123456789012345678)",
                        required: true
                    }]
                }]
            }
        }
    );
}

async function handleKickButton(interaction: ComponentInteraction, channelId: string) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    await (bot as any).requestHandler.request(
        "POST",
        `/interactions/${interaction.id}/${interaction.token}/callback`,
        true,
        {
            type: 9,
            data: {
                title: "Kick User from Channel",
                custom_id: `tv:kick_input:${channelId}`,
                components: [{
                    type: 1,
                    components: [{
                        type: 4,
                        custom_id: "user",
                        label: "User ID or @mention",
                        style: 1,
                        min_length: 17,
                        max_length: 22,
                        placeholder: "Enter user ID (e.g., 123456789012345678)",
                        required: true
                    }]
                }]
            }
        }
    );
}

async function handleRegionButton(interaction: ComponentInteraction, channelId: string) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    // Show select menu for regions
    const options = VOICE_REGIONS.map(region => ({
        label: region.label,
        value: region.value,
        emoji: { name: region.emoji }
    }));

    await interaction.createMessage({
        content: "Select a voice region:",
        flags: 64,
        components: [{
            type: 1,
            components: [{
                type: 3, // String select
                custom_id: `tv:region_select:${channelId}`,
                placeholder: "Choose a region...",
                options
            }]
        }]
    });
}

async function handleBlockButton(interaction: ComponentInteraction, channelId: string) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    await (bot as any).requestHandler.request(
        "POST",
        `/interactions/${interaction.id}/${interaction.token}/callback`,
        true,
        {
            type: 9,
            data: {
                title: "Block User",
                custom_id: `tv:block_input:${channelId}`,
                components: [{
                    type: 1,
                    components: [{
                        type: 4,
                        custom_id: "user",
                        label: "User ID or @mention",
                        style: 1,
                        min_length: 17,
                        max_length: 22,
                        placeholder: "Enter user ID (e.g., 123456789012345678)",
                        required: true
                    }]
                }]
            }
        }
    );
}

async function handleUnblockButton(interaction: ComponentInteraction, channelId: string) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    await (bot as any).requestHandler.request(
        "POST",
        `/interactions/${interaction.id}/${interaction.token}/callback`,
        true,
        {
            type: 9,
            data: {
                title: "Unblock User",
                custom_id: `tv:unblock_input:${channelId}`,
                components: [{
                    type: 1,
                    components: [{
                        type: 4,
                        custom_id: "user",
                        label: "User ID or @mention",
                        style: 1,
                        min_length: 17,
                        max_length: 22,
                        placeholder: "Enter user ID (e.g., 123456789012345678)",
                        required: true
                    }]
                }]
            }
        }
    );
}

async function handleClaimButton(
    __: any,
    interaction: ComponentInteraction,
    channelIdFromButton: string,
    _result: GuildResult
) {
    // Resolve the actual temp channel (with fallback)
    const resolved = await resolveTempChannel(interaction.guildID!, channelIdFromButton, interaction.member);
    if ('error' in resolved) {
        return interaction.createMessage({ content: resolved.error, flags: 64 });
    }

    const { channelId, ownerId: currentOwnerId } = resolved;

    const guild = bot.guilds.get(interaction.guildID!)!;
    const channel = guild.channels.get(channelId) as VoiceChannel;
    if (!channel) {
        return interaction.createMessage({ content: "Channel not found.", flags: 64 });
    }

    // Check if current owner is still in the channel
    if (channel.voiceMembers.has(currentOwnerId)) {
        return interaction.createMessage({
            content: "The owner is still in the channel. You cannot claim it.",
            flags: 64
        });
    }

    // Check if claimer is in the channel
    if (!channel.voiceMembers.has(interaction.member!.id)) {
        return interaction.createMessage({
            content: "You must be in the channel to claim it.",
            flags: 64
        });
    }

    await interaction.defer(64);

    try {
        const REDIS_KEY = `tempChannels_${interaction.guildID}`;

        // Transfer ownership in Redis
        await redis.hset(REDIS_KEY, channelId, interaction.member!.id);

        // Update channel permissions - give new owner MANAGE_CHANNELS
        await channel.editPermission(
            interaction.member!.id,
            BigInt(16), // MANAGE_CHANNELS
            BigInt(0),
            1,
            "TempVoice: Claimed"
        );

        // Remove old owner's manage permission
        await channel.deletePermission(currentOwnerId, "TempVoice: Ownership transferred").catch(() => { });

        await interaction.editOriginalMessage({
            content: "👑 You are now the owner of this channel."
        });

        logger.info(`[TempVoice] ${interaction.member!.id} claimed channel ${channelId} from ${currentOwnerId}`);
    } catch (err: any) {
        logger.error(`[TempVoice] Error claiming channel: ${err}`);
        await interaction.editOriginalMessage({ content: "Failed to claim channel." });
    }
}

async function handleTransferButton(interaction: ComponentInteraction, channelId: string) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    await (bot as any).requestHandler.request(
        "POST",
        `/interactions/${interaction.id}/${interaction.token}/callback`,
        true,
        {
            type: 9,
            data: {
                title: "Transfer Ownership",
                custom_id: `tv:transfer_input:${channelId}`,
                components: [{
                    type: 1,
                    components: [{
                        type: 4,
                        custom_id: "user",
                        label: "User ID or @mention",
                        style: 1,
                        min_length: 17,
                        max_length: 22,
                        placeholder: "Enter the new owner's user ID",
                        required: true
                    }]
                }]
            }
        }
    );
}

async function handleDeleteButton(
    __: any,
    interaction: ComponentInteraction,
    channelId: string,
    result: GuildResult
) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    await interaction.defer(64);

    const REDIS_KEY = `tempChannels_${interaction.guildID}`;
    const channel = validation.channel!;
    const ownerId = validation.ownerId!;
    const actualChannelId = channel.id;

    try {
        // Delete channel
        await channel.delete("TempVoice: Owner deleted channel");

        // Clean up Redis
        await redis.hdel(REDIS_KEY, actualChannelId);

        // Restore owner's CONNECT permission on main channel if below limit
        if (result.temp) {
            await restoreUserPermission(interaction.guildID!, ownerId, result.temp);
        }

        logger.info(`[TempVoice] ${interaction.member!.id} deleted channel ${actualChannelId}`);

        await interaction.editOriginalMessage({ content: "🗑️ Channel deleted." }).catch(() => { });
    } catch (err: any) {
        logger.error(`[TempVoice] Error deleting channel: ${err}`);
        await interaction.editOriginalMessage({ content: "Failed to delete channel." }).catch(() => { });
    }
}

async function handleRegionSelect(
    __: any,
    interaction: ComponentInteraction,
    channelId: string,
    _result: GuildResult
) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.editParent({ content: validation.error!, components: [] });
    }

    const data = interaction.data as any;
    const selectedRegion = data.values?.[0];
    const region = selectedRegion === "automatic" ? null : selectedRegion;

    await interaction.deferUpdate();

    try {
        await validation.channel!.edit({ rtcRegion: region });

        const regionName = VOICE_REGIONS.find(r => r.value === selectedRegion)?.label || "Unknown";
        await interaction.editParent({
            content: `🌐 Voice region changed to **${regionName}**.`,
            components: []
        });
    } catch (err: any) {
        logger.error(`[TempVoice] Error changing region: ${err}`);
        await interaction.editParent({ content: "Failed to change region.", components: [] });
    }
}

// ============ MODAL HANDLERS ============

async function handleNameModal(
    __: any,
    interaction: ModalSubmitInteraction,
    channelId: string,
    _result: GuildResult
) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    let newName: string | undefined;
    for (const row of interaction.data.components || []) {
        for (const component of row.components || []) {
            if (component.custom_id === 'name') {
                newName = component.value;
            }
        }
    }

    if (!newName) {
        return interaction.createMessage({ content: "No name provided.", flags: 64 });
    }

    await interaction.defer(64);

    try {
        await validation.channel!.edit({ name: newName });
        await interaction.editOriginalMessage({ content: `✏️ Channel renamed to **${newName}**.` });
    } catch (err: any) {
        logger.error(`[TempVoice] Error renaming channel: ${err}`);
        await interaction.editOriginalMessage({ content: "Failed to rename channel." });
    }
}

async function handleLimitModal(
    __: any,
    interaction: ModalSubmitInteraction,
    channelId: string,
    _result: GuildResult
) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    let limitStr: string | undefined;
    for (const row of interaction.data.components || []) {
        for (const component of row.components || []) {
            if (component.custom_id === 'limit') {
                limitStr = component.value;
            }
        }
    }

    const limit = parseInt(limitStr || "0", 10);
    if (isNaN(limit) || limit < 0 || limit > 99) {
        return interaction.createMessage({ content: "Please enter a number between 0 and 99.", flags: 64 });
    }

    await interaction.defer(64);

    try {
        await validation.channel!.edit({ userLimit: limit });
        const limitText = limit === 0 ? "unlimited" : limit.toString();
        await interaction.editOriginalMessage({ content: `👥 User limit set to **${limitText}**.` });
    } catch (err: any) {
        logger.error(`[TempVoice] Error setting limit: ${err}`);
        await interaction.editOriginalMessage({ content: "Failed to set user limit." });
    }
}

async function handleTrustModal(
    __: any,
    interaction: ModalSubmitInteraction,
    channelId: string,
    _result: GuildResult
) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    let userInput: string | undefined;
    for (const row of interaction.data.components || []) {
        for (const component of row.components || []) {
            if (component.custom_id === 'user') {
                userInput = component.value;
            }
        }
    }

    const userId = extractUserId(userInput || "");
    if (!userId) {
        return interaction.createMessage({ content: "Invalid user ID format.", flags: 64 });
    }

    await interaction.defer(64);

    try {
        // Grant CONNECT permission to user
        await validation.channel!.editPermission(
            userId,
            BigInt(Constants.Permissions.voiceConnect),
            BigInt(0),
            1,
            "TempVoice: Trusted"
        );

        await interaction.editOriginalMessage({ content: `✅ <@${userId}> can now join your channel.` });
    } catch (err: any) {
        logger.error(`[TempVoice] Error trusting user: ${err}`);
        await interaction.editOriginalMessage({ content: "Failed to trust user." });
    }
}

async function handleUntrustModal(
    __: any,
    interaction: ModalSubmitInteraction,
    channelId: string,
    _result: GuildResult
) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    let userInput: string | undefined;
    for (const row of interaction.data.components || []) {
        for (const component of row.components || []) {
            if (component.custom_id === 'user') {
                userInput = component.value;
            }
        }
    }

    const userId = extractUserId(userInput || "");
    if (!userId) {
        return interaction.createMessage({ content: "Invalid user ID format.", flags: 64 });
    }

    await interaction.defer(64);

    try {
        // Remove user's permission overwrite
        await validation.channel!.deletePermission(userId, "TempVoice: Untrusted");
        await interaction.editOriginalMessage({ content: `❌ <@${userId}> is no longer trusted.` });
    } catch (err: any) {
        logger.error(`[TempVoice] Error untrusting user: ${err}`);
        await interaction.editOriginalMessage({ content: "Failed to untrust user." });
    }
}

async function handleKickModal(
    __: any,
    interaction: ModalSubmitInteraction,
    channelId: string,
    _result: GuildResult
) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    let userInput: string | undefined;
    for (const row of interaction.data.components || []) {
        for (const component of row.components || []) {
            if (component.custom_id === 'user') {
                userInput = component.value;
            }
        }
    }

    const userId = extractUserId(userInput || "");
    if (!userId) {
        return interaction.createMessage({ content: "Invalid user ID format.", flags: 64 });
    }

    // Cannot kick yourself
    if (userId === interaction.member?.id) {
        return interaction.createMessage({ content: "You cannot kick yourself.", flags: 64 });
    }

    const guild = bot.guilds.get(interaction.guildID!)!;
    const member = guild.members.get(userId);

    if (!member) {
        return interaction.createMessage({ content: "User not found in server.", flags: 64 });
    }

    // Check if user is in the channel
    if (!validation.channel!.voiceMembers.has(userId)) {
        return interaction.createMessage({ content: "User is not in your channel.", flags: 64 });
    }

    await interaction.defer(64);

    try {
        await member.edit({ channelID: null }, "TempVoice: Kicked by owner");
        await interaction.editOriginalMessage({ content: `👢 <@${userId}> has been kicked from your channel.` });
    } catch (err: any) {
        logger.error(`[TempVoice] Error kicking user: ${err}`);
        await interaction.editOriginalMessage({ content: "Failed to kick user." });
    }
}

async function handleBlockModal(
    __: any,
    interaction: ModalSubmitInteraction,
    channelId: string,
    _result: GuildResult
) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    let userInput: string | undefined;
    for (const row of interaction.data.components || []) {
        for (const component of row.components || []) {
            if (component.custom_id === 'user') {
                userInput = component.value;
            }
        }
    }

    const userId = extractUserId(userInput || "");
    if (!userId) {
        return interaction.createMessage({ content: "Invalid user ID format.", flags: 64 });
    }

    // Cannot block yourself
    if (userId === interaction.member?.id) {
        return interaction.createMessage({ content: "You cannot block yourself.", flags: 64 });
    }

    await interaction.defer(64);

    const guild = bot.guilds.get(interaction.guildID!)!;

    try {
        // Deny CONNECT permission to user
        await validation.channel!.editPermission(
            userId,
            BigInt(0),
            BigInt(Constants.Permissions.voiceConnect),
            1,
            "TempVoice: Blocked"
        );

        // If user is in the channel, kick them
        const member = guild.members.get(userId);
        if (member && validation.channel!.voiceMembers.has(userId)) {
            await member.edit({ channelID: null }, "TempVoice: Blocked and kicked");
        }

        await interaction.editOriginalMessage({ content: `🚫 <@${userId}> has been blocked from your channel.` });
    } catch (err: any) {
        logger.error(`[TempVoice] Error blocking user: ${err}`);
        await interaction.editOriginalMessage({ content: "Failed to block user." });
    }
}

async function handleUnblockModal(
    __: any,
    interaction: ModalSubmitInteraction,
    channelId: string,
    _result: GuildResult
) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    let userInput: string | undefined;
    for (const row of interaction.data.components || []) {
        for (const component of row.components || []) {
            if (component.custom_id === 'user') {
                userInput = component.value;
            }
        }
    }

    const userId = extractUserId(userInput || "");
    if (!userId) {
        return interaction.createMessage({ content: "Invalid user ID format.", flags: 64 });
    }

    await interaction.defer(64);

    try {
        // Remove user's permission overwrite (same as untrust)
        await validation.channel!.deletePermission(userId, "TempVoice: Unblocked");
        await interaction.editOriginalMessage({ content: `🔓 <@${userId}> has been unblocked.` });
    } catch (err: any) {
        logger.error(`[TempVoice] Error unblocking user: ${err}`);
        await interaction.editOriginalMessage({ content: "Failed to unblock user." });
    }
}

async function handleTransferModal(
    __: any,
    interaction: ModalSubmitInteraction,
    channelId: string,
    _result: GuildResult
) {
    const validation = await validateOwnership(interaction, interaction.guildID!, channelId);
    if (!validation.valid) {
        return interaction.createMessage({ content: validation.error!, flags: 64 });
    }

    let userInput: string | undefined;
    for (const row of interaction.data.components || []) {
        for (const component of row.components || []) {
            if (component.custom_id === 'user') {
                userInput = component.value;
            }
        }
    }

    const userId = extractUserId(userInput || "");
    if (!userId) {
        return interaction.createMessage({ content: "Invalid user ID format.", flags: 64 });
    }

    // Cannot transfer to yourself
    if (userId === interaction.member?.id) {
        return interaction.createMessage({ content: "You cannot transfer to yourself.", flags: 64 });
    }

    // Check if target is in the channel
    if (!validation.channel!.voiceMembers.has(userId)) {
        return interaction.createMessage({ content: "Target user must be in the channel.", flags: 64 });
    }

    await interaction.defer(64);

    const REDIS_KEY = `tempChannels_${interaction.guildID}`;
    const previousOwner = interaction.member!.id;

    try {
        // Transfer ownership in Redis
        await redis.hset(REDIS_KEY, channelId, userId);

        // Update permissions - give new owner MANAGE_CHANNELS
        await validation.channel!.editPermission(
            userId,
            BigInt(16), // MANAGE_CHANNELS
            BigInt(0),
            1,
            "TempVoice: New owner"
        );

        // Remove old owner's manage permission
        await validation.channel!.deletePermission(previousOwner, "TempVoice: Transferred ownership");

        await interaction.editOriginalMessage({
            content: `🔄 Ownership transferred to <@${userId}>.`
        });

        logger.info(`[TempVoice] ${previousOwner} transferred channel ${channelId} to ${userId}`);
    } catch (err: any) {
        logger.error(`[TempVoice] Error transferring channel: ${err}`);
        await interaction.editOriginalMessage({ content: "Failed to transfer ownership." });
    }
}

// ============ SOCKET HANDLERS ============

export async function handleInterfaceSend(data: {
    guild_id: string;
    channel_id: string;
    interface_config: TempVoiceInterface;
}): Promise<{ message_id: string; channel_id: string } | null> {
    try {
        const guild = bot.guilds.get(data.guild_id);
        if (!guild) return null;

        const channel = guild.channels.get(data.channel_id);
        // Allow text channels (0) and voice channels (2) - voice channels support text chat
        if (!channel || (channel.type !== 0 && channel.type !== 2)) return null;

        const { embedData, buttons } = data.interface_config;

        // Helper to validate URLs (must be valid and under Discord's 2048 char limit)
        const isValidUrl = (url: string | undefined): boolean => {
            if (!url || typeof url !== 'string') return false;
            if (url.length > 2048) return false;
            try {
                new URL(url);
                return true;
            } catch {
                return false;
            }
        };

        // Build embed from embedData
        let messageContent: any;
        if (embedData.type === 'message') {
            messageContent = { content: embedData.content };
        } else {
            // Validate and sanitize embed URLs
            const imageUrl = embedData.embed?.image?.url;
            const thumbnailUrl = embedData.embed?.thumbnail?.url;
            const authorIconUrl = embedData.embed?.author?.icon_url;
            const footerIconUrl = embedData.embed?.footer?.icon_url;

            messageContent = {
                content: embedData.content || undefined,
                embeds: [{
                    title: embedData.embed?.title,
                    description: embedData.embed?.description,
                    color: embedData.embed?.color,
                    author: embedData.embed?.author?.name ? {
                        name: embedData.embed.author.name,
                        url: embedData.embed.author.url || undefined,
                        icon_url: isValidUrl(authorIconUrl) ? authorIconUrl : undefined
                    } : undefined,
                    footer: embedData.embed?.footer?.text ? {
                        text: embedData.embed.footer.text,
                        icon_url: isValidUrl(footerIconUrl) ? footerIconUrl : undefined
                    } : undefined,
                    image: isValidUrl(imageUrl) ? { url: imageUrl } : undefined,
                    thumbnail: isValidUrl(thumbnailUrl) ? { url: thumbnailUrl } : undefined,
                    fields: embedData.embed?.fields
                }]
            };
        }

        // Button configuration - all gray (style 2) by default for unified appearance
        const BUTTON_CONFIG: Record<string, { label: string; style: number }> = {
            name: { label: "Rename", style: 2 },
            limit: { label: "Limit", style: 2 },
            privacy: { label: "Lock/Unlock", style: 2 },
            chat: { label: "Chat", style: 2 },
            trust: { label: "Trust", style: 2 },
            untrust: { label: "Untrust", style: 2 },
            kick: { label: "Kick", style: 2 },
            region: { label: "Region", style: 2 },
            block: { label: "Block", style: 2 },
            unblock: { label: "Unblock", style: 2 },
            claim: { label: "Claim", style: 2 },
            transfer: { label: "Transfer", style: 2 },
            delete: { label: "Delete", style: 2 }
        };

        // Build button components with the actual channel ID
        const enabledButtons = buttons.filter(b => b.enabled);
        const buttonComponents: any[] = [];

        for (const btn of enabledButtons) {
            const config = BUTTON_CONFIG[btn.id];
            if (config) {
                buttonComponents.push({
                    type: 2,
                    style: config.style,
                    label: config.label,
                    custom_id: `tv:${btn.id}:${data.channel_id}`
                });
            }
        }

        // Chunk buttons into rows of 5
        const rows: any[] = [];
        for (let i = 0; i < buttonComponents.length; i += 5) {
            rows.push({
                type: 1,
                components: buttonComponents.slice(i, i + 5)
            });
        }

        // Send message using bot.createMessage for universal channel support
        const message = await bot.createMessage(channel.id, {
            ...messageContent,
            components: rows
        });

        logger.info(`[TempVoice] Sent interface panel to channel ${channel.id} in guild ${data.guild_id}`);

        return { message_id: message.id, channel_id: channel.id };
    } catch (err: any) {
        logger.error(`[TempVoice] Error sending interface: ${err}`);
        return null;
    }
}
