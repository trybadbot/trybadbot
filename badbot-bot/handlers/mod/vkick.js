const checkAllow = require('../../assets/command_allow');
const getTargetMember = require('../../assets/get_target_member');
const AutoDelete = require('../../assets/auto_delete');
const bot = require("../../base/bot");
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

module.exports = async function(msg,result,__) {

	if (checkAllow(msg, result, "manageChannels","vkick",result.moderation.roles, "mod") === true) {
		if(!msg.channel.guild.me.permissions.has("manageChannels"))
			return msg.reply(__("vkick_cant_permission_description")).then(newMsg => {
				AutoDelete.register(msg,newMsg,result.commands['vkick']);
			});
		if(!msg.args[1]) return require('../utility/help')(msg,result,__,"vkick");
		if(msg.args[1]) {
			let target = await getTargetMember(bot,msg,true);
			if(target) {

				if(target.position >= msg.member.position)
					return msg.reply(__("vkick_you_cant_description",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['vkick']);
					});
				if(!target.voiceState || !target.voiceState.channelID || !msg.channel.guild.channels.get(target.voiceState.channelID).permissionsOf(msg.member.id).has("readMessages"))
					return msg.reply(__("vkick_not_voice_description")).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['vkick']);
					});

				let reason = [...msg.args].splice(2).join(" ");
				return target.edit({channelID: null},reason).then(()=> {
					msg.reply(__("vkick_voice_kicked_description",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['vkick']);
					});
				}).catch(err => logger.error(err));

			}
		}
		return msg.embedMessage(__("cant_find_member")).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['vkick']);
		});

	}

};
