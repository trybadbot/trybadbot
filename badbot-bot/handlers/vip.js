const moment = require('moment');
const humanizeDuration = require('humanize-duration');
const fetch = require('node-fetch');
const getTargetMember = require('../assets/get_target_member');
let waiting = {};
let waitingTransfer = {};
const { redis } = require('../base/redis');
const bot = require("../base/bot");
const HttpProxyAgent = require('https-proxy-agent');
const { database } = require('../base/prisma');
const { setTokenStatus } = require('../base/premium_state');
const tg = require('../base/telegram');
const { Logger } = require('@ayanaware/logger');
const { default: config } = require('../base/config');

const logger = Logger.get();
module.exports = async (__,msg,result) => {
	if(waitingTransfer[msg.author.id+msg.channel.id]) {
		let wt = waitingTransfer[msg.author.id+msg.channel.id];
		delete waitingTransfer[msg.author.id+msg.channel.id];
		if(msg.content === "confirm") {
			msg.reply(__("vip_ownership_successfully_description")).then(newMsg => {
				newMsg.addReaction("🤗");
			});

			await database.premium.update({
				// TODO: check this premium[0]
				where: { n: parseInt(wt.premium.n) },
				data: { billing: wt.user.id, }
			});

			wt.newMsg.delete();
			msg.delete();
			tg.sendMessage(-457840523, `Premium number "${wt.premium.n}" (${wt.premium.botid}) has been transferred from (${msg.author.id}) to (${wt.user.id})`);
		} else {
			msg.reply(__("vip_mistake_description"));
		}
	}
	if(waiting[msg.author.id+msg.channel.id]) {
		waiting[msg.author.id+msg.channel.id].msg.delete();
		let mywaiting = waiting[msg.author.id+msg.channel.id];
		delete waiting[msg.author.id+msg.channel.id];
		if(mywaiting.url) {
			let newMsg = await msg.reply(__("vip_changing_description"));
			try {
				let statusObject = {
					name: mywaiting.status,
					type: (mywaiting.url ? 1 : Number(msg.content - 1)),
					url: (mywaiting.url ? `https://twitch.tv/${msg.content}` : null)
				};
				await bot.editStatus("online", statusObject);
				await newMsg.edit(__("vip_done_description"));
				await database.premium.update({
					where: { n: global.botnumber },
					data: { status: JSON.stringify(statusObject) }
				});
			} catch (err) {
				return newMsg.edit(__("vip_error_description")).then((newMsg) => {
					setTimeout(function(){ newMsg.delete(); }, 5000);
				});
			}
		} else {
			msg.reply(__("vip_canceling_description")).then((newMsg) => {
				setTimeout(function(){ newMsg.delete(); }, 5000);
			});
		}
	}
	if(msg.args[0] == `${msg.prefix}vip`) {
		if(msg.args[1] === "transfer" || msg.args[1] === "move" ) {
			let botnumber = global.botnumber;
			if(botnumber <= 2) {
				if(msg.args[2]) {
					botnumber = msg.args[2];
					if(botnumber.match(/^[0-9]+$/) == null) return msg.reply(__("vip_wrong_bot_description"));
				} else {
					return msg.reply(__("vip_command_premium_description"));
				}
			}
			let premium = await database.premium.findFirst({
				where: {
					OR: [
						{ n: parseInt(botnumber), },
						{ botid: String(botnumber) }
					]
				},
			});
			if(!premium) {
				return msg.reply(__("vip_wrong_bot_description"));
			}
			if(premium.billing && premium.billing === msg.author.id) {
				if(msg.args[1] === "transfer") {
					let n = (global.botnumber <= 2 ? 3 : 2);
					if(!msg.args[n]) return msg.reply(__("vip_must_enter_description"));
					let user = await getTargetMember(bot,msg,false,n);
					if(!user) return msg.reply(__("vip_error_id_description"));
					if(user.bot) return msg.reply(__("vip_bans_bots_description"));
					if(user.id === msg.author.id) return msg.reply(__("vip_joke_description"));
					return msg.reply(__("vip_confirm_description")).then(newMsg => {
						waitingTransfer[msg.author.id+msg.channel.id] = {premium,msg,newMsg,user};
						setTimeout(function(){
							if(waitingTransfer[msg.author.id+msg.channel.id]) {
								delete waitingTransfer[msg.author.id+msg.channel.id];
								newMsg.delete();
							}
						}, 90000);
					}) ;
				} else {
					let DM = await msg.author.getDMChannel();
					let DMsg;
					try {
						if(DM) DMsg = await DM.createMessage(`**https://discordapp.com/oauth2/authorize?client_id=${premium.botid}&scope=bot+applications.commands&permissions=2080374975**`);
					} catch (err) {
						return msg.reply(__("vip_send_dm_description"));
					}
					if(DMsg) {
						if(!premium.serverid) return msg.reply(__("vip_previous_transfer_description"));
						let newMsg = await msg.reply(__("vip_transfer_link_description"));
						// 'rebinding' marks this as an owner-initiated move so guildCreate accepts the
						// re-point instead of refusing to bind while other guilds are still present.
						await database.premium.update({
							where: { n: premium.n },
							data: { serverid: null },
						});
						await setTokenStatus(premium.n, 'rebinding');
						setTimeout(async () => {
							await database.premium.updateMany({
								where: {
									AND: {
										n: premium.n,
										serverid: null
									}
								},
								data: { serverid: premium.serverid }
							});
							newMsg.edit(__("vip_link_expired_description"));
						}, 1000 * 60 * 10);
					}
				}
			} else {
				return msg.reply(__("vip_must_ownership_description"));
			}

			return;
		}
		if(msg.member.permissions.has("administrator")) {
			let premium = await database.premium.findUnique({ where: { n: global.botnumber } });
			if(!premium) return;

			if(msg.args[1]) {
				if(global.botnumber === 1 && msg.author.id !== "157605500488384512") return;
				// prime & premium
				if(msg.args[1] == "whitelist" || msg.args[1] == "wl") {
					if (![msg.channel.guild.ownerID, "157605500488384512"].includes(msg.author.id)) return msg.reply(__("vip_owner_only_description"));
					if (
						typeof result.modules.protection !== "undefined" &&
						result.modules.protection === false
					) {
						return msg.reply({
							content: ":x: The module of the command is not enabled",
							flags: 64
						});
					}
					if (!msg.args[2]) {
						return msg.reply(`🤖 Allowed Bots:\n${(!result.protection.bot_given || result.protection.bot_given ==="none") ? "All bots!!" : (result.protection.whitelist_bots ? result.protection.whitelist_bots.split(",").map(id => `<@!${id.trim()}>`).join("\n") : "None")} \n👤 Users allowed to enter BadBot panel:\n${!result.protection.probot_access || result.protection.probot_access === "Administrator" ? "Administrator permission" : (result.protection.probot_members ? result.protection.probot_members.split(",").map(id => `<@!${id.trim()}>`).join("\n") : "None")}
                                    `);
					}
					let target = await getTargetMember(bot,msg,false,2);
					if(!target) return msg.reply(":x: Wrong user id / mention");
					if(target.bot) {
						let allowedBots = result.protection.whitelist_bots.split(",").map(g => g.trim());
						if(allowedBots.includes(target.id)) {
							allowedBots = allowedBots.filter(g => g !== target.id);
							msg.reply(`:white_check_mark: ${target.mention} has been removed to the bots whitelist. `);
						} else {
							allowedBots.push(target.id);
							msg.reply(`:white_check_mark: ${target.mention} has been added to the bots whitelist. `);
						}
						result.protection.whitelist_bots = allowedBots.join(",");

					} else {
						let allowedUsers = result.protection.probot_members ? result.protection.probot_members.split(",").map(g => g.trim()) : [];
						if(allowedUsers.includes(target.id)) {
							allowedUsers = allowedUsers.filter(g => g !== target.id);
							msg.reply(`:white_check_mark: ${target.mention} access have been deleted. `);
						} else {
							allowedUsers.push(target.id);
							msg.reply(`:white_check_mark: ${target.mention} have access now to BadBot panel. `);
						}
						result.protection.probot_members = allowedUsers.join(",");

					}
					redis.del(`guild_${msg.channel.guild.id}`);
					await database.guild.update({
						where: { id: msg.channel.guild.id },
						data: { protection: JSON.stringify(result.protection) }
					});
				}

				if (msg.args[1] === 'info') {
					if (global.botnumber === 1) return;
					let botnumber = global.botnumber;
					let end = premium.end;
					let owner = premium.billing;
					if (global.botnumber === 2) {
						let prime =  await database.prime.findFirst({
							where: {
								guild: msg.channel.guild.id,
								end: {
									gt: new Date()
								}
							}
						});
						if (!prime) prime = await database.prime.findFirst({where: { guild: msg.channel.guild.id }});
						end = prime.end;
						botnumber = "Prime";
						owner = prime.user;
					}
					msg.reply(__("vip_details_description",botnumber,(new Date(end) < new Date()) ? __("vip_ended_description") : humanizeDuration(moment().diff(end, 'milliseconds'), { language: result.language || "en", round: true  }),`<@!${owner}>`));
				}

				if(global.botnumber <= 2 && msg.author.id !== "157605500488384512") return;
				// premium only

				if(msg.args[1] === "restart") {
					if(msg.channel.guild.ownerID !== msg.author.id) return msg.reply(__("vip_owner_only_description"));
					let myDate = new Date();
					let xpDate = new Date(premium.next_restart || undefined);
					if ( myDate.getTime() < xpDate.getTime() ) {
						return msg.reply(__("vip_please_wait_description",msg.author.username,humanizeDuration(moment().diff(xpDate, 'milliseconds'), { language: result.language || "en", round: true  })));
					}
					myDate.setHours( myDate.getHours() + 1 );

					await database.premium.update({
						where: { botid: premium.botid },
						data: { next_restart: myDate }
					});

					msg.reply(__("vip_restarting_description"));
					let exec = require('child_process').exec;
					setTimeout(function(){
						process.exit(1);
					}, 5000);


				} else if (msg.args[1] == "avatar") {
					if((msg.args[2] && msg.args[2].startsWith("http")) || msg.attachments[0]) {
						let avatarLink = msg.attachments[0] ? msg.attachments[0].url : msg.args[2];

						// proxy unsafe images
						if (!["https://media.discordapp.net/", "https://cdn.discordapp.com", "https://probot.media/", "https://cdn.probot.io/" ].some(link => avatarLink.startsWith(link))) {
							avatarLink = `${config.HTTP_PROXY}?url=${encodeURIComponent(avatarLink)}`;
						}

						fetch(avatarLink).then((res) => {
							if(!res.ok) throw res;
							return res.buffer();
						} ).then(async (body) => {
							let newMsg = await msg.reply(__("vip_changing_description"));
							try {
								const { createCanvas, Image } = require('canvas');
								let canvas = new createCanvas(128, 128);
								let ctx = canvas.getContext('2d');
								let img = new Image;
								img.src = body;
								ctx.drawImage(img,0, 0, 128, 128);
								let avatar = canvas.toDataURL("image/png");
								await bot.editSelf({avatar: avatar});
								await newMsg.edit(__("vip_done_description"));
							} catch (err) {
								logger.error(err);
								return newMsg.edit(__("vip_error_description") + ` ${err.toString()}`).then((newMsg) => {
									setTimeout(function(){ newMsg.delete(); }, 5000);
								});
							}


						}).catch(err => {
							logger.error(err);
							msg.reply(`**:rolling_eyes: - ${err.toString()} **`);
						});
					} else {
						msg.reply(__("vip_please_attach_description"));
					}

				} else if(msg.args[1] == "username") {
					let username = msg.content.replace(`${msg.prefix}vip`,"").replace("username","").trim();
					if(msg.args[2] && username) {
						let newMsg = await msg.reply(__("vip_changing_description"));
						try {
							await bot.editSelf({username: username});
							await newMsg.edit(__("vip_done_description"));
						} catch (err) {
							logger.error(err);
							return newMsg.edit(`${__("vip_error_description")}\n${err.toString()}`).then((newMsg) => {
								setTimeout(function(){ newMsg.delete(); }, 5000);
							});
						}
					} else {
						msg.reply(__("vip_please_specify_description"));
					}
				} else if(msg.args[1] == "status") {
					const status = msg.args.slice(2).join(' ').trim();
					if (status) {
						let newMsg = await msg.reply({
							content: __("vip_select_one_description"),
							components: [
								{
									type: 1,
									components: [{
										type: 3,
										custom_id: "vip_select_status",
										options: [
											{
												label: "Playing",
												value: "0"
											},
											{
												label: "Streaming",
												value: "1",
												description: "Twitch only"
											},
											{
												label: "Listening",
												value: "2"
											},
											{
												label: "Watching",
												value: "3"
											}
										],
										placeholder: "Choose status type",
										min_values: 1,
										max_values: 1
									}]
								},
								{type: 1, components: [{
									"type": 2,
									"label": __("reason_cancel"),
									"style": 2,
									"custom_id": "vip_status_cancel"
								}]}
							]
						});
						waiting[msg.author.id+msg.channel.id] = { msg: newMsg, status };
					} else {
						let newMsg = await msg.reply(__("vip_changing_description"));

						await database.premium.update({
							where: { n: global.botnumber },
							data: { status: null },
						});

						try {
							await bot.editStatus("online",{});
							await newMsg.edit(__("vip_done_description"));
						} catch (err) {
							return newMsg.edit(__("vip_error_description")).then((newMsg) => {
								setTimeout(function(){ newMsg.delete(); }, 5000);
							});
						}

					}
				} else if (msg.args[1] === "enable" && msg.args[2] === "rolekick") {
					await database.guild.update({
						where: { id: msg.channel.guild.id },
						data: { commands: JSON.stringify({
							...result.commands,
							rolekick: { enabled: true }
						}) }
					});
					await redis.del(`guild_${msg.channel.guild.id}`);
					return msg.reply('✅');
				}
			} else {
				if(global.botnumber === 1) return;
				let botnumber = global.botnumber;
				let end = premium.end;
				let owner = premium.billing;
				if(global.botnumber === 2) {
					let prime =  await database.prime.findFirst({where: {
						guild: msg.channel.guild.id,
						end: {
							gt: new Date()
						}
					}});
					if(!prime) prime =  await database.prime.findFirst({where: { guild: msg.channel.guild.id }});
					end = prime.end;
					botnumber = "Prime";
					owner = prime.user;
				}
				msg.reply(__("vip_details_description",botnumber,(new Date(end) < new Date()) ? __("vip_ended_description") : humanizeDuration(moment().diff(end, 'milliseconds'), { language: result.language || "en", round: true  }),`<@!${owner}>`));
			}
		} else if (msg.interactionCommand) {
			return msg.reply({ content: __("vip_no_perms"), flags: 64 });
		}
	}
};

