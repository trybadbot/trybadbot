const knownAliases = require('./known_aliases').default;
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();
module.exports = function (interaction,result = {},permission = false,command,allowed_roles = [], module) {
	const settings = {enabled: true,enabledRoles: [],disabledRoles: [],disabledChannels: [],enabledChannels: [],...result.commands[command]};

	if(!command) return false;
	if(interaction.id === command) {

		let logIt = (ena = "") => {
			logger.info(`[#${command}${`#${command}` == interaction.args[0] ? `` : ` - ${interaction.args[0]}`}] ${ena} ..  Guild: ${interaction.channel.guild.name}  (${interaction.channel.guild.id}) Shard: ${interaction.channel.guild.shard.id} Channel: ${interaction.channel.name} (${interaction.channel.id}) User: ${interaction.author.username}#${interaction.author.discriminator} (${interaction.author.id})`);
			// logger.info('info', {
			// 	shard: interaction.channel.guild.shard.id,
			// 	type: "command",
			// 	status: ena,
			// 	guild: interaction.channel.guild.id,
			// 	user: interaction.author.id,
			// 	command: command,
			// 	full_message: interaction.content,
			// 	slash: Boolean(interaction.interactionCommand)
			// });
		};
		if(typeof module !== "undefined" && result.modules[module] === false) {
			logIt(`MODULE DISABLED`);
			if(interaction.interactionCommand) interaction.createMessage({
				content: `:x: The module of the command is not enabled`,
				flags: 64
			}).catch((err) => console.warn(err));
			return false;
		}
		if(!settings.enabled) {
			logIt(`DISABLED`);
			if(interaction.interactionCommand) interaction.createMessage({
				content: `:x: This command is not enabled`,
				flags: 64
			}).catch((err) => console.warn(err));
			return false;
		}
		if(settings.disabledChannels.length > 0 && settings.disabledChannels.includes(interaction.channel.id)) {
			logIt(`CHANNEL DISABLED`);
			if(interaction.interactionCommand) interaction.createMessage({
				content: `:x: This command disabled on #${interaction.channel.name}`,
				flags: 64
			}).catch((err) => console.warn(err));
			return false;
		}
		if(settings.enabledChannels.length > 0 && !settings.enabledChannels.includes(interaction.channel.id)) {
			logIt(`CHANNEL NOT ENABLED`);
			if(interaction.interactionCommand) interaction.createMessage({
				content: `:x: This command is not enabled on #${interaction.channel.name}`,
				flags: 64
			}).catch((err) => console.warn(err));
			return false;
		}
		if(interaction.author.id === interaction.channel.guild.ownerID) {
			logIt(`OWNER SKIPING`);
			return true;
		}
		if(interaction.member.permissions && interaction.member.permissions.has("administrator")) {
			logIt(`Administrator SKIPING`);
			return true;
		}
		if(settings.disabledRoles.length > 0 && settings.disabledRoles.some(r=> interaction.member.roles.includes(r))) {
			logIt(`ROLE DISABLED`);
			if(interaction.interactionCommand) interaction.createMessage({
				content: `:x: You are not allowed to use this command`,
				flags: 64
			}).catch((err) => console.warn(err));
			return false;
		}
		if(permission?.channel && interaction.channel.permissionsOf(interaction.member.id) && interaction.channel.permissionsOf(interaction.member.id).has(permission.permission)) {
			logIt(`CHANNEL ${permission} SKIPPING`);
			return true;
		}
		if(permission && interaction.member.permissions && interaction.member.permissions.has(permission)) {
			logIt(`${permission} SKIPPING`);
			return true;
		}
		if (settings.enabledRoles.length > 0 && settings.enabledRoles.some(r=> interaction.member.roles.includes(r))) {
			logIt(`ENABLED ROLE SKIPPING`);
			return true;
		}
		if(command !== "bc" && settings.enabledRoles.length === 0 && allowed_roles.length > 0 && allowed_roles.some(r => r && interaction.member.roles.includes(r))) {
			logIt(`ALLOWED ROLE SKIPPING`);
			return true;
		}
		if(!permission && allowed_roles.length === 0 && settings.enabledRoles.length === 0) {
			logIt(`EVERYONE COMMAND`);
			return true;
		}


		if(interaction.interactionCommand) { // send message for slash command

			if(permission) { // permission
				interaction.createMessage({
					content: `:x: This command requires \`${permission}\` permission.`,
					flags: 64
				}).catch((err) => console.warn(err));
			} else { // not enabled roles
				interaction.createMessage({
					content: `:x: You are not allowed to use this command.`,
					flags: 64
				}).catch((err) => console.warn(err));
			}

		}
	}

	return false;
};
