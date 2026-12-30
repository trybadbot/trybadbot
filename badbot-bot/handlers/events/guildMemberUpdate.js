const { default: getGuildSettings } = require('../../shared_functions');
const bot = require("../../base/bot");
const logs = require("../../assets/logs").default;
const redis = require("../../base/redis").redis;
const protection = require("../modules/protection");
const locale = require("../../assets/locale_bot/index");
const limiter = require("../../base/limiter");
const cache = require("../../base/cache");
const moment = require('moment');
const { canGive } = require("../../assets/functions");
const { database } = require("../../base/prisma");
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();
module.exports = async (guild, member, oldMember) => {
	if (!bot.guilds.has(guild.id) || !member || !oldMember) return;
	if(member.reason && member.reason === "Anti-Raid") return;


	if (!member.roles || !oldMember.roles) {
		// console.table({ new_member: member, old_member: oldMember });
		return logger.error("member old/new role undefined");
	}


	if(!member.communicationDisabledUntil && member.communicationDisabledUntil !== oldMember.communicationDisabledUntil) {
		try {
			await database.actions.delete({where: {action_member_guild: { action: "timeout", member: member.id, guild: guild.id }}});
		} catch(err) {
			logger.info("[SQL] timeout not from bot, ignoring");
		}
	}

	const givenNewRole = member.roles.filter((r) => !oldMember.roles.includes(r));
	const removedOldRole = oldMember.roles.filter((r) => !member.roles.includes(r));

	if(!givenNewRole.length && !removedOldRole.length && !(oldMember.pending && !member.pending) && oldMember.nick === member.nick && oldMember.communicationDisabledUntil === member.communicationDisabledUntil) return;


	const result = await getGuildSettings(guild.id);
	if (result.botnumber !== global.botnumber || result.blacklist) return;

	const __ = locale(result.language || "en");

	const cachedAutoRoles = cache.autoRolePendingMember.get(member.id);
	if(oldMember.pending && !member.pending) { // if not pending after update then give autoroles
		require('../modules/autoroles.js')(guild,member,result);
		if (cachedAutoRoles) {
			guild.roles.filter((r) => cachedAutoRoles.includes(r.id) && canGive (r)).forEach(role => member.addRole(role.id, "AutoRole").catch(err => logger.error(err.toString())));
			cache.autoRolePendingMember.delete(member.id);
		}
	}


	if (givenNewRole.length > 0 && guild.roles.has(givenNewRole[0])) {
		protection.checkBotAdmins(__, bot.user.id, result, guild.roles.get(givenNewRole[0]));
	}


	let auditLog;
	const auditObj = [];
	const logObject = {};
	let logName;

	if (oldMember.nick !== member.nick) {
		logName = "nickname_changed";
		auditLog = 24;
		if (oldMember.nick && !member.nick) {
			logObject["description"] = __("logs_nickname_reset", member.mention);
		} else {
			if (oldMember.nick && member.nick && oldMember.nick === member.nick) return;
			logObject["description"] = __("logs_nickname_changed", member.mention);
		}
		if (oldMember.nick)
			auditObj.push({
				name: __("logs_old_nickname"),
				value: oldMember.nick,
				inline: true,
			});
		if (member.nick)
			auditObj.push({
				name: __("logs_new_nickname"),
				value: member.nick,
				inline: true,
			});
	}

	if (oldMember.communicationDisabledUntil != member.communicationDisabledUntil) {
		logName = "timeout";
		auditLog = 24;
		if (member.communicationDisabledUntil) {
			logObject["description"] = __("logs_timedout", member.mention, moment(member.communicationDisabledUntil).locale(result.language).fromNow(true));
		} else {
			logObject["description"] = __("logs_timedout_remove", member.mention);
		}

	}

	if (removedOldRole.filter((r) => guild.roles.has(r)).find((o) => guild.roles.get(o).name === "Muted")) {
		try {
			await database.actions.delete({where: {action_member_guild: { action: "mute", member: member.id, guild: guild.id }}});
		} catch(err) {
			logger.info("[SQL] already removed mute action");
		}
	}

	if (!auditLog && (givenNewRole.length > 0 || removedOldRole.length > 0)) {

		logName = result.logs2?.member_role_given && givenNewRole.length > 0 ? "member_role_given" : (result.logs2?.member_role_removed && removedOldRole.length > 0 ? "member_role_removed" : "member_roles_update");
		auditLog = 25;
		auditObj.push({
			name: __("logs_member_updated_roles"),
			value: [
				...givenNewRole.filter((r) => guild.roles.has(r)).map((r) => `:white_check_mark: ${guild.roles.get(r).name}`),
				...removedOldRole.filter((r) => guild.roles.has(r)).map((r) => `:no_entry: ${guild.roles.get(r).name}`),
			].join("\n"),
			inline: false,
		});

		const roleID = givenNewRole[0] ? givenNewRole[0] : removedOldRole[0];
		const roleChange = cache.roleChanges.get(`${member.id}-${roleID}`);
		if (roleChange) {
			auditLog = null;
			auditObj.push({
				name: __("logs_responsible_moderator"),
				value: roleChange.user.mention,
				inline: true,
			});

			if (roleChange.reason)
				auditObj.push({
					name: __("logs_reason"),
					value: roleChange.reason,
					inline: true,
				});

			logObject["footer"] = {
				icon_url: roleChange.user.avatarURL || roleChange.user.defaultAvatarURL,
				text: `${roleChange.user.username}`,
			};

			cache.roleChanges.delete(`${member.id}-${roleID}`);
		}

	}

	logObject["fields"] = [...auditObj];
	if (auditLog) {
		if (global.botnumber > 2 && guild.me.permissions.has("viewAuditLogs") && guild.me.permissions.has("manageGuild")) {
			const AuditLog = await limiter.auditLog.key(guild.id).schedule({expiration: 120 * 1000},() =>
				guild.getAuditLogs(1, undefined, auditLog).catch((e) => {
					if (e.toString().includes("Missing Permissions")) return;
					console.error("fecth auditlog error", e);
				})
			);
			if (AuditLog && AuditLog.entries && AuditLog.entries[0] && AuditLog.entries[0].targetID === member.id) {
				logObject["fields"].push({
					name: __("logs_responsible_moderator"),
					value: AuditLog.entries[0].user.mention,
					inline: true,
				});
				if (AuditLog && AuditLog.entries[0].reason)
					logObject["fields"].push({
						name: __("logs_reason"),
						value: AuditLog.entries[0].reason,
						inline: true,
					});
				logObject["footer"] = {
					icon_url: AuditLog.entries[0].user.avatarURL || AuditLog.entries[0].user.defaultAvatarURL,
					text: `${AuditLog.entries[0].user.username}`,
				};

				if (
					givenNewRole.length > 0 &&
            AuditLog.entries[0].user.id !== "157605500488384512" &&
            AuditLog.entries[0].user.id !== "567703512763334685"
				) {
					const protectedRoles = [
						"377639374625701898",
						"336913796612358152",
						"608044395689934849",
						"336913504051265537",
						"424428808951824406",
						"603803677030875176",
						"530862832971939881",
						"377268887424860181",
					];
					if (givenNewRole.filter((r) => guild.roles.has(r)).find((o) => protectedRoles.includes(o))) {
						member.removeRole(givenNewRole[0]);
						AuditLog.entries[0].user.getDMChannel().then((dm) => {
							dm.createMessage("**This a protected role, please contact @Dramex to give!**");
						});
					}
				}
			}

		}

	}

	if(logName) logs(
		logName,
		{
			description: __("logs_member_updated", member.mention),
			thumbnail: {
				url: member.avatarURL || member.defaultAvatarURL,
			},
			author: {
				name: `${member.username}`,
				icon_url: member.avatarURL || member.defaultAvatarURL,
			},
			...logObject,
		},
		result,
		guild
	);

};
