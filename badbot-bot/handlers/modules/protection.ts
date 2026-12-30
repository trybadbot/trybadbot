import Logger from '@ayanaware/logger';
import {Client, Guild, Member, Message, Role, TextChannel} from 'eris';
import schedule from 'node-schedule';
import {generateString} from '../../assets/utils';
import bot from '../../base/bot';
import {database} from '../../base/prisma';
import {GuildResult} from './../../types/guild_result.d';

const logger = Logger.get();

let protectionRate = {};
let backups = {};

schedule.scheduleJob('0 0 * * *', function () {
	protectionRate = {};
});
const Protection = {
	delete: async (__: any, msg: Message<TextChannel>) => {
		if (msg.author.id !== msg.channel.guild.ownerID) return;
		if (msg.content !== `${msg.prefix}deletebackup`) return;
		if (global.botnumber == 1) return;
		if (!backups[msg.channel.guild.id]) return msg.reply(__('protection_no_backup_to_delete'));
		delete backups[msg.channel.guild.id];
		return msg.reply(__('protection_backup_deleted'));

	},
	restore: async (__: any, msg: Message<TextChannel>) => {
		if (msg.author.id !== msg.channel.guild.ownerID) return;
		if (global.botnumber === 1) return;
		if (msg.args[0] !== `${msg.prefix}restore`) return;
		if (!msg.args[1]) return msg.reply(__('protection_insert_backup_id'));
		const doc = await database.cloudBackups.findUnique({
			where: {
				id: msg.args[1]
			}
		})
		if (!doc || doc.guild !== msg.channel.guild.id) {
			return msg.reply(__('protection_backup_id_invalid'));
		}
		const values = [];
		for (const r of (doc.data as any).filter((r: any) => msg.channel.guild.roles.has(r.id))) {
			const role = msg.channel.guild.roles.get(r.id);
			try {
				const updatedrole = await role?.edit({permissions: r.permissions}, 'Protection backup restore');
				values.push(__('protection_restored', updatedrole?.name));
			} catch (err: any) {
				if (!err.message) err.message = err.toString();
				values.push(`:x: **${role?.name}** : ${err.message}`);
			}
		}
		await msg.reply(values.join('\n'));
		delete backups[msg.channel.guild.id];
		return;
	},
	removeAdminRolesFromMember: async (__: any, member: Member, reason: string): Promise<void> => {
		const toRemove = member.guild.roles.filter(
			(role: Role) =>
				member.roles.length > 0 &&
				member.roles.includes(role.id) &&
				(role.permissions.has('kickMembers') ||
					role.permissions.has('banMembers') ||
					role.permissions.has('administrator') ||
					role.permissions.has('manageChannels') ||
					role.permissions.has('manageGuild') ||
					role.permissions.has('manageRoles')),
		);
		const values: string[] = [];
		for (const r of toRemove) {
			try {
				if (r.managed) {
					await r.edit({permissions: 0n}, 'Protection');
					values.push(__('protection_permissions_removed', r.name));
				} else {
					await member.removeRole(r.id, 'VIP Protection');
					values.push(__('protection_removed_from_member', r.name));
				}
			} catch (err: any) {
				if (!err.message) err.message = err.toString();
				values.push(`:x: **${r.name}** : ${err.message}`);
			}
		}
		bot
			.getDMChannel(member.guild.ownerID)
			.then((ch: any) => {
				ch.createMessage({
					embed: {
						author: {
							name: member.guild.name || 'unknown',
							icon_url: member.guild.iconURL || 'https://cdn.discordapp.com/embed/avatars/0.png',
						},
						description: reason,
						fields: [
							{
								name: __('protection_action'),
								value: values.join('\n'),
							},
						],
					},
				}).catch((err: any) => logger.error(`PROTECTION OWNER MSG ERROR ${err.toString()}`));
			})
			.catch((err: any) => {
				logger.error(err.toString());
			});
	},
	removeAllAdministrative: async (__: any, content: any, guild: Guild, someRoles: string[] = []) => {
		if (global.botnumber === 1) return;
		let owner = await bot.getUser(guild.ownerID);
		let backupRoles = guild.roles.filter(
			(role: Role) =>
				guild.me.position > role.position &&
				(someRoles.length == 0 || (someRoles.length > 0 && someRoles.includes(role.id as never))) &&
				(role.permissions.has('kickMembers') ||
					role.permissions.has('banMembers') ||
					role.permissions.has('administrator') ||
					role.permissions.has('manageChannels') ||
					role.permissions.has('manageGuild') ||
					role.permissions.has('manageRoles')),
		);
		if (backupRoles.length === 0) return;

		let toBackUp = JSON.parse(
			JSON.stringify(backupRoles.map((r) => ({id: r.id, permissions: parseInt(r.permissions.allow.toString())}))),
		);

		const values: string[] = [];
		for (const r of backupRoles.filter((r) => guild.roles.has(r.id)).map((r) => guild.roles.get(r.id))) {

			if (!r) continue;
			try {
				const updatedrole = await r.edit({permissions: 0n}, 'Protection');
				values.push(`:white_check_mark: **${updatedrole.name}**`);
			} catch (err: any) {
				if (!err.message) err.message = err.toString();
				values.push(`:x: **${r.name}** : ${err.message}`);
			}
		}
		let myDate = new Date();
		owner.getDMChannel().then(async (ch: any) => {
			ch.createMessage({
				content,
				embed: {
					color: 12488697,
					timestamp: myDate.toISOString(),
					footer: {
						text: guild.name,
						icon_url: guild.iconURL || 'https://cdn.discordapp.com/embed/avatars/0.png',
					},
					title: __('protection_permissions_all_following'),
					description: values.join('\n'),
				},
			}).catch((err: any) => logger.error(`error VALUES ${err}`));

			const randomId = generateString(12);

			const created = await database.cloudBackups.create({
				data: {
					id: randomId,
					type: 'roles',
					guild: guild.id,
					data: toBackUp
				}
			});
			if (created) ch.createMessage({
				embed: {
					title: __('protection_backup_saved'),
					description: __('protection_restore_backup_use', randomId),
					color: 12856782,
					timestamp: myDate.toISOString(),
					footer: {
						text: guild.name,
						icon_url: guild.iconURL || 'https://cdn.discordapp.com/embed/avatars/0.png',
					},
				},
			});
		});
	},
	checkBotAdmins: async (__: any, bot_id: string, result: GuildResult, role: Role) => {
		if (global.botnumber == 1) return;
		if (typeof result.modules.protection != 'undefined' && !result.modules.protection) return;
		if (!result.protection) return;
		if (!result.protection.bot_given) return;
		if (
			!(
				role.permissions.has('kickMembers') ||
				role.permissions.has('banMembers') ||
				role.permissions.has('administrator') ||
				role.permissions.has('manageChannels') ||
				role.permissions.has('manageGuild') ||
				role.permissions.has('manageRoles')
			)
		)
			return;
		let myFi = role.guild.members.filter(
			(member: Member) =>
				member.bot &&
				member.roles.includes(role.id) &&
				((result.protection.whitelist_bots && !result.protection.whitelist_bots.includes(member.id)) ||
					!result.protection.whitelist_bots) &&
				member.id != bot_id,
		);
		if (myFi.length > 0) {
			let comment = __('protection_from_bots', role.name, myFi.map((m) => `<@!${m.id}>`).join(', '));
			if (result.protection.bot_given == 'permissions_all') {
				await Protection.removeAllAdministrative(__, comment, role.guild);
			}
			for (const member of myFi) {

				if (result.protection.bot_given == 'remove_admin_bot') {
					await Protection.removeAdminRolesFromMember(__, member, comment);
				}
				if (result.protection.bot_given == 'kick') {
					await member.kick('Protection from bots');
				}
			}
		}
	},
	commandCheckLimit: (__: any, result: GuildResult, command: string, msg: any) => {
		if (global.botnumber == 1) return false;
		if (typeof result.modules.protection != 'undefined' && !result.modules.protection) return false;
		if (!result.protection || !result.protection.roles) return false;
		if (Object.entries(result.protection).length === 0 && result.protection.constructor === Object) return false;

		let theLimit =
			result.protection.roles[msg.channel.guild.id] &&
			result.protection.roles[msg.channel.guild.id][command + '_command']
				? Number(result.protection.roles[msg.channel.guild.id][command + '_command'])
				: 0;
		for (const role of msg.member.roles) {

			if (result.protection.roles[role] && Number(result.protection.roles[role][command + '_command']) > theLimit) {
				theLimit = Number(result.protection.roles[role][command + '_command']);
			}
		}
		if (theLimit !== 0 && protectionRate[command + msg.channel.guild.id + msg.member.id] >= theLimit) {
			msg.reply(__('protection_limit_exceeded', command));
			return true;
		} else {
			return false;
		}
	},
	role_command_protection: (result: GuildResult, msg: any, role_id: string) => {
		if (global.botnumber == 1) return false;
		if (typeof result.modules.protection != 'undefined' && !result.modules.protection) return false;
		if (!result.protection) return false;
		if (Object.entries(result.protection).length === 0 && result.protection.constructor === Object) return false;
		if (msg.member.permissions.has('manageRoles') && msg.channel.guild.id !== '224308865427046402') return false;
		let high = -1;
		let my = false;
		let userRoles = [...msg.member.roles, msg.channel.guild.id];
		for (let i = 0, len = userRoles.length; i < len; i++) {

			let role = msg.channel.guild.roles.get(userRoles[i]);
			if (role.position > high && result.protection.roles[role.id]) {
				high = role.position;
				if (
					result.protection.roles[role.id].role_command_roles &&
					result.protection.roles[role.id].role_command_roles.length > 0
				) {
					if (result.protection.roles[role.id].role_command_status == 'enable') {
						my = !result.protection.roles[role.id].role_command_roles.includes(role_id);
					} else {
						my = result.protection.roles[role.id].role_command_roles.includes(role_id);
					}
				} else {
					my = false;
				}
			}
		}
		return my;
	},
	commandLimit: async (result: GuildResult, command: string, msg: any) => {
		if (global.botnumber == 1) return;
		if (typeof result.modules.protection != 'undefined' && !result.modules.protection) return;
		if (!result.protection) return;
		protectionRate[command + msg.channel.guild.id + msg.member.id] = protectionRate[
		command + msg.channel.guild.id + msg.member.id
			]
			? protectionRate[command + msg.channel.guild.id + msg.member.id] + 1
			: 1;
	},
	limit: async (__: any, bot: Client, result: GuildResult, name: string, guild: Guild, targetadmin: string) => {
		if (global.botnumber == 1) return;
		if (bot.user.id === targetadmin || guild.ownerID === targetadmin) return;
		if (typeof result.modules.protection != 'undefined' && !result.modules.protection) return;
		if (!result.protection) return;
		if (!result.protection.roles) return;
		let member = await guild.getMember?.(targetadmin);
		let theLimit = {
			limit: Number(result.protection.roles[guild.id][name + '_limit']),
			action: result.protection.roles[guild.id][name + '_action'],
		};
		for (const role of member!.roles) {

			if (result.protection.roles[role] && Number(result.protection.roles[role][name + '_limit']) > theLimit.limit) {
				theLimit = {
					limit: Number(result.protection.roles[role][name + '_limit']),
					action: result.protection.roles[role][name + '_action'],
				};
			}
		}
		protectionRate[name + guild.id + targetadmin] = protectionRate[name + guild.id + targetadmin]
			? protectionRate[name + guild.id + targetadmin] + 1
			: 1;
		if (protectionRate[name + guild.id + targetadmin] > theLimit.limit) {
			let comment = __('protection_limit_name', member!.mention, name);
			if (theLimit.action == 'permissions_all') {
				await Protection.removeAllAdministrative(__, comment, guild);
			}
			if (theLimit.action == 'permissions_user') {
				await Protection.removeAllAdministrative(__, comment, guild, member!.roles);
			}
			if (theLimit.action == 'remove_roles') {
				await Protection.removeAdminRolesFromMember(__, member!, comment);
			}
			delete protectionRate[name + guild.id + targetadmin];
		}
	},
	resetLimits: (guild: Guild, targetadmin: string) => {
		Object.keys(protectionRate).forEach((key) => {
			if (key.endsWith(guild.id + targetadmin)) {
				delete protectionRate[key];
			}
		});
		return true;
	},
};
export default Protection
module.exports = Protection;