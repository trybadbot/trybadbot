import { AutocompleteInteraction, CommandInteraction, ComponentInteraction, GuildTextableWithThread, TextChannel, Member, User, Message } from "eris";

// Custom type for modal submit interactions (eris 0.17.x doesn't export this)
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
    reply?(content: any): Promise<void>;
}

import bot from "../../base/bot";
import getGuildSettings from '../../shared_functions';
import locale from "../../assets/locale_bot/index";
import { handleButtons, handleSelectMenu } from "../modules/reaction_roles";
import ping from "../utility/ping";
import points from "../utility/points";
import ban from "../mod/ban";
import MuteCommand from "../mod/mute";
import topCommand from "../leveling/top";
import dailyCommand from "../utility/daily";
import { handleButtonsReply, handleSelectMenuReply } from '../modules/message_builder';
import { handleInteraction as handleTicketInteraction } from '../modules/tickets';
import { handleInteraction as handleTempVoiceInteraction } from '../modules/tempvoice';

export default async function InteractionCreate(interaction: CommandInteraction<GuildTextableWithThread> | ComponentInteraction | AutocompleteInteraction | ModalSubmitInteraction) {
    if (!interaction.guildID) return interaction.reply?.({ content: `:x: Slash commands only work on servers`, flags: 64 });
    const guild = bot.guilds.get(interaction.guildID);
    if (!guild) return;
    let timeBeforeData = new Date().getTime();
    let result = await getGuildSettings(guild.id);
    if (result.blacklist) return interaction.reply?.({ content: `:x: This server is blacklisted`, flags: 64 });
    if (result.botnumber !== global.botnumber) {
        return interaction.reply?.({
            content: `:x: There is another bot being used for this server`,
            flags: 64
        })
    }
    let __ = locale(result.language || "en");
    require('../utility/help')(interaction, result, __);
    ping(interaction, result, __, timeBeforeData);

    ban(interaction as CommandInteraction<TextChannel>, result, __ as Function);
    MuteCommand(interaction as CommandInteraction<TextChannel>, result, __ as Function);
    require("../mod/role")(interaction, result, __);
    require('../mod/clear')(interaction, result, __);
    require("../utility/roles")(interaction, result);
    require("../mod/unmute")(interaction, result, __);
    points(interaction as CommandInteraction<GuildTextableWithThread>, result, __ as Function);
    topCommand(__, interaction as CommandInteraction<TextChannel>, result);
    dailyCommand(interaction as CommandInteraction<TextChannel>, result, __ as Function);
    // components -> buttons
    if (interaction.type === 3) {
        if (['reset_confirm', 'reset_cancel'].includes(interaction.data.custom_id)) require('../mod/reset').confirm(__, interaction, interaction.member, interaction.channel.id, interaction.data, result);
        if (['vip_select_status', 'vip_status_cancel', 'vip_select_presence'].includes(interaction.data.custom_id)) require('../vip').confirm(__, interaction, interaction.member, interaction.channel.id, interaction.data, result);
        if (['setxp_confirm', 'setxp_cancel'].includes(interaction.data.custom_id)) require('../leveling/setxp').confirm(__, interaction, interaction.member, interaction.channel.id, interaction.data, result);
        if (['setlevel_confirm', 'setlevel_cancel'].includes(interaction.data.custom_id)) require('../leveling/setlevel').confirm(__, interaction, interaction.member, interaction.channel.id, interaction.data, result);

        // Button handle
        if (interaction.member && interaction.data.custom_id.startsWith('rr:btn')) {
            handleButtons(__, interaction, interaction.message, interaction.member, result);
        }

        // Select menu handle
        if (interaction.member && interaction.data.custom_id.startsWith('rr:select')) {
            handleSelectMenu(__, interaction, interaction.message, interaction.member, result);
        }

        // Message builder: handle buttons
        if (interaction.data.custom_id.startsWith('mb:btn')) {
            handleButtonsReply(interaction, result);
        }

        // Message builder: handle select menu
        if (interaction.data.custom_id.startsWith('mb:select')) {
            handleSelectMenuReply(interaction, result);
        }

        if (interaction.data.custom_id.startsWith("refund")) {
            require('../my_commands').refund(interaction, interaction.data.custom_id);
        }

        if (interaction.data.custom_id.startsWith("token_audit")) {
            require('../my_commands').tokenAudit(interaction, interaction.data.custom_id);
        }

        // NEW STYLE COLLECTORS
        require('../../assets/interactions').processSelectableReason(__, interaction, result);

        // Ticket system: handle buttons/selects
        if (interaction.data.custom_id.startsWith('tkt:')) {
            handleTicketInteraction(__, interaction, result);
        }

        // TempVoice: handle buttons/selects
        if (interaction.data.custom_id.startsWith('tv:')) {
            handleTempVoiceInteraction(__, interaction, result);
        }
    }

    // Handle modal submissions (type 5)
    if (interaction.type === 5) {
        const modalInteraction = interaction as ModalSubmitInteraction;

        // Ticket system: handle modals
        if (modalInteraction.data.custom_id.startsWith('tkt:')) {
            handleTicketInteraction(__, modalInteraction, result);
        }

        // TempVoice: handle modals
        if (modalInteraction.data.custom_id.startsWith('tv:')) {
            handleTempVoiceInteraction(__, modalInteraction, result);
        }
    }
}
