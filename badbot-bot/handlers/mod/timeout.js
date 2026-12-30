const checkAllow = require('../../assets/command_allow');
const getTargetMember = require('../../assets/get_target_member');
const timeReason = require('../../assets/time_reasons');
const moment = require('moment');
const protection = require('../modules/protection');
const AutoDelete = require('../../assets/auto_delete');
const bot = require("../../base/bot");
const { database } = require('../../base/prisma');

module.exports = async function(msg,result,__) {
	const timeoutMember = async (msg, edit_or_reply, time,target,reason, punishTime) => {
		if(moment(time).isAfter(moment().add("28", "days"))) return edit_or_reply({ content: __("timeout_max_time"), components: [] })
		return target.edit({communicationDisabledUntil: moment(time).toISOString()},`By: ${msg.author.username}, REASON: ${reason} ENDS ON: ${moment(time).format('YYYY-MM-DD HH:mm')}` ).then(async() => {
			edit_or_reply({content: __("timeout_done",target.username), components: []}).then(newMsg => {
				AutoDelete.register(msg,newMsg,result.commands['timeout']);
			});
			protection.commandLimit(result,"timeout",msg);
			await database.actions.upsert({
				where: {
					action_member_guild: { action: "timeout", member: target.id, guild: msg.channel.guild.id }
				},
				update: {
					time,
					reason,
					botnumber: global.botnumber,
					by: msg.author.id,
					punishTime
				},
				create: {
					time,
					reason,
					botnumber: global.botnumber,
					by: msg.author.id,
					punishTime,
					action: "timeout", member: target.id, guild: msg.channel.guild.id
				}
			})
		}).catch(err => {
			edit_or_reply({content: ":x: Coudn't timeout this user, internal error", components: []}).then(newMsg => {
				AutoDelete.register(msg,newMsg,result.commands['timeout']);
			});
		});
	};
	if (checkAllow(msg, result, "moderateMembers","timeout",result.moderation.roles, "mod", "mod") === true) {
		if(protection.commandCheckLimit(__,result,"timeout",msg)) return;
		if(!msg.args[1]) return require('../utility/help')(msg,result,__,"timeout");
		if(msg.args[1]) {
			let target = await getTargetMember(bot, msg, true);
			if(target) {
				if(target.position >= msg.member.position || target.id === msg.channel.guild.me.id || target.permissions.has("administrator"))
					return msg.reply(__("timeout_cant",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['timeout']);
					});
				if(msg.channel.guild.me.position <= target.position  || !msg.channel.guild.me.permissions.has("moderateMembers"))
					return msg.reply(__("timeout_missing_permission")).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['timeout']);
					});

				return timeReason.returnTime(__,msg,timeoutMember,target,result.commands['timeout'],"timeout");
			}
		}
		return msg.reply(__("cant_find_member")).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['timeout']);
		});
	}

};
