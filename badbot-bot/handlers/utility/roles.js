const checkAllow = require("../../assets/command_allow");
const AutoDelete = require("../../assets/auto_delete");
const functions = require("../../assets/functions");
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

module.exports = async (interaction, result) => {
	if (checkAllow(interaction, result, undefined, "roles", [], result.modules.utility) !== true) return;

	if (interaction.channel.guild.memberCount > interaction.channel.guild.members.size) {
		await interaction.channel.guild.fetchAllMembers();
		logger.info("[FETCH ALL MEMBERS] #roles command", interaction.channel.guild.id);
	}

	await interaction.acknowledge();

	const roleInfo = [...interaction.channel.guild.roles.values()]
		.sort((a, b) => b.position - a.position)
		.map(
			(role) =>
				`${role.name.padEnd(20)} ${
					role.id === interaction.channel.guild.id 
						? interaction.channel.guild.members.size 
						: interaction.channel.guild.members.filter((member) => member.roles.includes(role.id)).length
				} members`
		);



	const outputString = functions.splitter(roleInfo.join("\n"), 1950);
	for (const text of outputString) {
		interaction.createFollowup(["```", text, "```"].join("\n")).then((newInteraction) => {
			AutoDelete.register(interaction, newInteraction, result.commands["roles"]);
		});
	}
};
