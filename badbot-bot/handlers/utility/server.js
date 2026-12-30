const moment = require("moment");
const checkAllow = require('../../assets/command_allow');
const AutoDelete = require('../../assets/auto_delete');
const disableSpams = require('../../assets/spam_protection');
const bot = require("../../base/bot");

module.exports = async (msg,result,__) => {

	if (checkAllow(msg, result, undefined, "server",undefined,"utility") === true) {
		if(disableSpams(msg.author.id+"server",35,msg,__,result)) return;

		let owner = await msg.channel.guild.getMember(msg.channel.guild.ownerID);
		let guild = await bot.getRESTGuild(msg.channel.guild.id, true);
		msg.reply({
			embed: {
				author: { // Author property
					name: msg.channel.guild.name,
					icon_url: msg.channel.guild.iconURL
				},
				color: 0x000000,
				thumbnail: {
					"url": msg.channel.guild.iconURL
				},
				fields: [
					{
						name: __("server_id"),
						value: msg.channel.guild.id,
						inline: true
					},
					{
						name: __("server_created"),
						value: "**<t:"+moment(msg.channel.guild.createdAt).unix()+":R>**",
						inline: true
					},
					{
						name: __("server_owned"),
						value: owner.mention,
						inline: true
					},
					{
						name: __("server_members",msg.channel.guild.memberCount),
						value: `${__("server_members_online",guild.approximatePresenceCount)} \n**${guild.premiumSubscriptionCount}** Boosts :sparkles:`,
						inline: true
					},
					{
						name: __("server_channels",msg.channel.guild.channels.filter(channel=> channel.type != 4).length),
						value: __("server_channels_value",msg.channel.guild.channels.filter(channel=> [0, 5].includes(channel.type)).length,msg.channel.guild.channels.filter(channel=> channel.type == 2).length),
						inline: true
					},
					{
						name: __("server_others"),
						value: __("server_others_value",msg.channel.guild.verificationLevel),
						inline: true
					},
					{
						name: __("server_roles",msg.channel.guild.roles.size),
						value: __("server_roles_value"),
						inline: true
					}
				],
			}
		}).then((newMsg) => {
			AutoDelete.register(msg,newMsg,result.commands['server']);
		}).catch((err) => console.warn(err));
	}

};
