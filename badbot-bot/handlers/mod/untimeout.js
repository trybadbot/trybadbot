const checkAllow = require('../../assets/command_allow');
const getTargetMember = require('../../assets/get_target_member');
const AutoDelete = require('../../assets/auto_delete');
const bot = require("../../base/bot");
const { database } = require('../../base/prisma');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

module.exports = async function(msg,result,__) {

	if (checkAllow(msg, result, "moderateMembers","untimeout",result.moderation.roles, "mod") === true) {
		if(!msg.args[1]) return require('../utility/help')(msg,result,__,"untimeout");
		if(msg.args[1]) {
			let target = await getTargetMember(bot,msg,true);
			if(target) {

				if(target.position >= msg.member.position || target.id === msg.channel.guild.me.id)
					return msg.reply(__("untimeout_cant",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['timeout']);
					});
				if(msg.channel.guild.me.position <= target.position  || !msg.channel.guild.me.permissions.has("banMembers"))
					return msg.reply(__("untimeout_missing_permission")).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['timeout']);
					});

				if(target.communicationDisabledUntil) {
					return target.edit({communicationDisabledUntil: null}, `By: ${msg.author.username}`).then(() => {
						msg.reply(__("untimeout_done",target.username)).then(newMsg => {
							AutoDelete.register(msg,newMsg,result.commands['untimeout']);
						});
					}).catch(e => logger.error(e.toString()));
				} else {
					try {
						let updated = await database.actions.delete({
							where: {
								action_member_guild: { action: "timeout", member: target.id, guild: msg.channel.guild.id }
							}
						});
						if(updated) return msg.reply(__("untimeout_done",target.username)).then(newMsg => {
							AutoDelete.register(msg,newMsg,result.commands['untimeout']);
						});
					} catch (err) {
						logger.info("[SQL] remove timeout no need");
					}

					return  msg.reply(__("untimeout_not_timedout",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['untimeout']);
					});
				}

			}
		}
		return msg.reply(__("cant_find_member")).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['untimeout']);
		});

	}

};
