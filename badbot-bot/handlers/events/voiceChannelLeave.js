const { default: getGuildSettings } = require('../../shared_functions');
const bot = require("../../base/bot");
const logs = require("../../assets/logs").default;
const redis = require("../../base/redis").redis;
const locale = require("../../assets/locale_bot/index");
const limiter = require("../../base/limiter");
const moment = require("moment");
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

let disconnectCache = {};

module.exports = async (member, channel) => {
	if (!member?.guild || !bot.guilds.has(member.guild.id)) return;
	if(!member.guild.me || !member.guild.me.permissions) return;
	let result = await getGuildSettings(channel.guild.id);
	let __ = locale(result.language || "en");
	if (result.botnumber !== global.botnumber || result.blacklist) return;
	require("../modules/voice_online.js")(channel, result, bot.user.id);
	// temp
	require("../modules/temp").leave(member, channel, result);
	// logs
	let isDisconnected = false;
	if (
		global.botnumber > 2 &&
    result.logs2 &&
    result.logs2["voice_disconnect"] &&
    result.logs2["voice_disconnect"].enabled &&
    member.guild.me.permissions.has("viewAuditLogs") &&
    member.guild.me.permissions.has("manageGuild")
	) {
		let AuditLog = await limiter.auditLog
			.key(channel.guild.id)
			.schedule({expiration: 120 * 1000},() => channel.guild.getAuditLogs(10, undefined, 27));

		if (AuditLog && AuditLog.entries && AuditLog.entries[0]) {
			for (let entry of AuditLog.entries) {
				let createdAt = moment(Math.floor(entry.id / 4194304) + 1420070400000);
				//  logger.info(createdAt.format('LLLL'));
				let upTime = parseInt(Math.floor(process.uptime() * 1000) / 1000 / 60);
				//  logger.info(createdAt.isAfter(moment().subtract(upTime < 10 ? upTime : 10, 'minutes')), createdAt.format('LLLL'), moment().subtract(upTime < 10 ? upTime : 10, 'minutes').format("LLLL"));
				if (createdAt.isAfter(moment().subtract(upTime < 10 ? upTime : 10, "minutes"))) {
					if (disconnectCache[entry.id]) {
						//   logger.info("COUNT", disconnectCache[entry.id].length, entry.count);
						if (disconnectCache[entry.id].length >= entry.count) {
							isDisconnected = false;
						} else {
							disconnectCache[entry.id].push(member.id);
							isDisconnected = true;
						}
					} else {
						disconnectCache[entry.id] = [member.id];
						isDisconnected = true;
					}

					if (isDisconnected) {
						logs(
							"voice_disconnect",
							{
								thumbnail: {
									url:
                    				member.avatarURL || member.defaultAvatarURL,
								},
								description: __("logs_voice_disconnected", member.mention),
								author: {
									name: `${member.username}`,
									icon_url: member.avatarURL || member.defaultAvatarURL,
								},
								fields: [
									{
										name: __("logs_responsible_moderator"),
										value: entry.user.mention,
										inline: true,
									},
								],
							},
							result,
							channel.guild
						);
						break;
					}
				}
			}
		}
	}
	if (!isDisconnected)
		logs(
			"voice_left",
			{
				description: __("logs_voice_left", member.mention, channel.name),
				author: {
					name: `${member.username}`,
					icon_url: member.avatarURL || member.defaultAvatarURL,
				},
			},
			result,
			channel.guild
		);
	// end logs




};
