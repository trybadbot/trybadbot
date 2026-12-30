const moment = require("moment");
moment.relativeTimeThreshold('ss', 's');
const { Logger } = require('@ayanaware/logger');
const checkAllow = require('../../assets/command_allow');
const AutoDelete = require('../../assets/auto_delete');
const bot = require("../../base/bot");
const { fetchCard } = require('../../assets/card_request');

const logger = Logger.get('ProfileCommand');

// Discord drops an interaction that is not acknowledged within 3s, so the membership gate races
// that deadline: answer in time and a non-member gets an ephemeral denial, miss it and we
// acknowledge first, then deny on the deferred message.

module.exports = async (msg, result, __) => {
	if (checkAllow(msg, result, undefined, "profile", undefined, "utility") === true) {
		const startedAt = Date.now();
		const steps = [];
		const step = (name) => steps.push(`${name}=${Date.now() - startedAt}ms`);

		// SPAM DETECTOR
		const spamKey = msg.author.id + "profile";
		if (bot.SpamDetector.has(spamKey)) {
			return msg.reply(__("clear_cooldown_description", msg.author.username, bot.SpamDetector.get(spamKey).locale(result.language || "en").fromNow(true))).then(newMsg => {
				setTimeout(function () { newMsg.delete(); }, 1500);
			}).catch((err) => logger.warn(`[profile] cooldown reply failed: ${err?.message || err}`));
		} else {
			bot.SpamDetector.set(spamKey, moment(Date.now()).add(20, 'seconds'));
			setTimeout(function () { bot.SpamDetector.delete(spamKey); }, 20000);
		}
		// END SPAM DETECTOR

		// /profile is a general command: available to every user on every bot variant. Membership
		// affects what the card can be decorated with, not whether it can be run.

		// Acknowledge before anything slow (Discord user lookup, API render) touches the request:
		// Discord drops the interaction if nothing lands within 3s.
		try {
			if (!msg.interactionCommand) {
				await msg.channel.sendTyping();
			} else if ((await msg.sendThinking()) === false) {
				logger.warn(`[profile] interaction lost before defer guild=${msg.channel.guild.id}`);
				return;
			}
		} catch (e) {
			logger.warn(`[profile] ack failed guild=${msg.channel.guild.id}: ${e?.message || e}`);
		}
		step('ack');

		let profile = msg.member;
		if (!profile) profile = msg.author;

		if (msg.args[1]) {
			let target = await bot.getUser(msg.args[1]);
			step('target');
			if (target) {
				if (target.bot) {
					return msg.reply(__("profile_robot", msg.author.username)).then(newMsg => {
						AutoDelete.register(msg, newMsg, result.commands['profile']);
					}).catch((err) => logger.warn(`[profile] bot-target reply failed: ${err?.message || err}`));
				}
				profile = target;
			} else return msg.embedMessage(__("profile_cant_find", msg.author.username)).then(newMsg => {
				AutoDelete.register(msg, newMsg, result.commands['profile']);
			});
		}

		let newMsg;
		try {
			const card = await fetchCard(`/profile/${profile.id}`, {
				serverIcon: msg.channel.guild.iconURL || 'https://cdn.discordapp.com/embed/avatars/1.png',
				avatar: profile.avatarURL,
				name: profile.username,
				// Not used by the render — /profile is keyed on the user alone — but it lets an API log
				// line be filtered by guild the same way /rank's can.
				guild: msg.channel.guild.id,
			});
			step('render');
			newMsg = await msg.reply("", { file: card.buffer, name: "profile.png" });
			step('upload');
			logger.info(`[profile] ok guild=${msg.channel.guild.id} user=${profile.id} ${steps.join(' ')}`);
		} catch (e) {
			// Not "user not found" — the user resolved fine, the card service did not answer.
			logger.error(`[profile] failed guild=${msg.channel.guild.id} user=${profile.id} ${steps.join(' ')} error=${e?.message || e}`);
			newMsg = await msg.embedMessage(__("link_error_description"));
		}
		AutoDelete.register(msg, newMsg, result.commands['profile']);
	}
};
