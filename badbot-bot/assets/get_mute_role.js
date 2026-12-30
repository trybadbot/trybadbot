const { Logger } = require('@ayanaware/logger');
const logger = Logger.get();

module.exports = async (guild) => {
	let mutedRole = guild.roles.find(r => r.name === "Muted");
	if(!mutedRole) {
		mutedRole = await guild.createRole({name: "Muted", permissions: 0}, "Mute setup.");
	}
	if(mutedRole) {
		let waitNext = 0;
		guild.channels.forEach((c) => {

			if (c.type !== 0 || (c.permissionOverwrites.get(mutedRole.id) && c.permissionOverwrites.get(mutedRole.id).json && c.permissionOverwrites.get(mutedRole.id).json.sendMessages === false && c.permissionOverwrites.get(mutedRole.id).json.voiceSpeak === false)) {
			} else {
				setTimeout(function () {
					c.editPermission(mutedRole.id, 0n, 377959221312n, "role").then(role => {
					}).catch(err => {
						logger.error(`Failed to edit permission for channel`, `${guild.id}/${c.id}`);
						logger.error(err);
					});
				}, waitNext);
				waitNext = waitNext + 1000;
			}
		});
	}
	return mutedRole;
};
