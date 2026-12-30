const checkAllow = require('../../assets/command_allow');
const fetch = require('node-fetch');
const AutoDelete = require('../../assets/auto_delete');
const cache = require('../../base/cache');
const BlackHoleStream = require('black-hole-stream');
const {canGive} = require('../../assets/functions');
const { Logger } = require('@ayanaware/logger');
const { default: config } = require('../../base/config');

const logger = Logger.get();

module.exports = async (__,msg,result) => {
	if(checkAllow(msg, result,undefined,"color", undefined, "colors") === true) {

		// check if not empty
		if(!msg.args[1]) { // Check if a filename was specified
			msg.reply(__("choose_color")).then(newMsg => {
				AutoDelete.register(msg,newMsg,result.commands['color']);
			});
			return;
		}

		const neededcolor = msg.args[1];
		if(neededcolor.match(/^[0-9]+$/)) {
			if(neededcolor == "0") {
				let removeRoles = msg.channel.guild.roles.filter((r) => msg.member.roles.includes(r.id) && r.name.match(/^[0-9]+$/));
				removeRoles.forEach(r => {
					msg.member.removeRole(r.id).catch(e => logger.info(e.toString()));
				});
				return msg.reply({
					embed: {
						title: __("Color has been removed successfully!"),
						"footer": {
							"icon_url": msg.author.avatarURL,
							"text": `${__("Requested by")} ` + msg.author.username
						},
					}
				}).then(newMsg => {
					AutoDelete.register(msg,newMsg,result.commands['color']);
				});
			}
			let neededRole = msg.channel.guild.roles.find(r => r.name.match(/^[0-9]+$/) && r.name === neededcolor);
			if (neededRole) {
				if (msg.member.roles.includes(neededRole.id)) {
					return msg.reply({
						embed: {
							title: __("colors_already"),
							"color": 0x00000,
							"footer": {
								"icon_url": msg.author.avatarURL,
								"text": `${__("Requested by")} ` + msg.author.username
							},
						}
					}).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['color']);
					});
				}
				if (neededRole.position >= msg.channel.guild.me.position) {
					return msg.reply(__("color_relocate")).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['color']);
					});
				}
				if (!canGive(neededRole)) {
					return msg.reply(__("colors_permission")).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['color']);
					});
				}
				let removeRoles = msg.channel.guild.roles.filter((r) => msg.member.roles.includes(r.id) && r.name.match(/^[0-9]+$/));
				removeRoles.forEach(r => {
					cache.roleChanges.set(`${msg.member.id}-${neededRole.id}`, { user: msg.author, reason: "" });
					msg.member.removeRole(r.id).catch(e => logger.info(e.toString()));
				});
				cache.roleChanges.set(`${msg.member.id}-${neededRole.id}`, { user: msg.author, reason: "color" });
				msg.member.addRole(neededRole.id, "color").then(() => {
					//msg.channel.guild.roles.find(r=> r.name === neededcolor).color
					msg.reply({
						embed: {
							title: __("colors_done"),
							"color": neededRole.color,
							"footer": {
								"icon_url": msg.author.avatarURL,
								"text": `${__("Requested by")} ` + msg.author.username
							},
						}
					}).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['color']);
					});
				}).catch((reason) => {
					msg.reply(__("I don't have permission to give you this color")).then(newMsg => {
						AutoDelete.register(msg,newMsg,result.commands['color']);
					});
				});
			} else {
				return msg.reply({
					embed: {
						title: __("Wrong color number"),
						"color": 0x00000,
						"footer": {
							"icon_url": msg.author.avatarURL,
							"text": `${__("Requested by")} ` + msg.author.username
						},
					}
				}).then(newMsg => {
					AutoDelete.register(msg,newMsg,result.commands['color']);
				});
			}

		} else {
			return msg.reply({embed: {
				title: __("You should enter numbers :1234:"),
				"color": 0x00000,
				"footer": {
					"icon_url": msg.author.avatarURL,
					"text": `${__("Requested by")} `+ msg.author.username
				},
			}}).then(newMsg => {
				AutoDelete.register(msg,newMsg,result.commands['color']);
			});
		}









	}

	if(checkAllow(msg, result,undefined,"colors", undefined, "colors") === true) {
		try {

			if(!msg.interactionCommand) {
				await msg.channel.sendTyping();
			} else {
				await msg.sendThinking();
			}

			let colorsSettings = {};
			if(result.colors) colorsSettings = {...result.colors};
			let colorList = msg.channel.guild.roles.filter(r => r.name !== "0" && r.name.match(/^[0-9]+$/)).sort((a,b) => (parseInt(a.name) > parseInt(b.name)) ? 1 : ((parseInt(b.name) > parseInt(a.name)) ? -1 : 0)).map(c => ({name: c.name, color: c.color}));
			let colorRequest = await fetch(`${config.IMAGER_API}/colors`, {
				method: "POST",
				body: JSON.stringify({
					colorsSettings, colorList

				}),
				headers: {'Content-Type': 'application/json'}
			});
			if(colorRequest.status === 200) {
				let colorImg = await colorRequest.buffer();
				await msg.reply("", {
					name: "colors.png",
					file: colorImg,
				}).then((newMsg) => {
					AutoDelete.register(msg, newMsg, result.commands['colors']);
				})
					.catch((err) => logger.error(err.toString()));
			} else {
				logger.info(`[COLORS] colors blackhole ${msg.channel.guild.id} - ${msg.channel.guild.name} ${(await colorRequest.text())}`);
				colorRequest.body.pipe(new BlackHoleStream());
				return;
			}


		} catch (err) {
			logger.error("colors");
			logger.error(err);
			return msg.reply(__("color_error"));
		}

	}

};
