import Logger from '@ayanaware/logger';
import { Message, TextChannel } from 'eris';
import locale from '../../assets/locale_bot/index';
import bot from '../../base/bot';

import { database } from '../../base/prisma';
import { setDailyStatsTTL } from '../../base/redis_utils';
import socket from '../../base/socket';
import getGuildSettings, { checkGuildForUpdate } from '../../shared_functions';
import { GuildResult } from '../../types/guild_result';
import warnCommand from '../mod/warn';
import AutoResponderModule from '../modules/auto_responder'
import protection from '../modules/protection';
import { commands as TempCommands } from '../modules/temp'
import dailyCommand from '../utility/daily';
import pointsPrefixCommand from '../utility/hack/points';
import ping from '../utility/ping';
import titleCommand from '../utility/title';
import { proGamerWhitelist } from './guildMemberAdd';

const redis = require('../../base/redis').redis;

const logger = Logger.get();

// Ticket activity tracking - debounce updates (max once per 60s per channel)
const ticketActivityDebounce = new Map<string, number>();
const TICKET_ACTIVITY_DEBOUNCE_MS = 60000; // 60 seconds

async function updateTicketActivity(channelId: string): Promise<void> {
	const now = Date.now();
	const lastUpdate = ticketActivityDebounce.get(channelId);

	if (lastUpdate && (now - lastUpdate) < TICKET_ACTIVITY_DEBOUNCE_MS) {
		return; // Skip - already updated recently
	}

	try {
		// Check if this channel is a ticket
		const ticket = await database.ticket.findUnique({
			where: { channel_id: channelId },
			select: { id: true, status: true }
		});

		if (ticket && ticket.status !== 'closed') {
			await database.ticket.update({
				where: { id: ticket.id },
				data: { last_message_at: new Date() }
			});
			ticketActivityDebounce.set(channelId, now);
		}
	} catch (err) {
		// Silently ignore - not critical
	}
}