module.exports.confirm = async (__, interaction, member, channel_id, data) => {
	if (waiting[member.id + channel_id]) {
		let awaited = waiting[member.id + channel_id];
		delete waiting[member.id + channel_id];

		if (data.custom_id === 'vip_status_cancel') {
			awaited.msg.delete();
			return;
		}

		if (data.custom_id === 'vip_select_status') {
			const type = data.values[0];

			// twitch url
			if (type === '1') {
				let twitchMsg = await awaited.msg.edit({
					content: __("vip_twitch_channel_description"),
					components: []
				});
				waiting[member.id + channel_id] = { url: 1, msg: twitchMsg, status: awaited.status };
				return;
			}
			try {
				let statusObject = {
					name: awaited.status,
					type: parseInt(type),
					url: (awaited.url ?? null)
				};
				await interaction.acknowledge();
				const presenceMsg = await awaited.msg.edit({
					content: __("vip_select_one_description"),
					components: [
						{
							type: 1,
							components: [{
								type: 3,
								custom_id: "vip_select_presence",
								options: [
									{
										label: "Online",
										emoji: { name: "online", id: "1083437442754937013" },
										value: "online"
									},
									{
										label: "DND",
										emoji: { name: "dnd", id: "1083437440829759588" },
										value: "dnd"
									},
									{
										label: "Idle",
										emoji: { name: "idle", id: "1083437436845182976" },
										value: "idle"
									}
								],
								placeholder: "Choose presence"
							}]
						},
						{type: 1, components: [{
							"type": 2,
							"label": __("reason_cancel"),
							"style": 2,
							"custom_id": "vip_status_cancel"
						}]}
					]
				});
				waiting[member.id + channel_id] = { msg: presenceMsg, status: statusObject };
			} catch (err) {
				logger.error(err);
				return newMsg.edit(__("vip_error_description")).then((newMsg) => {
					setTimeout(() => newMsg.delete(), 5000);
				});
			}
		}

		if (data.custom_id === "vip_select_presence") {
			const presence = data.values[0];
			const newMsg = await awaited.msg.edit({ content: __("vip_changing_description"), components: [] });
			try {
				await bot.editStatus(presence, awaited.status);
				await newMsg.edit(__("vip_done_description"));
				await database.premium.update({
					where: { n: global.botnumber },
					data: { status: JSON.stringify({ ...awaited.status, presence }) }
				});
			} catch (error) {
				logger.error(error);
				return newMsg.edit(__("vip_error_description")).then((newMsg) => {
					setTimeout(() => newMsg.delete(), 5000);
				});
			}
		}
	}
};
