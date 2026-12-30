import bot from '../../base/bot';
import getGuildSettings from '../../shared_functions';
const redis = require('../../base/redis').redis;
import { setDailyStatsTTL } from '../../base/redis_utils';
import protection from '../modules/protection';
import locale from '../../assets/locale_bot/index';
import socket from '../../base/socket';
import { Guild, Member, Role } from 'eris';
import actionOnJoin from '../modules/actions_onjoin';
export const proGamerWhitelist: string[] = [];
export default async function guildMemberAdd(guild: Guild,member: Member) {
	if (!member?.guild || !bot.guilds.has(member.guild.id)) return;
	let result = await getGuildSettings(guild.id);
	let __ = locale(result.language || "en");
	if(result.botnumber !== global.botnumber || result.blacklist) return;
	require('../modules/welcome.js')(__,bot,guild,member,result);
	require('../modules/anti_raid.js')(guild,member, result);
	if(member.bot && member.roles.length > 0)  protection.checkBotAdmins(__,bot.user.id,result,guild.roles.get(member.roles[0]) as Role);

	if(!member.pending) { // if pending wait until memberUpdate
		require('../modules/autoroles.js')(guild,member,result);
	}
	actionOnJoin(guild,member,result);
	redis.hincrby(`daily_${guild.id}`,`joined`,1);
	redis.hset(`daily_${guild.id}`,`members`,guild.memberCount);
	setDailyStatsTTL(guild.id);
	socket.sendDailyStats(guild.id);


};

module.exports.proGamerWhitelist = proGamerWhitelist;
