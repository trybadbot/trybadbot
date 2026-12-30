// [Deprecated] This function replaced with  client.getUser  and   guild.getMember -----------

const { Logger } = require('@ayanaware/logger');
const logger = Logger.get();

module.exports = async (bot, msg, onlyMember, an = 1) => {
	const msgArg = msg.args[an];
	if (!msgArg) return false;

	const arg = msgArg.replace(/\D/g, "");
	if (!arg || ![17, 18, 19].includes(arg.length)) return;

	if (msg.channel.guild) {
		if (msg.channel.guild.members.has(arg)) return msg.channel.guild.members.get(arg);

		logger.info(
			`[GET_TARGET_MEMBER] GET UNKNOWN MEMBER ${arg}      == GUILD ${msg.channel.guild.id} (${msg.channel.guild.name})`
		);
		const member = await bot.getRESTGuildMember(msg.channel.guild.id, arg).catch(() => undefined);
		if (member) return msg.channel.guild.members.add(member);
	}

	if (onlyMember) return;

	if (bot.users.has(arg)) return bot.users.get(arg);

	logger.info(
		`[GET_TARGET_MEMBER] GET UNKNOWN USER ${arg}      == GUILD ${msg.channel.guild.id} (${msg.channel.guild.name})`
	);
	const user = await bot.getRESTUser(arg).catch((err) => logger.error(err.toString()));
	return user ? bot.users.add(user) : undefined;
};
