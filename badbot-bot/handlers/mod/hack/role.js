const checkAllow = require('../../../assets/command_allow');
const getTargetMember = require('../../../assets/get_target_member');
const protection = require('../../modules/protection');
const AutoDelete = require('../../../assets/auto_delete');
const cache = require('../../../base/cache');
const limiter = require('../../../base/limiter');
const bot = require('../../../base/bot');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

module.exports = async function (msg, result, __) {
	if (checkAllow(msg, result, 'manageRoles', 'role', result.moderation.roles, 'mod') === true) {
		if (protection.commandCheckLimit(__, result, 'role', msg)) return;
		if (!msg.args[1]) return require('../../utility/help')(msg, result, __, 'role');
		if (msg.args[1]) {
			let requestedRoles;
			let args = msg.args.filter((arg) => arg !== 'multiple');

			let target = await msg.channel.guild.getMember(args[1]);
			if (['give', 'remove'].includes(args[1])) {
				target = await msg.channel.guild.getMember(args[2]);
				requestedRoles = [args[3]];
			}
			if (target) {
				if (!requestedRoles) requestedRoles = args.splice(2).join(' ').split(',');
				let myRoles = [];
				let returnPositionError = false;
				let returnPermissionError = false;
				let return404 = [];
				let protectionRoles = [];
				if (!requestedRoles || !requestedRoles.some((r) => r))
					return msg.embedMessage(__('role_specify_one_description')).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['role']);
					});
				requestedRoles
					.filter((r) => r)
					.forEach((requestedRole) => {
						let rtype = args[1] === 'give' ? '+' : args[1] === 'remove' ? '-' : null;
						if (requestedRole.startsWith('+')) {
							rtype = '+';
							requestedRole = requestedRole.substring(1);
						} else if (requestedRole.startsWith('-')) {
							rtype = '-';
							requestedRole = requestedRole.substring(1);
						}

						let role = msg.channel.guild.roles.find((role) => {
							if (role.id === msg.channel.guild.id) return false;
							if (requestedRole === role.id) return true;
							return role.name.toLowerCase() === requestedRole.toLowerCase().trim();
						});

						if (!role)
							role = msg.channel.guild.roles.find((role) => {
								if (role.id === msg.channel.guild.id) return false;

								return role.name
									.toLowerCase()
									.split(' ')
									.find((m) => m.startsWith(requestedRole.toLowerCase()));
							});

						if (role) {
							logger.info(`dd ${protection.role_command_protection(result, msg, role.id)}`);
							if (protection.role_command_protection(result, msg, role.id)) {
								protectionRoles.push(`**${role.name}**`);
							} else if (msg.channel.guild.me.position >= role.position) {
								if (!rtype) {
									if (target.roles.includes(role.id)) {
										rtype = '-';
									} else {
										rtype = '+';
									}
								}

								if (msg.member.position <= role.position) returnPositionError = role.name;
								myRoles.push({ id: role.id, name: role.name, type: rtype, managed: role.managed }); // i have no idea why this line exists
							} else {
								returnPermissionError = true;
							}
						} else {
							return404.push(requestedRole);
						}
					});

				if (protectionRoles && protectionRoles.length > 0)
					return msg
						.embedMessage(__('role_dont_have_access_description', protectionRoles.join(', ')))
						.then((newMsg) => {
							AutoDelete.register(msg, newMsg, result.commands['role']);
						});
				if (return404 && return404.length > 0)
					return msg.embedMessage(__('role_cant_find_description', return404.join(', '))).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['role']);
					});
				if (myRoles.some((r) => r.managed))
					return msg.embedMessage(__('role_error_managed', myRoles.find((r) => r.managed).name)).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['role']);
					});
				if (returnPermissionError || !msg.channel.guild.me.permissions.has('manageRoles'))
					return msg.embedMessage(__('role_couldnt_change_description')).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['role']);
					});
				if (returnPositionError)
					return msg.embedMessage(__('role_position_higher_description', returnPositionError)).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['role']);
					});
				myRoles.forEach((role) => {
					if (role.type === '+') {
						cache.roleChanges.set(`${target.id}-${role.id}`, {
							user: msg.author,
							reason: `By: ${msg.author.username}`,
						});
						target.addRole(role.id, `By: ${msg.author.username}`);
					}
					if (role.type === '-') {
						cache.roleChanges.set(`${target.id}-${role.id}`, {
							user: msg.author,
							reason: `Role command By: ${msg.author.username}`,
						});
						target.removeRole(role.id, `By: ${msg.author.username}`);
					}
				});
				protection.commandLimit(result, 'role', msg);
				return msg
					.embedMessage(
						__('role_changed_description', target.username, myRoles.map((r) => r.type + r.name).join('**, **')),
						'success',
					)
					.then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['role']);
					});
			} else if (args[1] === 'all' || args[1] === 'bots' || args[1] === 'humans') {
				if (!msg.member.permissions.has('administrator'))
					return msg.embedMessage(__('role_must_have_permission_description')).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['role']);
					});

				let requestedRole = args.includes('give')
					? `+${args[args.length - 1]}`
					: args.includes('remove')
						? `-${args[args.length - 1]}`
						: args.splice(2).join(' ');
				if (!requestedRole)
					return msg.embedMessage(__('role_specify_name_description')).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['role']);
					});
				let rtype = '+';
				if (requestedRole.startsWith('+')) {
					requestedRole = requestedRole.substring(1);
				} else if (requestedRole.startsWith('-')) {
					rtype = '-';
					requestedRole = requestedRole.substring(1);
				}
				let role = msg.channel.guild.roles.find((role) => {
					if (role.id === msg.channel.guild.id) return false;
					if (role.id === requestedRole) return true;
					return role.name.toLowerCase().startsWith(requestedRole.toLowerCase());
				});
				if (role) {
					if (msg.channel.guild.memberCount > msg.channel.guild.members.size) {
						await msg.channel.guild.fetchAllMembers();
						logger.info('[FETCH ALL MEMBERS] #role command', msg.channel.guild.id);
					}

					if (msg.channel.guild.me.position >= role.position && msg.channel.guild.me.permissions.has('manageRoles')) {
						if (msg.member.position <= role.position)
							return msg.embedMessage(__('role_position_higher_description', role.name)).then((newMsg) => {
								AutoDelete.register(msg, newMsg, result.commands['role']);
							});
						let members = msg.channel.guild.members.filter((member) => {
							if (args[1] === 'bots' && !member.bot) return false;
							if (args[1] === 'humans' && member.bot) return false;
							if (rtype == '+' && !member.roles.includes(role.id)) return true;
							else if (rtype == '-' && member.roles.includes(role.id)) return true;
							else return false;
						});
						msg.embedMessage(__('role_changing_for_description', members.length, rtype, role.name)).then((newMsg) => {
							AutoDelete.register(msg, newMsg, result.commands['role']);
						});
						for (const member of members) {
							await limiter.roleChange.key(msg.channel.guild.id).schedule({ expiration: 120 * 1000 }, () => {
								if (!msg.channel.guild.roles.has(role.id) || !msg.channel.guild.me.permissions.has('manageRoles'))
									return;
								if (rtype == '+') {
									if (!msg.channel.guild.members.get(member.id).roles.includes(role.id)) {
										cache.roleChanges.set(`${member.id}-${role.id}`, {
											user: msg.author,
											reason: `Role command`,
										});
										member
											.addRole(role.id, `By: ${msg.author.username}`)
											.catch((err) => console.warn(err));
									}
								}
								if (rtype == '-') {
									if (msg.channel.guild.members.get(member.id).roles.includes(role.id)) {
										cache.roleChanges.set(`${member.id}-${role.id}`, {
											user: msg.author,
											reason: `Role command`,
										});
										member
											.removeRole(role.id, `By: ${msg.author.username}`)
											.catch((err) => console.warn(err));
									}
								}
							});
						}
						return;
					} else {
						return msg.embedMessage(__('role_couldnt_change_description')).then((newMsg) => {
							AutoDelete.register(msg, newMsg, result.commands['role']);
						});
					}
				} else {
					return msg.embedMessage(__('role_cant_find_2_description', requestedRole)).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['role']);
					});
				}
			}
		}
		return msg.embedMessage(__('cant_find_member')).then((newMsg) => {
			AutoDelete.register(msg, newMsg, result.commands['role']);
		});
	}
};
