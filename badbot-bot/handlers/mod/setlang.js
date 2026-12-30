const { Logger } = require('@ayanaware/logger');
const locale = require('../../assets/locale_bot/index');
const {languagesCodes}  = require('../../assets/locale_bot/index');

const redis = require('../../base/redis').redis;
const bot = require("../../base/bot");
const { database } = require('../../base/prisma');

const logger = Logger.get();

module.exports = async (msg,result,__) => {
	if(msg.args[0] === `${msg.prefix}setlang`) {
		if(!msg.member.permissions.has("administrator")) return;
		const lang = languagesCodes.find(lang => lang.code === msg.args[1]) || languagesCodes.find(lang => lang.name.toLowerCase().includes(msg.args[1].toLowerCase())) || {code: false};
		if(lang.code && locale().includes(lang.code)) {
			__ = locale(lang.code);
			
			await database.guild.update({ where: { id: msg.channel.guild.id }, data: { language: lang.code }});
			
			redis.del(`guild_${msg.channel.guild.id}`);
			logger.info(__("Language has been changed successfully"));
			msg.reply(__("Language has been changed successfully"));
		} else {
			msg.reply(`:rolling_eyes: - Supported languages are **${locale().sort().map(language => languagesCodes.find(l => l.code === language)?.name || language).join(", ")}**. \nhelp us to support yours at https://crowdin.com/project/probot`);
		}

	}
};
