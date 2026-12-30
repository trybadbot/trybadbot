const _ = require("lodash");
const logs = require("../../assets/logs").default;
const moment = require("moment");
const https = require('https');
const fetch = require("node-fetch");
const BlackHoleStream = require('black-hole-stream');
const { list } = require('./anti_raid');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

const myInvites = async (invites, old_invites) => {
	let oldInvites = _.mapKeys(old_invites, "code");
	for (let i = 0; i < invites.length; i++) {
		let invite = invites[i];
		let oldInvite = oldInvites[invite.code];
		if (oldInvite && invite.uses > oldInvite.uses) return invite;
		if (!oldInvite && invite.uses > 0) return invite;
		if (i + 1 == invites.length) {
			let OneUse = old_invites.find(
				(oinv) => oinv.maxUses == oinv.uses + 1 && !invites.some((inv) => inv.code == oinv.code)
			);
			if (OneUse) return OneUse;
			return false;
		}
	}
};
const limiter = require('../../base/limiter');
const { canGive } = require("../../assets/functions");
const cache = require("../../base/cache");
const { database } = require("../../base/prisma");
const { redis } = require("../../base/redis");
const { TTL } = require("../../base/redis_utils");
const { default: config } = require('../../base/config');

module.exports = async function (__, bot, guild, member, result, db) {
	if(result.anti_raid && list.has(guild.id) && list.get(guild.id).started && result.anti_raid.actionOptions.welcomer_disabled) return logger.info("[WELCOME] is disabled becouse of anti raid started ... ",guild.id);
	try {
		let inviter = "[inviter]";
		let inviterName = "[inviterName]";
		let logfields = [
			{
				name: __("logs_welcome_age"),
				value:
          "`" + moment(member.createdAt).format("D/M/YYYY h:MM") + "`\n **" + moment(member.createdAt).fromNow() + "**",
				inline: false,
			},
		];
		let botMember = guild.me;
		if (global.botnumber > 1 && botMember && botMember.permissions && botMember.permissions.has("viewAuditLogs") && botMember.permissions.has("manageGuild")) {
			try {
				let invites = await limiter.auditLog.key(guild.id).schedule({expiration: 120 * 1000},() => guild.getInvites());

				let oldInvites = await database.guild_Invites.findUnique({
					where: { id: guild.id },
				  }); 

				if (invites && invites.length && oldInvites && oldInvites.data) {
					let MyInvite = await myInvites(invites, oldInvites.data);
					if (MyInvite) {
						if (MyInvite.inviter && MyInvite.inviter.id == bot.user.id) {
							let botInvite = await database.invites.findUnique({
								where: { id: MyInvite.code },
							  });
							if (botInvite && botInvite.owner) MyInvite.inviter = { id: botInvite.owner };
						}
					} else {
						MyInvite = {
							code: guild.vanityURL
						};
					}
					inviter = `<@!${(MyInvite.inviter && MyInvite.inviter.id) || guild.ownerID}>`;
					inviterName =
            (MyInvite.inviter && MyInvite.inviter.username) ||
            (await guild.getMember(guild.ownerID)).username;

			
					if(MyInvite.code === "wea3QKJP5j") {
						console.error("err invite", MyInvite.code);
						member.addRole("973477345048547388").catch((err) => logger.error(err.toString()));
					}
			
					if (result.modules.autoroles || typeof result.modules.autoroles == "undefined") {
						if(result.autoroles?.assignRoles?.length && guild.me.permissions.has("manageRoles")) {
							result.autoroles.assignRoles.filter((e) => e.roles && e.invite).forEach(({roles, invite}) => {						
								let parts = invite.split('/');
								let lastSegment = parts.pop() || parts.pop();
								if(MyInvite.code === lastSegment) {
									if ( member.pending ){
										cache.autoRolePendingMember.set(member.id, roles);
									}else{
										guild.roles.filter((r) => roles.includes(r.id) && canGive(r)).forEach(role => member.addRole(role.id, "AutoRole").catch(err => logger.error(err.toString())));
									}
								}
							});
						}
					}

					if (MyInvite.inviter && MyInvite.inviter.id) {
						// update inviter invites count using pipeline with TTL
						const pipeline = redis.pipeline();
						// All-time invites (permanent, no TTL)
						pipeline.zincrby(`members_invites_${guild.id}`, 1, MyInvite.inviter.id);
						// Day/week/month invites with TTL (auto-expire)
						pipeline.zincrby(`members_invites_day_${guild.id}`, 1, MyInvite.inviter.id);
						pipeline.expire(`members_invites_day_${guild.id}`, TTL.DAY, 'NX');
						pipeline.zincrby(`members_invites_week_${guild.id}`, 1, MyInvite.inviter.id);
						pipeline.expire(`members_invites_week_${guild.id}`, TTL.WEEK, 'NX');
						pipeline.zincrby(`members_invites_month_${guild.id}`, 1, MyInvite.inviter.id);
						pipeline.expire(`members_invites_month_${guild.id}`, TTL.MONTH, 'NX');
						await pipeline.exec();
						// update user inviter user
						await database.invites_Uses.create({
							data: {
								code: MyInvite.code,
								member: member.id,	
								inviter: MyInvite.inviter.id,
								guild: guild.id
							}
						});
					}
					
					logfields.push({
						name: __("logs_welcome_inviter"),
						value: inviter,
						inline: true,
					});
					logfields.push({
						name: __("logs_welcome_invite_code"),
						value: MyInvite.code || "unknown",
						inline: true,
					});

					// end save
				}
				if (!oldInvites || !oldInvites.data) {
					let invitersObject = {};
					for (let i = 0; i < invites.length; i++) {
						let invite = invites[i];
						invitersObject[invite.inviter.id] = invitersObject[invite.inviter.id]
							? invitersObject[invite.inviter.id] + invite.uses
							: invite.uses;
					}
					Object.keys(invitersObject).forEach((key) => {
						// TODO STORE OLD INVITES COUNT
					});
				}



				// save
				await database.guild_Invites.upsert({
					where: { id: guild.id },
					create: {
					  id: guild.id,
					  data: invites.filter(invite => invite.inviter).map(invite => ({
							code: invite.code,
							uses: invite.uses,
							maxUses: invite.maxUses,
							inviter: { id: invite.inviter.id }
					  })),
					},
					update: {
					  data: invites.filter(invite => invite.inviter).map(invite => ({
							code: invite.code,
							uses: invite.uses,
							maxUses: invite.maxUses,
							inviter: { id: invite.inviter.id }
					  })),
					},
				  });

			} catch (err) {
				logger.error("WELCOME INVITER ==");
				logger.error(err);
			}

			
		}

		logs(
			"member_joined",
			{
				description: __("logs_joined_server", member.mention),
				thumbnail: {
					url: member.avatarURL || member.defaultAvatarURL,
				},
				author: {
					name: `${member.username}`,
					icon_url: member.avatarURL || member.defaultAvatarURL,
				},
				fields: logfields,
			},
			result,
			guild
		);
		if (result.modules.welcomer || typeof result.modules.welcomer == "undefined") {
			if (result.welcome_2_settings) {
				const welcome = result.welcome_2_settings;
				let textMsg, designFile, invites = 0;
				if (welcome.textEnable && welcome.textMsg) {
					if(welcome.textMsg.includes("[invites]")) {
						 invites = await redis.zscore(`members_invites_${guild.id}`, inviter.replace(/\D/g, "")) || 0;
					}
					textMsg = welcome.textMsg
						.replace(/\[inviter\]/g, inviter)
						.replace(/\[user\]/g, member.mention)
						.replace(/\[userName\]/g, member.username)
						.replace(/\[server\]/g, member.guild.name)
						.replace(/\[memberCount\]/g, member.guild.memberCount)
						.replace(/\[inviterName\]/g, inviterName)
						.replace(/\[invites\]/g, `${invites}`);
				}

				if (welcome.designEnable) {
					try {
						let welcomeRequest = await fetch(`${config.IMAGER_API}/welcomer`, {
							method: "POST",
							body: JSON.stringify({
								welcome,
								avatar: member.staticAvatarURL || member.defaultAvatarURL,
								username: member.nick || member.username,
							}),
							headers: {'Content-Type': 'application/json'}
						});
						if(welcomeRequest.status === 200) {
							designFile = await welcomeRequest.buffer();
						} else {
							welcomeRequest.body.pipe(new BlackHoleStream());
							return;
						}
						//logger.info(welcomeRequest)
					} catch (err) {
						return console.error("welcome request error", err);
					}

					let DesignsendTo = null;
					if (welcome.designSendTo) {
						if (welcome.designSendTo == "BEFORE") {
							if (welcome.textSendTo) DesignsendTo = welcome.textSendTo;
						} else if (welcome.designSendTo != "WITH") {
							if (welcome.designSendTo) DesignsendTo = welcome.designSendTo;
						}
						if (DesignsendTo && guild.channels.has(DesignsendTo)) {
							await bot
								.createMessage(DesignsendTo, undefined, {
									name: "welcome.png",
									file: designFile,
								})
								.catch((err) => logger.error(err));
						}
					}
				}

				if (welcome.textEnable && welcome.textMsg && welcome.textSendTo) {
					let textSendTo;
					if (guild.channels.has(welcome.textSendTo)) textSendTo = welcome.textSendTo;
					if (welcome.textSendTo === "DM") {
						let DMChannel = await member.user.getDMChannel();
						if (DMChannel && DMChannel.id) textSendTo = DMChannel.id;
					}
					if (textSendTo) {
						// Send welcome image before text
						if (welcome.designEnable && welcome.designSendTo === "BEFORE" && welcome.textSendTo === "DM") {
							await bot.createMessage(
								textSendTo,
								undefined,
								{
									name: "welcome.png",
									file: designFile
								}
							);
						}
						await bot
							.createMessage(
								textSendTo,
								welcome.textSendTo === 'DM' ?
									{
										content: textMsg,
										components: [{type: 1, components: [{
											type: 2,
											style: 2,
											custom_id: "welcome_button",
											disabled: true,
											label: `Sent from server: ${member.guild.name}`.substring(0, 80)
										}]}]
									} :
									{
										content: textMsg
									},
								welcome.designSendTo === "WITH" && welcome.designEnable ?
									{
										name: "welcome.png",
										file: designFile
									} :
									undefined
							)
							.catch((err) => logger.error(err));
					}
				}
			}
		}
	} catch (err) {
		console.error("WELC0ME ", err);
	}
};
