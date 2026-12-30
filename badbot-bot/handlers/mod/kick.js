const checkAllow = require('../../assets/command_allow');
const getTargetMember = require('../../assets/get_target_member');
const protection = require('../modules/protection');
const AutoDelete = require('../../assets/auto_delete');
const bot = require("../../base/bot");

module.exports = async function(msg,result,__) {

	if (checkAllow(msg, result, "kickMembers","kick",result.moderation.roles, "mod") === true) {
		if(protection.commandCheckLimit(__,result,"kick",msg)) return;
		if(!msg.args[1]) return require('../utility/help')(msg,result,__,"kick");
		if(msg.args[1]) {
			let target = await getTargetMember(bot,msg,true);
			if(target) {

				if(target.position >= msg.member.position)
					return msg.reply(__("kick_cant_description",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['kick']);
					});
				if(msg.channel.guild.me.position <= target.position  || !msg.channel.guild.me.permissions.has("kickMembers"))
					return msg.reply(__("kick_couldnt_description")).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['kick']);
					});

				let reason = [...msg.args].splice(2).join(" ");
				return target.kick(`By: ${msg.author.username}, REASON: ${reason}`).then(() => {
					msg.reply(__("kick_server_description",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['kick']);
					});
					protection.commandLimit(result,"kick",msg);
				});
			}
		}
		return msg.reply(__("cant_find_member")).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['kick']);
		});

	}

};
