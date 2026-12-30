const updateServer = require('../../assets/update_server').default;
const { Logger } = require('@ayanaware/logger');
const { database } = require('../../base/prisma');
const {redis} = require('../../base/redis');

const logger = Logger.get();
module.exports = async (guild, oldGuild) => {
	updateServer(guild);
	if(oldGuild.name !== guild.name) {
		logger.info(`GUILD NAME UPDATED from ${oldGuild.name} TO ${guild.name}`);
		redis.del(`guild_${guild.id}`);
		await database.guild.update({
			where: { id: guild.id },
			data: { name: guild.name }
		});
	}
};