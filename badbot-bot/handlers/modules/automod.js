const onlyEmoji = require('emoji-aware').onlyEmoji;
const getUrls = require('get-urls');
let spamMembers = {};
let lastMessages = {};
const schedule = require('node-schedule');
const { database } = require('../../base/prisma');
const bot = require('../../base/bot');
const moment = require('moment');
const warnTheUser = require('../../assets/user_warn');
const getMutedRole = require('../../assets/get_mute_role');
const limiter = require('../../base/limiter');
const { Logger } = require('@ayanaware/logger');
const { redis } = require('../../base/redis_cache');
const logger = Logger.get();

const matchholeString = (str,search) => (str === search || str.includes(` ${search} `) || str.startsWith(`${search} `) || str.endsWith(` ${search}`));
const notIgnoredFilter = (msg,filter) => {
	if (msg.channel.guild.ownerID === msg.author.id) return false;
	if (!filter) return false;
	if (typeof filter.action === "undefined") return false;
	if (filter.action.length < 1) return false;
	if (filter.disabledChannels && filter.disabledChannels.includes(msg.channel.id)) return false;
	if (filter.disabledRoles && filter.disabledRoles.some(role => msg.member.roles.includes(role))) return false;
	// undefined defaults to true
	if (filter.enabled === false) return false;
	return true;
};

const takeAction = async (__,msg,filter,filterName,reason) => {
	if (filter.action.includes("delete")) {
		msg.reason = reason;
		if(msg.channel.messages.has(msg.id) && !msg.deleted) {
			limiter.deleteMessage.key(msg.channel.guild.id).schedule({expiration: 120 * 1000},() => msg.delete(msg.reason)).catch(err => logger.error(`AutoMod delete message error ${err.toString()}`));
		}
	}

	if (filter.action.includes("warn")) {
		await warnTheUser(__, reason, msg.channel.guild, msg.author, "282859044593598464");
	}

	await database.violations.create({
		data: {
		  user: msg.author.id,
		  guild: msg.channel.guild.id,
		  filter: filterName,
		  time: new Date()
		}
	  });

	if (filter.action.includes("mute")) {
		let muteCount = filter.muteCount || 3;
		let resetMuteTime = filter.resetMuteTime || 1;
		let resetMuteTimeString = filter.resetMuteTimeString || "days";
		let muteTime = filter.muteTime || 5;
		let muteTimeString = filter.muteTimeString || "hours";
		let fetch = await database.violations.findMany({
			where: {
			  user: msg.author.id,
			  guild: msg.channel.guild.id,
			  filter: filterName
			}
		  });
		let count = fetch.filter(v => v.time >= moment().subtract(resetMuteTime, resetMuteTimeString).toDate()).length;
		if (count === 0) count = 1;
		if (count >= muteCount) {
			if (!msg.channel.guild.me.permissions.has("manageRoles")) return;
			let muteFinalTime = moment().add(muteTime, muteTimeString);
			let mutedRole = await getMutedRole(msg.channel.guild);
			msg.channel.guild.addMemberRole(msg.member.id, mutedRole.id, `By: ${msg.author.username}, REASON: ${reason || "null"} ENDS ON: ${moment(muteFinalTime).format('YYYY-MM-DD HH:mm')}`);
			const redisKey = `action:mute:${msg.channel.guild.id}:${msg.author.id}`;
			const result = await database.actions.upsert({
				where: {
					action_member_guild: {
						action: "mute",
						member: msg.author.id,
						guild: msg.channel.guild.id
					}
				},
				update: {
					time: muteFinalTime.toDate(),
					reason,
					botnumber: global.botnumber,
					by: bot.user.id
				},
				create: {
					action: "mute",
					member: msg.author.id,
					guild: msg.channel.guild.id,
					time: muteFinalTime.toDate(),
					reason,
					botnumber: global.botnumber,
					by: bot.user.id
				}
			});
			await redis.set(redisKey, JSON.stringify(result), 'EX', 60 * 15);

			await database.violations.deleteMany({
				where: {
				  user: msg.author.id,
				  guild: msg.channel.guild.id,
				  filter: filterName
				},
			  });
		}
	}
};

schedule.scheduleJob('0 0 * * *', function() {
	lastMessages = {};
	spamMembers = {};
});

const deleteAndCreateOne = (msg) => {
	if(lastMessages[msg.author.id+msg.channel.id+"timeout"]) {
		clearTimeout(lastMessages[msg.author.id+msg.channel.id+"timeout"]);
		delete lastMessages[msg.author.id+msg.channel.id+"timeout"];
	}
	lastMessages[msg.author.id+msg.channel.id] = msg.content;
	lastMessages[msg.author.id+msg.channel.id+"timeout"] = setTimeout(function(){
		delete lastMessages[msg.author.id+msg.channel.id];
		delete lastMessages[msg.author.id+msg.channel.id+"timeout"];
	}, 60000);
};

