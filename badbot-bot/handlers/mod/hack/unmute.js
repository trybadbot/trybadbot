const checkAllow = require('../../../assets/command_allow');
const AutoDelete = require('../../../assets/auto_delete');
const { database } = require('../../../base/prisma');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();
module.exports = async function(msg,result,__) {

	if (checkAllow(msg, result, "manageRoles","unmute",result.moderation.roles, "mod") === true) {
		if(!msg.args[1]) return require('../../utility/help')(msg,result,__,"unmute");
		if(msg.args[1]) {
			let target = await msg.channel.guild.getMember(msg.interactionCommand ? msg.args[2] : msg.args[1]);
			let mutedRole = msg.channel.guild.roles.find(r => r.name === "Muted");
			if(!mutedRole) return msg.embedMessage(__("unmute_cant_find_description"));
			if(msg.channel.guild.me.position <= mutedRole.position  || !msg.channel.guild.me.permissions.has("manageRoles"))
				return msg.reply(__("unmute_check_permissions_description")).then(newMsg => {
					AutoDelete.register(msg,newMsg,result.commands['unmute']);
				});

			if(target && msg.args[1] === "voice") {
				/*		if(!target.voiceState || !target.voiceState.channelID) return msg.reply(__("unvmute_required_voice_description")).then(newMsg => {
					AutoDelete.register(msg,newMsg,result.commands['unvmute']);
				});*/
				if(target.voiceState && target.voiceState.mute) {
					return target.edit({mute: false}).then(() => {
						msg.reply(__("unvmute_member_voice_description",target.username)).then(newMsg => {
							AutoDelete.register(msg,newMsg,result.commands['unvmute']);
						});
					}).catch(e => logger.error(e));
				} else {
					let updated = await database.actions.update({where: {action: "vmute",member: target.id, guild: msg.channel.guild.id}, data: {time: new Date()}});
					if(updated.modifiedCount) return msg.reply(__("unvmute_member_voice_description",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['unvmute']);
					});
					return  msg.reply(__("unvmute_not_muted_description",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['unvmute']);
					});
				}

			} else if (target) {
				if(target.roles && target.roles.includes(mutedRole.id)) {
					return target.removeRole(mutedRole.id).then(() => {
						msg.reply(__("unvmute_member_voice_description",target.username)).then(newMsg => {
							AutoDelete.register(msg,newMsg,result.commands['unmute']);
						});
					}).catch(e => logger.error(e));
				} else {
					return  msg.reply(__("unvmute_not_muted_description",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['unmute']);
					});
				}

			} else if(msg.args[1] === "all") {
				if(!msg.member.permissions.has(permission)) return msg.reply(__("unmute_command_require_description")).then(newMsg => {
					AutoDelete.register(msg,newMsg,result.commands['unmute']);
				});
				let members = msg.channel.guild.members.filter((m) => {
					if(m.roles && m.roles.includes(mutedRole.id)) return true;
					else return false;
				});
				members.forEach(m => {
					m.removeRole(mutedRole.id).catch(e => logger.error(e));
				});
				return msg.reply(__("unmute_unmuting_description",members.length)).then(newMsg => {
					AutoDelete.register(msg,newMsg,result.commands['unmute']);
				});
			}
		}
		return msg.embedMessage(__("cant_find_member")).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['unmute']);
		});

	}

};
