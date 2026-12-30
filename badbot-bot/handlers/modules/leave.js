const { Logger } = require('@ayanaware/logger');
const bot = require('../../base/bot');

const logger = Logger.get();

function leaveTransformer(txt, member, guild) {
	return txt
		.replace(/\[user\]/g, `<@!${member.id}>`)
		.replace(/\[userName\]/g, member.user.username)
		.replace(/\[server\]/g, guild.name)
		.replace(/\[memberCount\]/g, guild.memberCount);
}

module.exports = async function (guild, member, result) {
	if (!result.welcome_2_settings) return;
	if (typeof result.modules.welcomer !== "undefined" && result.modules.welcomer === false) return;
	const leave = result.welcome_2_settings.leaveMessage;

	if (!leave || !leave.enabled || !guild.channels.has(leave.textSendTo)) return;
	await bot
		.createMessage(leave.textSendTo, {
			content: leaveTransformer(leave.content, member, guild),
			embeds: leave.embeds?.map((e) => ({
				...e,
				description: e.description ? leaveTransformer(e.description, member, guild) : undefined,
			})),
		})
		.catch((err) => logger.error(err));
};
