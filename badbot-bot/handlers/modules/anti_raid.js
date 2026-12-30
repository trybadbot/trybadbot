const AntiRaid = new Map();
const moment = require("moment");
const bot = require('../../base/bot');
const cache = require("../../base/cache");
const { database } = require("../../base/prisma");
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();
const ended = async (guild, anti_raid) => {
	if(!AntiRaid.has(guild.id)) return;
	let Anti = AntiRaid.get(guild.id);
	if(Anti.started) {
		// send ended message
		if(guild.channels.has(anti_raid.message.channel)) {
			try {
				await guild.channels.get(anti_raid.message.channel).createMessage(
					anti_raid.message.end
						.replace("[usersNames]", [...Anti.members.values()].map(m => m.username).join(", "))
						.replace("[users]", [...Anti.members.values()].map(m => m.mention).join(", "))
						.replace("[userCount]", Anti.members.size)
						.replace("[usersCount]", Anti.members.size)

				);
			} catch(err) {
				logger.error("message couldn't sent");
				logger.error(err);
			}
		}
	}
	// delete guild map
	AntiRaid.delete(guild.id);
};
const takeAction = async (member,anti_raid) => {
	member.reason = "Anti-Raid";
	let time = moment().add(parseInt(anti_raid.actionOptions.duration.number), anti_raid.actionOptions.duration.type);
	if(anti_raid.action) {
		try {
			if(anti_raid.action === "ban") await member.ban(7,`Anti-Raid ENDS ON: ${time.format('YYYY-MM-DD HH:mm')}`);
			if(anti_raid.action === "mute") {
				let mutedRole = member.guild.roles.find(r => r.name === "Muted");
				if (mutedRole) {
					cache.roleChanges.set(`${member.id}-${mutedRole.id}`, { user: bot.user, reason: `Anti-Raid ENDS ON: ${time.format('YYYY-MM-DD HH:mm')}`});
					await member.addRole(mutedRole.id, `Anti-Raid ENDS ON: ${time.format('YYYY-MM-DD HH:mm')}`);
				}
			}
		} catch (err) {
			logger.err('action error');
			logger.err(err);
		}

		if(["ban", "mute"].includes(anti_raid.action)) await database.actions.upsert({
			where: { action_member_guild: {"action": anti_raid.action,"member": member.id,"guild": member.guild.id} },
			update: {
				time: time.toDate(), reason: "Anti-Raid","botnumber": global.botnumber, by: bot.user.id
			},
			create: {
				"action": anti_raid.action,"member": member.id,"guild": member.guild.id,
				time: time.toDate(), reason: "Anti-Raid","botnumber": global.botnumber, by: bot.user.id
			}}
		);
	}
	return true;
};
module.exports = async (guild, member, {modules, anti_raid}) => {
	if(global.botnumber === 1) return;
	if (typeof modules.anti_raid === "undefined" || modules.anti_raid !== true) return;
	if(!anti_raid || !anti_raid.list) return;

	if(anti_raid.account_age.includes("_")) {
		let a = anti_raid.account_age.split("_");
		if(moment(member.createdAt).isBefore(moment().subtract(parseInt(a[0]), a[1]))) return;
	}

	if(!anti_raid.list.timeToAct) {
		anti_raid.list.timeToAct = 5;
		anti_raid.list.length = 15;
	}

	if(typeof anti_raid.list.length !== "number") anti_raid.list.length = parseInt(anti_raid.list.length);
	if(typeof anti_raid.list.timeToAct !== "number") anti_raid.list.timeToAct = parseInt(anti_raid.list.timeToAct);

	if(anti_raid.list.length < 10) anti_raid.list.length = 10;

	if(!AntiRaid.has(guild.id)) {
		AntiRaid.set(guild.id, {
			started: false,
			previousAction: false,
			members: new Map([[member.id, member]]),
			end: setTimeout(() => ended(guild, anti_raid), moment().add(anti_raid.list.timeToAct, "seconds").diff())
		});
	} else {
		let Anti = AntiRaid.get(guild.id);
		Anti.members.set(member.id, member);
		if(Anti.members.size > anti_raid.list.length) {

			// send start message
			if(!Anti.started && guild.channels.has(anti_raid.message.channel)) {
				logger.info("[ANTI_RAID] Sending start message ....");
				try {
					await guild.channels.get(anti_raid.message.channel).createMessage(anti_raid.message.start);
				} catch(err) {
					logger.error("message coudn't sent");
					logger.error(err);
				}
			}
			Anti.started = true;
			// take action on this user
			await takeAction(member,anti_raid);
			// take action on previous users
			if(!Anti.previousAction) {
				Anti.previousAction = true;
				Anti.members.forEach(m => takeAction(m,anti_raid));
			}
			clearTimeout(Anti.end);
			Anti.end = setTimeout(() => ended(guild, anti_raid), 15000);
		}

	}

};
module.exports.list = AntiRaid;
