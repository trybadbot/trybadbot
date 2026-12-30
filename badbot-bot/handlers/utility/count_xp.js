let registerxp = [];
const { levels } = require('../../shared_functions');
const { redis } = require('../../base/redis');
const bot = require('../../base/bot');
const cache = require('../../base/cache');
const { canGive } = require('../../assets/functions');
const moment = require('moment');
const { default: databaseService } = require('../../services/database');
const { database } = require('../../base/prisma');
const { Logger } = require('@ayanaware/logger');
const { TTL } = require('../../base/redis_utils');
const { checkGuildPremiumStatus } = require('../../assets/premium_check');

const logger = Logger.get();

const getLevel = (score, division = 1) => {
	let level = 0;
	for (let x = 0, len = levels.length; x < len; x++) {
		let levelXp = levels[x] / division;
		if (score > levelXp) {
			level = x;
		}
	}
	return level;
};
module.exports = async (msg, result) => {
	if (msg.content.startsWith('#') || !isNaN(msg.content)) {
		return;
	}
	if (
		!registerxp[msg.author.id] &&
		!(
			!result.prefix &&
			!result.modules &&
			!result.commands &&
			!result.automod &&
			!result.leveling &&
			!result.welcome_2_settings
		)
	) {
		registerxp[msg.author.id] = 'yes';
		setTimeout(function () {
			delete registerxp[msg.author.id];
		}, 240000);
		if (msg.author.blacklist) return;

		let regXP = await redis.get(`register_xp_${msg.author.id}`);
		if (regXP) return;
		redis.set(`register_xp_${msg.author.id}`, 'true', 'EX', 240);

		let blacklist = await redis.get(`blacklist_${msg.author.id}`);
		if (blacklist) {
			if (!moment(blacklist).isValid() || moment(blacklist).add(3, 'months').isBefore()) {
				let user = await databaseService.users.get(msg.author.id, msg.author);
				if (!user.blacklist) return;
				if (user.blacklist_scores) {
					let max = Math.max(...user.blacklist_scores);
					await redis.zrem('users_text_xp', msg.author.id);
					await redis.zadd('users_text_xp', max, msg.author.id);
					user.blacklist_scores = user.blacklist_scores.filter((m) => m !== max);
				}
				await redis.unlink(`blacklist_${msg.author.id}`);

				databaseService.users.update(
					{ id: msg.author.id },
					{
						blacklist: 0,
						blacklist_scores: user.blacklist_scores,
						blacklists: { push: user.blacklist },
						lastModified: new Date()
					}
				)
					.then(() => {
						bot.executeWebhook(
							'693425176301273089',
							'wY4UDbpce2sz-JpEUJgFjs2Ygsceurr4MM6lHwjqFZtVzBDWE_VTTdCYOcaFDNN9upa9',
							{
								content: `${msg.author.username} (${msg.author.id}) has been unblacklisted by ${msg.channel.guild.me.mention}. :white_check_mark:  \n **Reason:** Time Ended`,
							},
						);
					});
			}
			return;
		}

		let score = Number((await redis.zscore('users_text_xp', msg.author.id)) || 0);
		let ping = Number((await redis.zscore('ping', msg.author.id)) || 0);
		if (ping > 2000) {
			msg.author.blacklist = true;
			redis.set(`blacklist_${msg.author.id}`, `${new Date()}`, 'EX', 259200);
			await databaseService.users.update(
				{ id: msg.author.id },
				{
					blacklist: 10,
					blacklist_scores: { push: score },
					lastModified: new Date()
				}
			);
			await redis.zrem('users_text_xp', msg.author.id);
			bot.executeWebhook('693425176301273089', 'wY4UDbpce2sz-JpEUJgFjs2Ygsceurr4MM6lHwjqFZtVzBDWE_VTTdCYOcaFDNN9upa9', {
				content: `${msg.author.username} (${msg.author.id}) has been blacklisted. \n **Reason:** Spamming`,
			});

			return;
		}
		await redis.zincrby('ping', 1, msg.author.id);

		let xp = Math.floor(Math.random() * 40) + 5; // xp to give , will be customizable in future

		// Global XP: only for users with active membership
		const membershipUser = await databaseService.users.get(msg.author.id, msg.author);
		if (membershipUser && membershipUser.membership_tier) {
			await redis.zincrby('users_text_xp', xp, msg.author.id);
		}

		// Server-level XP and leveling features are premium-only
		const premiumStatus = await checkGuildPremiumStatus(msg.channel.guild.id);
		if (!premiumStatus.allowed) return;

		let member_score = Number((await redis.zscore(`members_text_xp_${msg.channel.guild.id}`, msg.author.id)) || 0);
		let member_score_voice = Number(
			(await redis.zscore(`members_voice_xp_${msg.channel.guild.id}`, msg.author.id)) || 0,
		);

		// LEVELING UP MESSAGE || LEVELING REWARDS
		if (result.modules.leveling || typeof result.modules.leveling === 'undefined') {
			if (
				!(
					result.leveling &&
					result.leveling.no_xp_channels &&
					result.leveling.no_xp_channels.includes(msg.channel.id)
				) &&
				!(
					result.leveling &&
					result.leveling.no_xp_roles &&
					result.leveling.no_xp_roles.some((r) => msg.member.roles.includes(r))
				)
			) {
				let memberLevel = getLevel(member_score, 2);
				let memberVoiceLevel = getLevel(member_score_voice);
				if (result.leveling) {
					let newLevel = getLevel(member_score + xp, 2);
					let newVoiceLevel = getLevel(member_score_voice + xp);
					// text level up
					let oldRewarded; // this one used to stop mass level up messages
					if (newLevel > memberLevel) {
						oldRewarded = memberLevel === 0 && newLevel !== 1;
						memberLevel = newLevel;
						if (result.leveling.levelup_channel && !oldRewarded) {
							let levelUpChannel =
								result.leveling.levelup_channel === 'current'
									? msg.channel
									: msg.channel.guild.channels.get(result.leveling.levelup_channel);
							if (levelUpChannel && result.leveling.levelup_message)
								levelUpChannel.createMessage(
									result.leveling.levelup_message
										.replace(/\[user\]/g, msg.author.mention)
										.replace(/\[user.username\]/g, msg.author.username)
										.replace(/\[user.tag\]/g, `${msg.author.username}`)
										.replace(/\[level\]/g, `${memberLevel}`)
										.replace(/\[oldLevel\]/g, `${memberLevel - 1}`)
										.replace(/\[user.name\]/g, msg.author.username),
								);
						}
					}
					// voice level up
					if (newVoiceLevel > memberVoiceLevel) {
						memberVoiceLevel = newVoiceLevel;
					}
					// level rewards
					if (
						result.leveling.levelRewards &&
						result.leveling.levelRewards.length > 0 &&
						msg.channel.guild.me.permissions.has('manageRoles')
					) {
						let DMReward = async (role) => {
							let DM = await msg.author.getDMChannel();
							let myDate = new Date();
							DM.createMessage({
								embed: {
									author: {
										name: msg.channel.guild.name,
										icon_url: msg.channel.guild.iconURL || 'https://cdn.discordapp.com/embed/avatars/0.png',
									},
									title: `You got a new reward 🥳`,
									description: `✨ ${role.name}`,
									timestamp: myDate.toISOString(),
								},
							}).catch((err) => {
								logger.error('[level reward]');
								logger.error(err);
							});
						};

						let reward = (reward, index) => {
							let foundRole = msg.member.guild.roles.get(reward.role);
							if (!foundRole || !canGive(foundRole)) return;
							if (index === 0) {
								if (!msg.member.roles.includes(reward.role)) {
									cache.roleChanges.set(`${msg.member.id}-${reward.role}`, { user: msg.member.user });
									msg.member.addRole(reward.role, 'Level Reward').catch((err) => {
										console.warn(err);
									});
									if (reward.DM) DMReward(msg.channel.guild.roles.get(reward.role));
								}
							} else {
								if (msg.member.roles.includes(reward.role) && reward.removeWithHigher)
									msg.member.removeRole(reward.role, 'Level Reward').catch((err) => {
										console.warn(err);
									});
								if (!msg.member.roles.includes(reward.role) && !reward.removeWithHigher)
									msg.member.addRole(reward.role, 'Level Reward').catch((err) => {
										console.warn(err);
									});
							}
						};
						// check dub
						let dub = result.leveling.levelRewards.filter(
							(l) => l.role && result.leveling.levelRewards.filter((r) => r.role === l.role).length > 1,
						);
						// text ( blue )
						if (result.leveling.levelRewards.some((l) => l.textLevel > 0 && l.voiceLevel === 0)) {
							result.leveling.levelRewards
								.filter(
									(l) =>
										!dub.some((re) => re.role === l.role) &&
										l.textLevel <= memberLevel &&
										l.voiceLevel === 0 &&
										msg.channel.guild.roles.has(l.role),
								)
								.sort((a, b) => (a.textLevel < b.textLevel ? 1 : b.textLevel < a.textLevel ? -1 : 0))
								.forEach(reward);
						}
						// voice ( green )
						if (result.leveling.levelRewards.some((l) => l.textLevel === 0 && l.voiceLevel > 0)) {
							result.leveling.levelRewards
								.filter(
									(l) =>
										!dub.some((re) => re.role === l.role) &&
										l.textLevel === 0 &&
										l.voiceLevel <= memberVoiceLevel &&
										msg.channel.guild.roles.has(l.role),
								)
								.sort((a, b) => (a.voiceLevel < b.voiceLevel ? 1 : b.voiceLevel < a.voiceLevel ? -1 : 0))
								.forEach(reward);
						}
						// both ( pink )
						if (result.leveling.levelRewards.some((l) => l.textLevel > 0 && l.voiceLevel > 0)) {
							result.leveling.levelRewards
								.filter(
									(l) =>
										!dub.some((re) => re.role === l.role) &&
										l.textLevel > 0 &&
										l.voiceLevel > 0 &&
										l.voiceLevel <= memberVoiceLevel &&
										l.textLevel <= memberLevel &&
										msg.channel.guild.roles.has(l.role),
								)
								.map((r) => ({
									...r,
									mySort: r.voiceLevel + r.textLevel,
								}))
								.sort((a, b) => (a.mySort < b.mySort ? 1 : b.mySort < a.mySort ? -1 : 0))
								.forEach(reward);
						}
						// Role Poistion ( gold ).
						msg.channel.guild.roles
							.filter((role) =>
								dub.some((l) => l.role === role.id && l.voiceLevel <= memberVoiceLevel && l.textLevel <= memberLevel),
							)
							.sort((a, b) => (a.position < b.position ? 1 : b.position < a.position ? -1 : 0))
							.forEach((role, index) => {
								reward(
									dub.find((d) => d.role === role.id),
									index,
								);
							});
					}
				}

				// register member xp using pipeline for efficiency
				const guildId = msg.channel.guild.id;
				const memberId = msg.author.id;
				const pipeline = redis.pipeline();
				// All-time XP (permanent, no TTL)
				pipeline.zincrby(`members_text_xp_${guildId}`, xp, memberId);
				// Day/week/month XP with TTL (auto-expire)
				pipeline.zincrby(`members_text_xp_day_${guildId}`, xp, memberId);
				pipeline.expire(`members_text_xp_day_${guildId}`, TTL.DAY, 'NX');
				pipeline.zincrby(`members_text_xp_week_${guildId}`, xp, memberId);
				pipeline.expire(`members_text_xp_week_${guildId}`, TTL.WEEK, 'NX');
				pipeline.zincrby(`members_text_xp_month_${guildId}`, xp, memberId);
				pipeline.expire(`members_text_xp_month_${guildId}`, TTL.MONTH, 'NX');
				await pipeline.exec();
			}
		}
		// END LEVELING UP MESSAGE // LEVELING UP REWARDS
	}
};
