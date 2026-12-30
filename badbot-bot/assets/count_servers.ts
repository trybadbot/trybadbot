import bot from '../base/bot';
import { database } from '../base/prisma';

export default async function countServers(shardId?: number) {
    if (global.botnumber !== 1) return;
    const shards = shardId ? [shardId] : bot.shards.map(sh => sh.id);
    for (const sh of shards) {
        await database.proShards.upsert({
            where : {
                id: sh
            },
            update: {
                id: sh,
                cluster: global.clusterID,
                guild_count: bot.guilds.filter(g => g.shard.id === sh).length,
                member_count: bot.guilds.filter(g => g.shard.id === sh).reduce((accumulator, guild) => accumulator + guild.memberCount,0)
             },
             create: { 
                id: sh,
                cluster: global.clusterID,
                guild_count: bot.guilds.filter(g => g.shard.id === sh).length,
                member_count: bot.guilds.filter(g => g.shard.id === sh).reduce((accumulator, guild) => accumulator + guild.memberCount,0)
             },
        });
    }
};