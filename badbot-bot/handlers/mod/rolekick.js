const { Logger } = require('@ayanaware/logger');
const checkAllow = require('../../assets/command_allow');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const { redis } = require('../../base/redis');

const logger = Logger.get();

module.exports = async (msg, result, __) => {
	if (!checkAllow(msg, result, "administrator", "rolekick")) return;
	const rolekick = result.commands["rolekick"];
	if (!rolekick || !rolekick.enabled) {
		return msg.reply({
			content: __("rolekick_command_enable", `#vip enable rolekick`),
			flags: 64
		});
	}

	const role = msg.channel.guild.roles.find(r => r.id === msg.args[1]);
	const excludeRole = msg.channel.guild.roles.find(r => r.id === msg.args[2]);
    
	if (role) {
		const newMsg = await msg.reply(__(
			"rolekick_started",
			role.name,
			excludeRole ? excludeRole.name : __("rolekick_no_role")
		));

		if (msg.channel.guild.memberCount > msg.channel.guild.members.size) {
			await msg.channel.guild.fetchAllMembers();
			logger.info("[FETCH ALL MEMBERS] /rolekick command", msg.channel.guild.id);
		}

		const membersWithRole = msg.channel.guild.members.filter((member) => member.roles.includes(role.id));
		for (const member of membersWithRole) {
			if (excludeRole && member.roles.includes(excludeRole.id)) continue;
			if (member.position >= msg.member.position) continue;
			if (msg.channel.guild.me.position <= member.position || !msg.channel.guild.me.permissions.has('kickMembers')) continue;

			await member.kick('/rolekick command');
			await wait(2000); // 2 seconds between each kicked user
		}

		newMsg.edit(__(
			"rolekick_success",
			excludeRole ? membersWithRole.filter(member => !member.roles.includes(excludeRole.id)).length : membersWithRole.length,
			role.name
		));
	}
};