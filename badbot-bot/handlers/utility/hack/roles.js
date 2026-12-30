const checkAllow = require("../../../assets/command_allow");
const AutoDelete = require("../../../assets/auto_delete");
const functions = require("../../../assets/functions");
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

module.exports = async (msg, result) => {
	if (checkAllow(msg, result, undefined, "roles", [], result.modules.utility) !== true) return;

	if (msg.channel.guild.memberCount > msg.channel.guild.members.size) {
		await msg.channel.guild.fetchAllMembers();
		logger.info("[FETCH ALL MEMBERS] #roles command", msg.channel.guild.id);
	}

	const roleInfo = [...msg.channel.guild.roles.values()]
		.sort((a, b) => b.position - a.position)
		.map(
			(role) =>
				`${role.name.padEnd(20)} ${
					role.id === msg.channel.guild.id 
						? msg.channel.guild.members.size 
						: msg.channel.guild.members.filter((member) => member.roles.includes(role.id)).length
				} members`
		);



	const outputString = functions.splitter(roleInfo.join("\n"), 1950);
	for (const text of outputString) {
		msg.reply(["```", text, "```"].join("\n"))
			.then((m) => AutoDelete.register(msg, m, result.commands["roles"])).catch((err) => console.warn(err));
	}
};
