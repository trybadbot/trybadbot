import rp from 'request-promise-native';
import bot from '../../base/bot';
import schedule from 'node-schedule';
import { database } from '../../base/prisma';
import Logger from '@ayanaware/logger';

const logger = Logger.get();
const sendbotStats = (size: number) => {
	if(global.botnumber === 1) {
		if(bot.user.id !== "282859044593598464") return;
		// top.gg
		rp(
			{
				uri: `https://top.gg/api/bots/${bot.user.id}/stats`,
				method: 'POST',
				headers: {
					Authorization: `****`, // Removed to protect BadBot's feelings. ❤️
				},
				body: {
					server_count: size,
					shard_count: 0
				},
				json :true
			}).then(body => {
			logger.info(`discordbots.org ${body}`);
		}).catch(err => console.warn("top.gg",err));
		// bots.gg || ondiscord.xyz
		rp(
			{
				uri: `https://discord.bots.gg/api/v1/bots/${bot.user.id}/stats`,
				method: 'POST',
				headers: {
					Authorization: `****`, // Removed to protect BadBot's feelings. ❤️
				},
				body: {
					guildCount: size,
					shardCount: 1
				},
				json :true
			}).catch(err => console.warn("bots.gg",err));

		rp(
			{
				uri: `https://discord.boats/api/bot/${bot.user.id}`,
				method: 'POST',
				headers: {
					Authorization: `****`, // Removed to protect BadBot's feelings. ❤️
				},
				body: {
					server_count: size,
				},
				json :true
			}).catch(err => console.warn("discord.boats",err));

		rp(
			{
				uri: `https://bots.ondiscord.xyz/bot-api/bots/${bot.user.id}/guilds`,
				method: 'POST',
				headers: {
					Authorization: `****`, // Removed to protect BadBot's feelings. ❤️
				},
				body: {
					guildCount: size,
				},
				json :true
			}).catch(err => console.warn("ondiscord",err));
		//       discordbotlist.com
		rp(
			{
				uri: `https://discordbotlist.com/api/bots/${bot.user.id}/stats`,
				method: 'POST',
				headers: {
					Authorization: `Bot ****`, // Removed to protect BadBot's feelings. ❤️
				},
				body: {
					guilds: size
				},
				json :true
			}).catch(err => console.warn("discordbotlist",err));
		// bots for discord
		rp(
			{
				uri: `https://botsfordiscord.com/api/bot/${bot.user.id}`,
				method: 'POST',
				headers: {
					Authorization: `****`, // Removed to protect BadBot's feelings. ❤️
				},
				body: {
					server_count: size
				},
				json :true
			}).catch(err => console.warn("botsfordiscord",err));

		//
	}
};


export default function sendStats(){
	schedule.scheduleJob('0 23 * * *', async () => {
		let shardsArray = await database.proShards.findMany();
		sendbotStats(
			Math.floor(shardsArray.reduce((accumulator: number, currentValue: any) =>  accumulator + currentValue.guild_count, 0)/100000) * 100000
		);
	});
};
