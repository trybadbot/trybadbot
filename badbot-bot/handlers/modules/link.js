const moment = require('moment');
const humanizeDuration = require('humanize-duration');
const { database } = require('../../base/prisma');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

let waitAll = {};
module.exports = function(msg,result,bot,__){
	if(global.botnumber === 1) return;
	if(result.modules.link || typeof result.modules.link == "undefined") {
		if(!result.linksettings) return;
		let link = result.linksettings;
		if(link && link.link_command && msg.all_args.trim() == link.link_command.trim()) {
			if (link.link_channelsstatus === "disable" && link.link_channels.length && link.link_channels.includes(msg.channel.parentID)) return;
			if (link.link_channelsstatus === "enable" && link.link_channels.length && !link.link_channels.includes(msg.channel.parentID)) return;
			if (link.link_channelsstatus == "disable" && link.link_channels.length && link.link_channels.includes(msg.channel.id)) return;
			if (link.link_channelsstatus == "enable" && link.link_channels.length && !link.link_channels.includes(msg.channel.id)) return;
			if (link.link_rolesstatus && link.link_rolesstatus === "disable" && link.link_roles.length && link.link_roles.some(role => msg.member.roles.includes(role))) return;
			if (link.link_rolesstatus && link.link_rolesstatus === "enable" && link.link_roles.length && !link.link_roles.some(role => msg.member.roles.includes(role))) return;
			if (!msg.member.permissions.has('administrator') && !(link.link_skip && msg.member.permissions.has('createInstantInvite'))) {
				let wait = waitAll[msg.author.id+msg.channel.guild.id];
				if(wait) {
					let nowDate = new Date();
					let waitDate = new Date(wait);
					if ( nowDate.getTime() < waitDate.getTime() ) {
						return msg.reply(link.link_waittext.replace("[time]",humanizeDuration(moment().diff(waitDate, 'milliseconds'), { language: result.language || "en", round: true  })).replace("[user]",msg.author.mention)).then(newMsg => {
							setTimeout(function(){
								newMsg.delete();
								msg.delete();

							}, 3000);

						});
					}
				}

			}
			if(msg.channel.guild.channels.has(link.link_defaultchannel)) {
				let channel = msg.channel.guild.channels.get(link.link_defaultchannel);
				if(!channel.permissionsOf(bot.user.id).has("createInstantInvite")) return msg.reply(__("link_must_have_description"));
				// channel is category so we will find a channel with that category
				if (channel.type === 4) {
					const channelInCategory = msg.channel.guild.channels.find(ch => ch.parentID === channel.id);
					if (channelInCategory && channelInCategory.id) channel = channelInCategory;
				}
				channel.createInvite({maxAge: Number((link.link_maxage > 1440 ? 1440 : link.link_maxage) * 60),maxUses: Number(link.link_uses), unique: true}, `By ${msg.author.username} (${msg.author.id})`).then(async (invite) => {
					await database.invites.upsert({
						where: { id: invite.code },
						create: {
						  id: invite.code,
						  guild: msg.channel.guild.id,
						  owner: msg.author.id,
						  max_uses: invite.maxUses,
						  uses: invite.uses,
						},
						update: {
						  guild: msg.channel.guild.id,
						  owner: msg.author.id,
						  max_uses: invite.maxUses,
						  uses: invite.uses,
						},
					  });
					msg.author.getDMChannel().then(c => {
						c.createMessage(`${link.link_onlink} \n\nhttps://discord.gg/${invite.code}`).then(() => {
							msg.reply(link.link_onorder.replace("[user]",msg.author.mention)).then((newMsg) => {
								if(link.deleteMsg) {
									setTimeout(function(){
										newMsg.delete();
										msg.delete();

									}, 5000);
								}
							});
							waitAll[msg.author.id+msg.channel.guild.id] = moment().add(link.link_waittime, 'hours');
						}).catch((err) => msg.reply(link.link_onfiald.replace("[user]",msg.author.mention)));
					}).catch(err => {
						return msg.reply(link.link_onfiald.replace("[user]",msg.author.mention));
					});
				}).catch(err => {
					logger.error(err);
					msg.reply(__("link_error_description"));
				});
			} else {
				return msg.embedMessage(__("link_cant_find_description"));
			}
		}
	}
};
