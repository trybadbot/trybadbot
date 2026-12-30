import { Guild } from 'eris';
import bot from '../base/bot';
import { redis } from '../base/redis';
import socket from '../base/socket';
import { GuildResult } from '../types/guild_result';
import getGuildSettings from '../shared_functions';
import { verifySocket } from '../base/internalSign';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

const update_server = (guild: Guild | undefined, botnumber?: number, result: Partial<GuildResult> = {}) => {
    if(!guild) return logger.error("Can't update undifined guild");
    let newServer: any = {};
    newServer.id = guild.id;
    newServer.botnumber = botnumber ?? global.botnumber;
    newServer.name = guild.name;
    newServer.iconURL = guild.iconURL;
    newServer.in = true;
    newServer.roles = guild.roles.map(role => ({
        id: role.id,
        name: role.name,
        color: role.color,
        managed: role.managed,
        position: role.position,
        permissions: {allow: String(role.permissions.allow), deny: String(role.permissions.deny)},
        hoist: role.hoist
    })).sort((a: any, b: any) => b.position - a.position);
    newServer.channels = guild.channels.map((channel: any) => ({
        id: channel.id,
        name: channel.name,
        position: channel.position,
        parentID: channel.parentID,
        rateLimitPerUser: channel.rateLimitPerUser,
        type: channel.type
    })).sort((a: any, b: any) => b.position - a.position);
    newServer.member = {
        position: guild.me.position,
        permissions: {allow: String(guild.me.permissions.allow), deny: String(guild.me.permissions.deny)}
    };
    newServer.emojis = guild.emojis;
    redis.set("data_"+guild.id, JSON.stringify(newServer), 'EX', 259200);
    socket.send(`guild_${guild.id}`, {
        type: "guild",
        msg: {
            id: guild.id,
            in: true,
            ...result,
            prefix: result.prefix ?? "#",
            owner: guild.ownerID
        }
    });
    setTimeout(() => {
        socket.send(`guild_${guild.id}`, {
            type: "guild",
            msg: newServer
        });
    }, 500)
};

socket.on('guild_data', async (raw: any) => {
	const v = verifySocket(raw);
	if (!v.accept) return;
	const guild_id = v.payload;
	if (!bot.guilds.has(guild_id)) return;
	let result = await getGuildSettings(guild_id);
	if(result.botnumber !== global.botnumber) return;

	update_server(bot.guilds.get(guild_id), undefined, result);
});

export default update_server;