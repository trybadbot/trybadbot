const checkAllow = require('../../../assets/command_allow');
const getTargetMember = require('../../../assets/get_target_member');
const timeReason = require('../../../assets/time_reasons');
const moment = require('moment');
const protection = require('../../modules/protection');
const AutoDelete = require('../../../assets/auto_delete');
const bot = require('../../../base/bot');
const { canGive } = require('../../../assets/functions');
const { database } = require('../../../base/prisma');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

module.exports = async function (msg, result, __) {
	const muteUser = async (msg, edit_or_reply, time, target, reason, punishTime, no_message) => {
		let mutedRole = msg.channel.guild.roles.find((r) => {
			return r.name == 'Muted';
		});
		if (!mutedRole) {
			mutedRole = await msg.channel.guild.createRole({ name: 'Muted', permissions: 0 }, 'Mute command setup.');
		}
		if (mutedRole) {
			if (!msg.channel.guild.me.permissions.has('manageRoles') || msg.channel.guild.me.position <= mutedRole.position)
				return msg.embedMessage(__('role_couldnt_change_description')).then((newMsg) => {
					AutoDelete.register(msg, newMsg, result.commands['mute']);
				});

			if (!canGive(mutedRole)) {
				mutedRole.edit({ permissions: 0 });
			}

			let waitNext = 0;
			msg.channel.guild.channels.forEach((c) => {
				if (
					c.type !== 0 ||
          (c.permissionOverwrites.get(mutedRole.id) &&
            c.permissionOverwrites.get(mutedRole.id).json &&
            c.permissionOverwrites.get(mutedRole.id).json.sendMessages == false &&
            c.permissionOverwrites.get(mutedRole.id).json.voiceSpeak == false)
				) {
				} else {
					setTimeout(function () {
						c.editPermission(mutedRole.id, 0n, 377959221312n, 'role')
							.then((role) => {})
							.catch((err) => {
								logger.error(err);
							});
					}, waitNext);
					waitNext = waitNext + 1000;
				}
			});
			msg.channel.guild
				.addMemberRole(
					target.id,
					mutedRole.id,
					`By: ${msg.author.username}, REASON: ${reason || 'null'} ENDS ON: ${moment(
						time,
					).format('YYYY-MM-DD HH:mm')}`,
				)
				.then(async () => {
					if (!no_message)
						edit_or_reply({
							content: __('mute_user_muted', target.username),
							components: [],
						}).then((newMsg) => {
							AutoDelete.register(msg, newMsg, result.commands['mute']);
						});
					protection.commandLimit(result, 'mute', msg);
					await database.actions.upsert({
						where: { action_member_guild: {action: 'mute', member: target.id, guild: msg.channel.guild.id} },
						update: { time, reason, botnumber: global.botnumber, by: msg.author.id, punishTime },
						create: {  action: 'mute', member: target.id, guild: msg.channel.guild.id,
							time, reason, botnumber: global.botnumber, by: msg.author.id, punishTime }

					}
					);
				});
			return true;
		}
	};

	const vmuteUser = async (msg, edit_or_reply, time, target, reason, punishTime, no_message) => {
		// check here
		if (!no_message)
			edit_or_reply({ content: __('vmute_muted_from_description', target.username), components: [] }).then((newMsg) => {
				AutoDelete.register(msg, newMsg, result.commands['vmute']);
			});
		protection.commandLimit(result, 'vmute', msg);
		await database.actions.upsert({
			where: { action_member_guild: {action: 'vmute', member: target.id, guild: msg.channel.guild.id} },
			update: { time, reason, botnumber: global.botnumber, by: msg.author.id, punishTime },
			create: {action: 'vmute', member: target.id, guild: msg.channel.guild.id,
				time, reason, botnumber: global.botnumber, by: msg.author.id, punishTime
			}
		});
		target
			.edit(
				{ mute: true },
				__(
					'vmute_main_description',
					msg.author.username,
					msg.author.discriminator,
					reason,
					moment(time).format('YYYY-MM-DD HH:mm'),
				),
			)
			.catch((err) => logger.error(err));
		return true;
	};

	const bothMute = async (msg, edit_or_reply, time, target, reason, punishTime) => {
		let text = await muteUser(msg, edit_or_reply, time, target, reason, punishTime, true);
		let voice = await vmuteUser(msg, edit_or_reply, time, target, reason, punishTime, true);
		if (text && voice) return edit_or_reply({ content: __('muted_both', target.username), components: [] });
	};

	//timeReason.await(msg,result.commands['mute'],"mute");

	if (checkAllow(msg, result, 'administrator', 'mute', result.moderation.roles, 'mod') === true) {
		if (protection.commandCheckLimit(__, result, 'mute', msg)) return;
		if (!msg.args[1]) return require('../../utility/help')(msg, result, __, 'mute');
		if (msg.args[1]) {
			let searchFor;
			let actionFunction = muteUser;
			if (['text', 'voice', 'both'].includes(msg.args[1])) {
				//slash commands
				searchFor = msg.args[2];
				if (msg.args[1] === 'voice') actionFunction = vmuteUser;
				if (msg.args[1] === 'both') actionFunction = bothMute;
				logger.info(`${msg.args[1] === 'both'} ${msg.args[1]}`);
			} else {
				searchFor = msg.args[1];
			}

			let target = await msg.channel.guild.getMember(searchFor);
			if (target) {
				if (target.position >= msg.member.position || target.id === '157605500488384512')
					return msg.reply(__('cant_mute_user', target.username)).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['mute']);
					});

				// Make sure the bot has permission to manage roles
				if (!msg.channel.guild.me.permissions.has('manageRoles'))
					return msg.embedMessage(__('role_couldnt_change_description')).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['mute']);
					});

				// Find the muted role in the server
				let mutedRole = msg.channel.guild.roles.find((r) => {
					return r.name === 'Muted';
				});
				// If the role does not exist, we should make one. MANAGE_ROLES checked above already.
				if (!mutedRole) {
					mutedRole = await msg.channel.guild.createRole({ name: 'Muted', permissions: 0 }, 'Mute command setup.');
				}
				// Make sure the bot roles are higher than the muted role.
				if (msg.channel.guild.me.position <= mutedRole.position)
					return msg.embedMessage(__('role_couldnt_change_description')).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['mute']);
					});

				//
				return timeReason.returnTime(
					__,
					msg,
					actionFunction,
					target,
					result.commands['mute'],
					'mute',
					msg.interactionCommand ? [...msg.args.filter((item, index) => index !== 1)] : undefined,
				);
			}
		}
		return msg.reply(__('cant_find_member')).then((newMsg) => {
			AutoDelete.register(msg, newMsg, result.commands['mute']);
		});
	}
};
