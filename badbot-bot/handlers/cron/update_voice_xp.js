const schedule = require('node-schedule');
const bot = require('../../base/bot');
const {redis} = require('../../base/redis');
const { TTL } = require('../../base/redis_utils');
const { default: getGuildSettings } = require('../../shared_functions');
const { checkGuildPremiumStatus } = require('../../assets/premium_check');
module.exports = async () => {
	const randomSecond = Math.floor(Math.random() * 60);
	const cronExpression = `${randomSecond} */5 * * * *`;
    schedule.scheduleJob(cronExpression, function () {
    let guilds = bot.guilds.filter(g => g.channels.some(c => c.voiceMembers  && c.voiceMembers.size > 0 && c.voiceMembers.some(m => !m.bot)));
    guilds.forEach(async (g) => {
        let result = await getGuildSettings(g.id);
        if (result.botnumber !== global.botnumber || result.blacklist) return;

        // Voice XP is premium-only
        const premiumStatus = await checkGuildPremiumStatus(g.id);
        if (!premiumStatus.allowed) return;

        g.channels.filter(c => c.voiceMembers  && c.voiceMembers.size > 0).forEach(channel => {

                    channel.voiceMembers.filter(m => !m.bot).forEach(async(member) => {

                        if(!(result.leveling && result.leveling.no_xp_channels && result.leveling.no_xp_channels.includes(channel.id)) && !(result.leveling && result.leveling.no_xp_roles && result.leveling.no_xp_roles.some(r => member.roles.includes(r)))) {
                            try {
                                // Use pipeline for efficiency with TTL on day/week/month keys
                                const pipeline = redis.pipeline();
                                // All-time voice XP (permanent, no TTL)
                                pipeline.zincrby(`members_voice_xp_${g.id}`, 10, member.id);
                                // Day/week/month voice XP with TTL (auto-expire)
                                pipeline.zincrby(`members_voice_xp_day_${g.id}`, 10, member.id);
                                pipeline.expire(`members_voice_xp_day_${g.id}`, TTL.DAY, 'NX');
                                pipeline.zincrby(`members_voice_xp_week_${g.id}`, 10, member.id);
                                pipeline.expire(`members_voice_xp_week_${g.id}`, TTL.WEEK, 'NX');
                                pipeline.zincrby(`members_voice_xp_month_${g.id}`, 10, member.id);
                                pipeline.expire(`members_voice_xp_month_${g.id}`, TTL.MONTH, 'NX');
                                await pipeline.exec();
                            } catch (err) {
                                console.warn("[ERROR VOICE XP REGISTER]", err.toString());
                            }
                        }

                    });


            })



    });
    });
}