module.exports = async function (__, msg, guildSettings, bot) {

	if(guildSettings.modules.auto_mod || typeof guildSettings.modules.auto_mod == "undefined") {
		if(!guildSettings.auto_mod) return;
		if(!msg.member) return; // may have issue. 10k was undifend
		if(msg.channel.type === 0 && !msg.channel.permissionsOf(bot.user.id).has("manageMessages")) return; // TO FIX 4K MESSAGE PERMISSION
		if(msg.member.permissions && msg.member.permissions.has("administrator")) return;
		if(guildSettings.auto_mod.igonredChannels && guildSettings.auto_mod.igonredChannels.includes(msg.channel.id)) return;
		if(guildSettings.auto_mod.igonredRoles && guildSettings.auto_mod.igonredRoles.some(role => msg.member.roles.includes(role))) return;

		if(guildSettings.auto_mod.imagesOnly && guildSettings.auto_mod.imagesOnly.includes(msg.channel.id) && msg.attachments.length < 1) {
			msg.reason = "Image Only Channel";
			if(!msg.channel.rateLimitPerUser) msg.channel.edit({rateLimitPerUser: 5}, msg.reason);
			if(msg.channel.messages.has(msg.id) && !msg.deleted) msg.delete(msg.reason);
			return;
		}
		if(guildSettings.auto_mod.youtubeOnly && guildSettings.auto_mod.youtubeOnly.includes(msg.channel.id) && !msg.content.includes("youtu.be")  && !msg.content.includes("youtube")) {
			msg.reason = "YouTube Only Channel";
			if(!msg.channel.rateLimitPerUser) msg.channel.edit({rateLimitPerUser: 5}, msg.reason);
			if(msg.channel.messages.has(msg.id) && !msg.deleted) msg.delete(msg.reason);
			return;
		}

		if(notIgnoredFilter(msg,guildSettings.auto_mod.spam)) {
			if(spamMembers[msg.author.id+msg.channel.id]) {
				if(spamMembers[msg.author.id+msg.channel.id] > 4) {
					return takeAction(__,msg, guildSettings.auto_mod.spam, "spam", "SPAM");
				}
				spamMembers[msg.author.id+msg.channel.id]++;
			} else {
				spamMembers[msg.author.id+msg.channel.id] = 1;
				setTimeout(function(){
					delete spamMembers[msg.author.id+msg.channel.id];
				}, 5000);

			}

		}
		if(notIgnoredFilter(msg,guildSettings.auto_mod.caps)) {
			let caps = msg.content.match(/[A-Z]+/);
			if (caps && caps[0] && caps[0].length > 7) {
				if ((( Number(caps[0].length) * 100) / Number(msg.content.match(/[a-zA-Z]+/)[0].length)) > 70) {


					return takeAction(__,msg, guildSettings.auto_mod.caps, "caps", "CAPS");

				}

			}

		}

		if(notIgnoredFilter(msg,guildSettings.auto_mod.badwords) && typeof guildSettings.auto_mod.badwords.words !== "undefined") {
			if(guildSettings.auto_mod.badwords.words.filter(word => word && word.length > 1).some(word => (guildSettings.auto_mod.badwords.matchString ? matchholeString(msg.cleanContent.replace(/[&\/\\#,+()$~%.'":*?<>{}`]/g, '').toLowerCase(),word.toLowerCase()) : msg.cleanContent.replace(/[&\/\\#,+()$~%.'":*?<>{}`]/g, '').toLowerCase().includes(word.toLowerCase())))) {

				return takeAction(__,msg, guildSettings.auto_mod.badwords, "badwords", "BAD WORDS");
			}

		}

		if(notIgnoredFilter(msg,guildSettings.auto_mod.invites)) {
			if(msg.cleanContent.replace(/\\/g, '/').toLowerCase().includes("discord.gg/") || msg.cleanContent.toLowerCase().includes("discordapp.com/invite")  || msg.cleanContent.toLowerCase().includes("discord.com/invite")) {

				return takeAction(__,msg, guildSettings.auto_mod.invites, "invites", "DISCORD INVITES");
			}
		}

		if(notIgnoredFilter(msg,guildSettings.auto_mod.emoji)) {
			if(onlyEmoji(msg.content).length > 7) {

				return takeAction(__,msg, guildSettings.auto_mod.emoji, "emoji", "EMOJI SPAM");

			}
		}

		if(notIgnoredFilter(msg,guildSettings.auto_mod.duplicated)) {
			if(/(.+?)\1{7,}/.test(msg.content)) {

				return takeAction(__,msg, guildSettings.auto_mod.duplicated, "duplicated", "Duplicated text");

			}
		}

		if(notIgnoredFilter(msg,guildSettings.auto_mod.mention)) {
			const mentionCount = (msg.content.match(/<@!?\d+>/g) || []).length;
			if(mentionCount >= (guildSettings.auto_mod?.mention?.maxMentions || 5)) {

				return takeAction(__,msg, guildSettings.auto_mod.mention, "mention", "MENTIONS SPAM");

			}
		}
		if(notIgnoredFilter(msg,guildSettings.auto_mod.repeated) && global.botnumber > 2) {
			if(lastMessages[msg.author.id+msg.channel.id] === msg.content) {

				return takeAction(__,msg, guildSettings.auto_mod.repeated, "repeated", "Repeated message");

			}
			deleteAndCreateOne(msg);
		}

		if(notIgnoredFilter(msg,guildSettings.auto_mod.links)) {
			let urlsArray = [...getUrls(msg.content.toLowerCase())];
			if (urlsArray.length > 0 && urlsArray.filter(url => {
				if (!url) return false;
				if (url.includes("discord.gg") || url.includes("probot.io") || url.includes("discordapp.com") || url.includes("discord.com")) return false;
				if (guildSettings.auto_mod.links.blacklist && guildSettings.auto_mod.links.blacklist.length > 0) return guildSettings.auto_mod.links.blacklist.some(black => black && url.includes(black.toLowerCase()));
				if (guildSettings.auto_mod.links.whitelist && guildSettings.auto_mod.links.whitelist.length > 0) return !guildSettings.auto_mod.links.whitelist.some(black => black && url.includes(black.toLowerCase()));
				return true;
			}).length > 0) {

				return takeAction(__,msg, guildSettings.auto_mod.links, "links", "LINKS");

			}
		}
	}
};