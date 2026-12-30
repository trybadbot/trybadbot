import { GuildResult } from "../../types/guild_result";
import checkAllow from "../../assets/command_allow";
import getTargetMember from "../../assets/get_target_member";
import warnTheUser from "../../assets/user_warn";
import AutoDelete from "../../assets/auto_delete";
import bot from "../../base/bot";
import { database } from "../../base/prisma";
import Logger from '@ayanaware/logger';

const logger = Logger.get();

const awaiting = {};

export default async function warnCommand(msg: any, result: GuildResult , __: Function){

	if (checkAllow(msg, result, "kickMembers", "warn", result.moderation.roles, "mod")) {
		let command = result.commands["warn"] || {};

		if (!msg.args[1]) return require("../utility/help")(msg, result, __, "warn");
		if (msg.args[1]) {
			let target = await getTargetMember(bot, msg, true);
			if (target) {
				if (target.position >= msg.member.position)
					return msg.reply(__("warn_cant_description", target.username)).then((newMsg: any) => {
						AutoDelete.register(msg, newMsg, result.commands["warn"]);
					});

				let reason = [...msg.args].splice(2).join(" ");
				if (reason) {
					await warnTheUser(__, reason, msg.channel.guild, target.user, msg.author.id);
					return msg.reply({content: __("user_warn_warned", target.user.username), components: []}).catch((err: any) => logger.error(err));

				} else {
					if (command.reasons && command.reasons.length > 0) {
						msg.reply({content:__("warn_select_description"),
							components: [
								{type: 1, components: [
									{
										"type": 3,
										"custom_id": "warn",
										"options":[
											...command.reasons.map((element: any,index: number) => ({
												label: element.length > 100 ? String(element).substring(0, 97).concat("...") : element,
												value: index,
											})).slice(0, 25),
										],
										"placeholder": __("choose_reason"),
										"min_values": 1,
										"max_values": 1
									}
								]},
								{type: 1, components: [{
									"type": 2,
									"label": __("reason_cancel"),
									"style": 2,
									"custom_id": "warn_reason_cancel"
								}]}
							]})
							.then((newMsg: any) => {
								awaiting[msg.author.id + msg.channel.id] = { target, newMsg, msg };
							});
						return false;
					}
				}
				return msg.reply(__("warn_specify_description")).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands["warn"]);
				});
			} else {
				return msg.embedMessage(__("cant_find_member_search_term", msg.author.username, msg.args[1]));
			}
		}
		return msg.embedMessage(__("cant_find_member")).then((newMsg: any) => {
			AutoDelete.register(msg, newMsg, result.commands["warn"]);
		});
	}

	if (checkAllow(msg, result, "kickMembers", "removewarn", result.moderation.roles, "mod")) {
		if(msg.args.length > 2 || msg.args.length === 1) return require("../utility/help")(msg, result, __, "removewarn");
		
		const guildId = msg.channel.guild.id;
		const arg = msg.args[1];

		// Handle "all" - remove all warnings in the guild
		if(arg === "all") {
			let deleted = await database.warnings.deleteMany({ where: { guild: guildId } });
			if (deleted.count > 0) {
				return msg.reply(__("warn_been_removed_description", deleted.count)).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands["removewarn"]);
				});
			} else {
				return msg.reply(__("warn_cant_warning_description")).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands["removewarn"]);
				});
			}
		}

		// Check if argument is a user (remove all warnings for that user)
		let target = await bot.getUser(arg);
		if (target) {
			let deleted = await database.warnings.deleteMany({ where: { guild: guildId, member: target.id } });
			if (deleted.count > 0) {
				return msg.reply(__("warn_been_removed_description", deleted.count)).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands["removewarn"]);
				});
			} else {
				return msg.reply(__("warn_cant_warning_description")).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands["removewarn"]);
				});
			}
		}

		// Argument is a warning number - find and delete single warning by custom_id
		const warnNumber = Number(arg);
		if (!isNaN(warnNumber)) {
			// Find the specific warning first to get its unique id
			// Order by id ascending to consistently select the oldest if duplicates exist
			const warning = await database.warnings.findFirst({
				where: { guild: guildId, custom_id: warnNumber },
				orderBy: { id: 'asc' },
				select: { id: true }
			});

			if (warning) {
				// Delete by unique primary key to ensure only one record is removed
				await database.warnings.delete({ where: { id: warning.id } });
				return msg.reply(__("warn_been_removed_description", 1)).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands["removewarn"]);
				});
			} else {
				return msg.reply(__("warn_cant_warning_description")).then((newMsg: any) => {
					AutoDelete.register(msg, newMsg, result.commands["removewarn"]);
				});
			}
		}

		return msg.reply(__("warn_specify_number_description")).then((newMsg: any) => {
			AutoDelete.register(msg, newMsg, result.commands["removewarn"]);
		});
	}
};

export function wait (__: any, member: any, channel_id: string, data: any, result: GuildResult){
	if (awaiting[member.id + channel_id]) {
		let awaited = awaiting[member.id + channel_id];
		delete awaiting[member.id + channel_id];
		if (data.custom_id === "warn_reason_cancel") {
			awaited.newMsg.delete();
			return;
		}
		let foundReason = result.commands["warn"].reasons.find((_element: any, index: number) => String(index) === String(data.values[0]));
		if (foundReason) {
			warnTheUser(__, foundReason, member.guild, awaited.target.user, member.id);
			awaited.newMsg.edit({content: __("user_warn_warned", awaited.target.username), components: []}).catch((err: any) => logger.error(err));
		}
	}
};
