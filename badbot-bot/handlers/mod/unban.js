const checkAllow = require('../../assets/command_allow');
const moment = require('moment');
const AutoDelete = require('../../assets/auto_delete');
let beingUnbanAll = {};
const bot = require('../../base/bot');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

module.exports = async function (__, msg, result) {
	if (checkAllow(msg, result, 'banMembers', 'unban', result.moderation.roles, 'mod') === true) {
		if (!msg.channel.guild.me.permissions.has('banMembers'))
			return msg.reply(__('unban_couldnt_user_description')).then((newMsg) => {
				AutoDelete.register(msg, newMsg, result.commands['unban']);
			});
		if (!msg.args[1]) return require('../utility/help')(msg, result, __, 'unban');
		let target = msg.args.slice(1).join(' ');
		let getbyname = target.replace('@', '').split('#')[0];
		if (getbyname) target = getbyname;
		if (target) {
			let bans = await msg.channel.guild.getBans();
			if (bans.length >= 1000)
				bans = [...bans, ...(await msg.channel.guild.getBans({ after: bans[bans.length - 1].user.id }))];
			if (bans.length >= 2000)
				bans = [...bans, ...(await msg.channel.guild.getBans({ after: bans[bans.length - 1].user.id }))];
			if (bans.length >= 3000)
				bans = [...bans, ...(await msg.channel.guild.getBans({ after: bans[bans.length - 1].user.id }))];

			if (bans) {
				if (target === 'all') {
					if (!msg.channel.guild.me.permissions.has('administrator'))
						return msg.reply(__('unban_all_members_description')).then((newMsg) => {
							AutoDelete.register(msg, newMsg, result.commands['unban']);
						});
					if (global.botnumber === 1)
						return msg.reply(__('unban_premium_only_description')).then((newMsg) => {
							AutoDelete.register(msg, newMsg, result.commands['unban']);
						});
					msg.reply(__('unban_members_being_description', bans.length)).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['unban']);
					});
					if (!beingUnbanAll[msg.channel.guild.id]) {
						beingUnbanAll[msg.channel.guild.id] = true;
						for (const ban of bans) {
							try {
								await msg.channel.guild.unbanMember(ban.user.id, `By ${msg.author.username}`);
							} catch (err) {
								logger.error("unbanned error");
								logger.error(err);
							}
						}
						beingUnbanAll[msg.channel.guild.id] = false;
					}
					return;
				} else {
					let foundban = bans.find((ban) => {
						if (ban.user.username.toLowerCase().includes(target.toLowerCase())) return true;
						if (target.includes(ban.user.id)) return true;
						else return false;
					});
					if (foundban) {
						return msg.channel.guild
							.unbanMember(foundban.user.id, `By ${msg.author.username}`)
							.then(() => {
								return msg.reply(__('unban_unbanned_description', foundban.user.username));
							})
							.then((newMsg) => {
								AutoDelete.register(msg, newMsg, result.commands['unban']);
							});
					}
				}
			}
		}

		return msg.embedMessage(__('unban_cant_find_description', target)).then((newMsg) => {
			AutoDelete.register(msg, newMsg, result.commands['unban']);
		});
	}
};
