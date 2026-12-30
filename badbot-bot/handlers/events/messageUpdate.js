const { default: getGuildSettings } = require('../../shared_functions');
const bot = require('../../base/bot');
const logs = require('../../assets/logs').default;
const redis = require('../../base/redis').redis;
const locale = require('../../assets/locale_bot/index');

module.exports = async (message,oldMessage) => {
	if(![0,19].includes(message.type)) return;

	if(!oldMessage) return;
	if(message.author.bot) return;
	if(!message.channel.guild) return;
	if(!bot.guilds.has(message.channel.guild.id)) return;
	let result = await getGuildSettings(message.channel.guild.id);
	let __ = locale(result.language || "en");
	if(result.botnumber !== global.botnumber || result.blacklist) return;
	await require('../modules/automod')(__, message, result, bot);

	let jumplink = `[${__("jump_to_message")}](https://discord.com/channels/${message.channel.guild.id}/${message.channel.id}/${message.id})`;

	if(message && oldMessage && message.channel.guild && message.content && oldMessage.content && message.content !== oldMessage.content) {
		await logs("edit_messages",{description:
                `${__("logs_message_updated",message.author.mention,message.channel.mention)}  ${jumplink}`,
		"author": {
			"name": `${message.author.username}`,
			"icon_url": message.author.avatarURL || message.author.defaultAvatarURL
		},"fields":[
			{
				"name": __("logs_message_updated_content_old"),
				"value": "```"+oldMessage.content+"```"
			},
			{
				"name": __("logs_message_updated_content_new"),
				"value": "```"+message.content+"```"
			},
		]},result,message.channel.guild);
	}
};
