const checkAllow = require('../../../assets/command_allow');
const getTargetMember = require('../../../assets/get_target_member');
const timeReason = require('../../../assets/time_reasons');
const moment = require('moment');
const protection = require('../../modules/protection');
const AutoDelete = require('../../../assets/auto_delete');
const bot = require('../../../base/bot');
const { database } = require('../../../base/prisma');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

module.exports = async function (msg, result, __) {
	const banUser = async (msg, edit_or_reply, time, target, reason, punishTime) => {
		let deleteHistory = 0;
		if (result.commands['ban'] && result.commands['ban'].deleteHistory)
			deleteHistory = Number(result.commands['ban'].deleteHistory);
		return bot
			.banGuildMember(
				msg.channel.guild.id,
				target.id,
				deleteHistory,
				`By: ${msg.author.username}, REASON: ${reason} ENDS ON: ${moment(time).format(
					'YYYY-MM-DD HH:mm',
				)}`,
			)
			.then(async () => {
				edit_or_reply({ content: __('ban_from_server_description', target.username), components: [] }).then(
					(newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['ban']);
					},
				);
				protection.commandLimit(result, 'ban', msg);
				await database.actions.upsert({
					where: { action_member_guild: { action: 'ban', member: target.id, guild: msg.channel.guild.id }},
					update: { time, reason, botnumber: global.botnumber, by: msg.author.id, punishTime },
					create: {action: 'ban', member: target.id, guild: msg.channel.guild.id, 
						time, reason, botnumber: global.botnumber, by: msg.author.id, punishTime 
					}
				});
			})
			.catch((err) => logger.error(err));
	};
	//timeReason.await(msg,result.commands['ban'],"ban");
	if (checkAllow(msg, result, 'banMembers', 'ban', result.moderation.roles, 'mod', 'mod') === true) {
		if (protection.commandCheckLimit(__, result, 'ban', msg)) return;
		if (!msg.args[1]) return require('../../utility/help')(msg, result, __, 'ban');
		if (msg.args[1]) {
			let target = await getTargetMember(bot, msg);
			if (target) {
				if (target.position >= msg.member.position || target.id === msg.channel.guild.me.id)
					return msg.reply(__('ban_cant_description', target.username)).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['ban']);
					});
				if (msg.channel.guild.me.position <= target.position || !msg.channel.guild.me.permissions.has('banMembers'))
					return msg.reply(__('ban_missing_permission_description')).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['ban']);
					});

				return timeReason.returnTime(__, msg, banUser, target, result.commands['ban'], 'ban');
			}
		}
		return msg.reply(__('cant_find_member')).then((newMsg) => {
			AutoDelete.register(msg, newMsg, result.commands['ban']);
		});
	}
};
