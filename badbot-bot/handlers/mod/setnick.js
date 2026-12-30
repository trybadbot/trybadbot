const checkAllow = require('../../assets/command_allow');
const getTargetMember = require('../../assets/get_target_member');
const AutoDelete = require('../../assets/auto_delete');
const bot = require("../../base/bot");
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

module.exports = async function(msg,result,__) {

	if (checkAllow(msg, result, "manageNicknames","setnick",result.moderation.roles, "mod") === true) {
		if(!msg.args[1]) return require('../utility/help')(msg,result,__,"setnick");
		if(msg.args[1]) {
			let target = await getTargetMember(bot,msg,true);
			if(target) {
				let newNick = msg.content.replace(msg.content.split(" ")[0], "").replace(msg.content.split(" ")[1], "").trim();
				return target.edit({nick: newNick},`By: ${msg.author.username}`).then(() => {
					msg.reply(newNick ? __("setnick_changed_description",target.username,newNick) : __("setnick_reset_description",target.username)).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['setnick']);
					});
				}).catch(err => {
					msg.reply(__("setnick_couldnt_update_description")).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['setnick']);
					});
					logger.error(err);
				});
			}
		}
		return msg.embedMessage(__("cant_find_member")).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['setnick']);
		});

	}

};
