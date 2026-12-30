const checkAllow = require('../../assets/command_allow');
const AutoDelete = require('../../assets/auto_delete');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();
module.exports = function(msg,result,__){

	if (checkAllow(msg, result, "manageRoles","setcolor",result.moderation.roles, "mod") === true) {
		if(!msg.args[1]) return require('../utility/help')(msg,result,__,"setcolor");
		let requestedRole = [...msg.args].splice(1);
		let requestedColor = requestedRole.splice(-1,1)[0];
		requestedRole = requestedRole.join(" ");
		let foundrole = msg.channel.guild.roles.find(role=> {
			if(role.id === msg.channel.guild.id) return false;
			if(role.id === String(requestedRole)) return true;
			if(role.name.toLowerCase() == requestedRole.toLowerCase().trim()) return true;
			else return false;
		});
		if(!foundrole) foundrole = msg.channel.guild.roles.find(role => {
			if(role.id === msg.channel.guild.id) return false;
			return role.name.toLowerCase().split(" ").find((m) => m.startsWith(requestedRole.toLowerCase()));
		});
		if(!foundrole) return msg.reply(__("setcolor_cant_find_description")).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['setcolor']);
		});
		if (msg.member.position <= foundrole.position) {
			return msg.reply(":rolling_eyes:** You don't have permission on that role **  ").then(newMsg => {
				AutoDelete.register(msg,newMsg,result.commands['setcolor']);
			});
		}
		if(msg.channel.guild.me.position <= foundrole.position  || !msg.channel.guild.me.permissions.has("manageRoles"))
			return msg.reply(__("setcolor_cant_change_description")).then(newMsg => {
				AutoDelete.register(msg,newMsg,result.commands['setcolor']);
			});

		if(requestedColor.startsWith("#")) requestedColor = requestedColor.replace("#","");
		if(requestedColor) {
			if(requestedColor.length === 3) requestedColor = String(requestedColor)+String(requestedColor);
			if(requestedColor.length !== 3 && requestedColor.length !== 6) return msg.reply(__("setcolor_hex_description"));
			foundrole.edit({permissions: foundrole.permissions, color: parseInt(requestedColor, 16)}, "#setcolor by "+msg.author.username).then(role => {
				msg.reply({
					"content": "",
					"embed": {
						"author" : {name: role.name,
							icon_url: "https://www.colorcombos.com/images/colors/hex/"+requestedColor+".png"},
						"description": __("setcolor_done_description",foundrole.mention),
						"color": role.color,
						"footer": {
							"icon_url": msg.author.staticAvatarURL,
							"text": `${__("Requested by")} `+ msg.author.username
						}
					}
				}).then(newMsg => {
					AutoDelete.register(msg,newMsg,result.commands['setcolor']);
				});
			}).catch(err=> {
				logger.error(err);
				return msg.reply(__("setcolor_permission_need_description")).then(newMsg => {
					AutoDelete.register(msg,newMsg,result.commands['setcolor']);
				});
			});

		}
	}

};
