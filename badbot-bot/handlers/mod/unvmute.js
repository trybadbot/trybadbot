const checkAllow = require('../../assets/command_allow');
const getTargetMember = require('../../assets/get_target_member');
const AutoDelete = require('../../assets/auto_delete');
const bot = require("../../base/bot");
const { database } = require('../../base/prisma');
const { Logger } = require('@ayanaware/logger');
const { redis } = require("../../base/redis_cache");
const logger = Logger.get();

module.exports = async function(msg,result,__) {

	if (checkAllow(msg, result, "voiceMuteMembers","unvmute",result.moderation.roles, "mod") === true) {
		if(!msg.args[1]) return require('../utility/help')(msg,result,__,"unvmute");
		if(msg.args[1]) {
			let target = await getTargetMember(bot,msg,true);
			if(target) {
				const cacheKey = `action:vmute:${msg.channel.guild.id}:${target.id}`;
				if(target.voiceState && target.voiceState.mute) {
					return target.edit({mute: false}).then(() => {
						redis.del(cacheKey);
						msg.reply(__("unvmute_member_voice_description",target.username)).then(newMsg => {
							AutoDelete.register(msg,newMsg,result.commands['unvmute']);
						});
					}).catch(e => logger.error(e.toString()));
				} else {
					let updated = await database.actions.update({
						where: {
							action_member_guild: { action: "vmute", member: target.id, guild: msg.channel.guild.id }
						},
						data: { time: new Date() }
					});
					if(updated) return msg.reply(__("unvmute_member_voice_description",target.username)).then(newMsg => {
						redis.del(cacheKey);
						AutoDelete.register(msg,newMsg,result.commands['unvmute']);
					});
					return  msg.reply(__("unvmute_not_muted_description",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['unvmute']);
					});
				}

			}
		}
		return msg.reply(__("cant_find_member")).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['unvmute']);
		});

	}

};
