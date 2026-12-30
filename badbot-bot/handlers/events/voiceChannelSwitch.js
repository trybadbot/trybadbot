const { default: getGuildSettings } = require('../../shared_functions');
const bot = require("../../base/bot");
const logs = require("../../assets/logs").default;
const redis = require("../../base/redis").redis;
const moment = require("moment");
const locale = require("../../assets/locale_bot/index");
const limiter = require("../../base/limiter");
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

let movedCache = {};
module.exports = async (member, channel, oldChannel) => {
	if (!member?.guild || !bot.guilds.has(member.guild.id)) return;
	let result = await getGuildSettings(channel.guild.id);
	let __ = locale(result.language || "en");
	if (result.botnumber !== global.botnumber || result.blacklist) return;
	require("../modules/voice_online.js")(channel, result, bot.user.id);
	// temp
	require("../modules/temp").join(member, channel, result);
	require("../modules/temp").leave(member, oldChannel, result);

	// logs
	let isMoved = false;
	if (
		global.botnumber > 2 &&
    result.logs2 &&
    result.logs2["voice_move"] &&
    result.logs2["voice_move"].enabled &&
    member.guild.me.permissions.has("viewAuditLogs") &&
    member.guild.me.permissions.has("manageGuild")
	) {
		const guildChannels = channel.guild.channels;
		let AuditLog = await limiter.auditLog
			.key(channel.guild.id)
			.schedule({expiration: 120 * 1000},() => channel.guild.getAuditLogs(10, undefined, 26));

		if (AuditLog && AuditLog.entries && AuditLog.entries[0]) {
			for (let entry of AuditLog.entries) {
				if(!entry.channel) continue;
				let createdAt = moment(Math.floor(entry.id / 4194304) + 1420070400000);
				//  logger.info(createdAt.format('LLLL'));
				let upTime = parseInt(Math.floor(process.uptime() * 1000) / 1000 / 60);
				//  logger.info(createdAt.isAfter(moment().subtract(upTime < 10 ? upTime : 10, 'minutes')), createdAt.format('LLLL'), moment().subtract(upTime < 10 ? upTime : 10, 'minutes').format("LLLL"));
				if (createdAt.isAfter(moment().subtract(upTime < 10 ? upTime : 10, "minutes"))) {
					if (guildChannels.get(entry.channel.id).voiceMembers.has(member.id)) {
						if (movedCache[entry.id]) {
							//   logger.info("COUNT", movedCache[entry.id].length, entry.count);
							if (movedCache[entry.id].length >= entry.count) {
								isMoved = false;
							} else {
								movedCache[entry.id].push(member.id);
								isMoved = true;
							}
						} else {
							movedCache[entry.id] = [member.id];
							isMoved = true;
						}

						if (isMoved) {
							logs(
								"voice_move",
								{
									thumbnail: { url: "https://raw.githubusercontent.com/twitter/twemoji/master/assets/72x72/2195.png" },
									description: __("logs_voice_moved", member.mention, oldChannel.name, channel.name),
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
	}
	if (!isMoved)
		logs(
			"voice_switched",
			{
				description: __("logs_voice_switched", member.mention, oldChannel.name, channel.name),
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
