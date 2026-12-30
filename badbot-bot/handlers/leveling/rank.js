const { Logger } = require('@ayanaware/logger');
const checkAllow = require('../../assets/command_allow');
const AutoDelete = require('../../assets/auto_delete');
const bot = require('../../base/bot');
const { fetchCard } = require('../../assets/card_request');

const logger = Logger.get('RankCommand');

// Discord drops an interaction that is not acknowledged within 3s. The premium gate races this
// deadline: answer in time and a non-premium server gets an ephemeral denial, miss it and we
// acknowledge first, then deny on the deferred message.

module.exports = async (__, msg, result) => {
	if (checkAllow(msg, result, undefined, "rank", undefined, "leveling") !== true) return;

	const startedAt = Date.now();
	const steps = [];
	const step = (name) => steps.push(`${name}=${Date.now() - startedAt}ms`);
	const guildId = msg.channel.guild.id;

	// Leveling is Prime (2) / Premium custom bot (>2) only. slash_commands.ts stops the free bot
	// /rank is a general command: available on every bot variant and to every user. Only /setxp,
	// /setlevel and /top are restricted to Prime and Premium.

	// Acknowledge before anything slow (Discord user lookup, API render) touches the request.
	try {
		if (!msg.interactionCommand) {
			await msg.channel.sendTyping();
		} else if ((await msg.sendThinking()) === false) {
			logger.warn(`[rank] interaction lost before defer guild=${guildId} ${steps.join(' ')}`);
			return;
		}
	} catch (e) {
		logger.warn(`[rank] ack failed guild=${guildId}: ${e?.message || e}`);
	}
	step('ack');

	let rankUser = msg.member;
	if (!rankUser) rankUser = msg.author;
	if (msg.args[1]) {
		let target = await bot.getUser(msg.args[1]);
		if (target) {
			if (target.bot) {
				return msg.embedMessage(__("profile_robot", msg.author.username)).then(newMsg => {
					AutoDelete.register(msg, newMsg, result.commands['rank']);
				});
			}
			rankUser = target;
		}
		step('target');
	}

	let newMsg;
	try {
		const card = await fetchCard(`/rank/${guildId}/${rankUser.id}`, {
			serverIcon: msg.channel.guild.iconURL || 'https://cdn.discordapp.com/embed/avatars/1.png',
			avatar: rankUser.avatarURL,
			name: rankUser.username,
		});
		step('render');
		newMsg = await msg.reply("", { file: card.buffer, name: "rank.png" });
		step('upload');
		logger.info(`[rank] ok guild=${guildId} user=${rankUser.id} ${steps.join(' ')}`);
	} catch (e) {
		// Not "user not found" — the user resolved fine, the card service did not answer.
		logger.error(`[rank] failed guild=${guildId} user=${rankUser.id} ${steps.join(' ')} error=${e?.message || e}`);
		newMsg = await msg.embedMessage(__("link_error_description"));
	}
	return AutoDelete.register(msg, newMsg, result.commands['rank']);


};