module.exports = async (msg: Message<TextChannel>) => {
	if (![0, 19].includes(msg.type)) return;
	if (msg.author.bot) return; // IGNORE BOTS AFTER THIS LINE
	let timeBeforeData = new Date().getTime();
	let guildSettings: Partial<GuildResult> = { language: "en", botnumber: global.botnumber };
	if (msg.channel.guild) guildSettings = await getGuildSettings(msg.channel.guild.id);

	msg.prefix = guildSettings && guildSettings.prefix ? String(guildSettings.prefix).replace(/\s/g, '').toLowerCase().trim() : "#";
	let localizationDataOrFn = locale(guildSettings.language || "en");

	require('../utility/invite')(msg, guildSettings);

	if (msg.channel.guild && ["617058801862049795", "617056244770930725"].includes(msg.channel.guild.id)) {
		if (msg.args[0] === "##switch") {
			await database.guild.update({
				where: { id: msg.channel.guild.id },
				data: { botnumber: parseInt(msg.args[1]) }
			})
			redis.del(`guild_${msg.channel.guild.id}`);
			await msg.reply("Done ;-)");
		}
	}

	if (guildSettings.botnumber !== global.botnumber || guildSettings.blacklist) return;


	require('../utility/help')(msg, guildSettings, localizationDataOrFn);
	require('../my_commands')(localizationDataOrFn, msg, guildSettings);

	if (!msg.channel.guild || !guildSettings) return; // IGNORE PRIVATE CHANNELS AFTER THIS LINE

	await checkGuildForUpdate(msg.channel.guild);
	updateTicketActivity(msg.channel.id);

	if (guildSettings.logs2 && guildSettings.logs2["delete_messages"] && guildSettings.logs2["delete_messages"].enabled && msg.channel.messages.limit !== 100) msg.channel.messages.limit = 100; // change limit
	//if(msg.channel.guild.members.limit !== 100) msg.channel.guild.members.limit = 100;
	// ProGamer whitelist
	if (msg.channel.guild.id === "281868818177851393" && msg.args[0] === "#pgw" && msg.member.permissions.has("administrator")) {
		logger.info("Whitelisting");
		proGamerWhitelist.push(msg.args[1]);
		await msg.reply("Done");
	}

	// auto mod
	await require('../modules/automod')(localizationDataOrFn, msg, guildSettings, bot);
	// stats
	redis.hincrby(`daily_${msg.channel.guild.id}`, `messages`, 1);
	await setDailyStatsTTL(msg.channel.guild.id);
	socket.sendDailyStats(msg.channel.guild.id).catch((err) => logger.error(err))

	// CHECK IF LEFT
	if (guildSettings.deleted) {
		logger.info("[PGSQL] Update guild not left", msg.channel.guild.id);
		await database.guild.update({
			where: { id: msg.channel.guild.id },
			data: { deleted: null }
		});
		await database.actions.updateMany({ where: { guild: msg.channel.guild.id }, data: { left: null } });
		redis.del(`guild_${msg.channel.guild.id}`);
	}
	// END CHECK IF LEFT

	await AutoResponderModule(msg, guildSettings as GuildResult);
	require('../modules/link')(msg, guildSettings, bot, localizationDataOrFn);
	await protection.restore(localizationDataOrFn, msg);
	await protection.delete(localizationDataOrFn, msg);

	require('../modules/colors')(localizationDataOrFn, msg, guildSettings);
	if (typeof guildSettings.modules?.mod == "undefined" || guildSettings.modules.mod) {
		require('../mod/prefix')(msg, guildSettings);
		require('../mod/hack/clear')(msg, guildSettings, localizationDataOrFn);
		require('../mod/kick')(msg, guildSettings, localizationDataOrFn);
		require('../mod/setnick')(msg, guildSettings, localizationDataOrFn);
		require('../mod/hack/unmute')(msg, guildSettings, localizationDataOrFn);
		require('../mod/unvmute')(msg, guildSettings, localizationDataOrFn);
		require('../mod/untimeout')(msg, guildSettings, localizationDataOrFn);
		require('../mod/warnings')(msg, guildSettings, localizationDataOrFn);
		require('../mod/setcolor')(msg, guildSettings, localizationDataOrFn);
		await warnCommand(msg, guildSettings as GuildResult, localizationDataOrFn as Function);
		require('../mod/hack/role')(msg, guildSettings, localizationDataOrFn);
		require('../mod/vkick')(msg, guildSettings, localizationDataOrFn);
		require('../mod/move')(msg, guildSettings, localizationDataOrFn);
		require('../mod/hack/ban')(msg, guildSettings, localizationDataOrFn);
		require('../mod/timeout')(msg, guildSettings, localizationDataOrFn);
		require('../mod/unban')(localizationDataOrFn, msg, guildSettings);
		require('../mod/hack/mute')(msg, guildSettings, localizationDataOrFn);
		require('../mod/vmute')(msg, guildSettings, localizationDataOrFn);
		require('../mod/reset').newMsg(msg, guildSettings, localizationDataOrFn);
		require('../mod/lock')(localizationDataOrFn, msg, guildSettings);
		require('../mod/unlock')(localizationDataOrFn, msg, guildSettings);
		require('../mod/setlang')(msg, guildSettings, localizationDataOrFn);
		require('../mod/slowmode')(msg, guildSettings, localizationDataOrFn);
	}
	if (typeof guildSettings.modules?.utility == "undefined" || guildSettings.modules.utility) {
		require('../utility/profile')(msg, guildSettings, localizationDataOrFn);
		require('../utility/roll')(msg, guildSettings, localizationDataOrFn);
		require('../utility/short')(msg, guildSettings, localizationDataOrFn);
		pointsPrefixCommand(msg, guildSettings as GuildResult, localizationDataOrFn as Function);
		require('../utility/server')(msg, guildSettings, localizationDataOrFn);
		require('../utility/hack/roles')(msg, guildSettings);
		require('../utility/credits')(localizationDataOrFn, msg, guildSettings);
		require('../utility/rep')(msg, guildSettings, localizationDataOrFn);
		dailyCommand(msg, guildSettings as GuildResult, localizationDataOrFn as Function)
		require('../utility/user')(localizationDataOrFn, msg, guildSettings);
		require('../utility/avatar')(msg, guildSettings, localizationDataOrFn);
		titleCommand(msg, localizationDataOrFn as Function);
		ping(msg, guildSettings, localizationDataOrFn, timeBeforeData);
		require('../utility/vote')(msg, guildSettings, localizationDataOrFn);
	}
	if (guildSettings.modules?.leveling || typeof guildSettings.modules?.leveling == "undefined") {
		require('../leveling/hack/top')(localizationDataOrFn, msg, guildSettings);
		require('../leveling/rank')(localizationDataOrFn, msg, guildSettings);
		require('../utility/count_xp')(msg, guildSettings);
		require('../leveling/setxp')(msg, guildSettings, localizationDataOrFn);
		require("../leveling/setlevel")(msg, guildSettings, localizationDataOrFn);
	}

	TempCommands(msg, guildSettings as GuildResult, localizationDataOrFn as Function)
	require('../vip')(localizationDataOrFn, msg, guildSettings);
};
