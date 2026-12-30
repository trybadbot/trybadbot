const checkAllow = require('../../assets/command_allow');
const getTargetMember = require('../../assets/get_target_member');
const timeReason = require('../../assets/time_reasons');
const moment = require('moment');
const protection = require('../modules/protection');
const AutoDelete = require('../../assets/auto_delete');
const bot = require("../../base/bot");
const { database } = require('../../base/prisma');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

module.exports = async function(msg,result,__) {
	const vmuteUser = async (msg, edit_or_reply, time,target,reason) => { // check here
		edit_or_reply({content: __("vmute_muted_from_description",target.username), components: []}).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['vmute']);
		});
		protection.commandLimit(result,"vmute",msg);
		await database.actions.upsert({
			where: {
				action_member_guild: { action: "vmute", member: target.id, guild: msg.channel.guild.id }
			},
			update: {
				time,
				reason,
				botnumber: global.botnumber,
				by: msg.author.id,
				member: target.id,
				punishTime: time,
			},
			create: {
				time,
				reason,
				botnumber: global.botnumber,
				by: msg.author.id,
				action: "vmute",
				member: target.id,
				guild: msg.channel.guild.id
			}
		});
		return target.edit({mute: true},__("vmute_main_description",msg.author.username,msg.author.discriminator,reason,moment(time).format('YYYY-MM-DD HH:mm'))).catch(err => logger.error(err));
	};
	if (checkAllow(msg, result, "voiceMuteMembers","vmute",result.moderation.roles, "mod") === true) {
		if(protection.commandCheckLimit(__,result,"vmute",msg)) return;
		if(!msg.channel.guild.me.permissions.has("voiceMuteMembers"))
			return msg.reply(__("vmute_couldnt_mute_description")).then(newMsg => {
				AutoDelete.register(msg,newMsg,result.commands['vmute']);
			});
		if(!msg.args[1]) return require('../utility/help')(msg,result,__,"vmute");
		if(msg.args[1]) {
			let target = await getTargetMember(bot,msg);
			if(target) {
				if(target.position >= msg.member.position)
					return msg.reply(__("vmute_cant_description",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['vmute']);
					});

				return timeReason.returnTime(__,msg,vmuteUser,target,result.commands['vmute'],"vmute");
			}
		}
		return msg.embedMessage(__("cant_find_member")).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['vmute']);
		});
	}

};
