import bot from '../../base/bot';
import { pub } from '../../base/redis';
import messageReactionAdd from './messageReactionAdd';
import messageReactionRemove from './messageReactionRemove';
import guildBanAdd from './guildBanAdd';
import guildMemberRemove from './guildMemberRemove';
import { handler } from './rawWS';
import ready from './ready';
import guildDelete from './guildDelete';
import channelUpdate from './channelUpdate';
import guildMemberAdd from './guildMemberAdd';
import { messageDelete } from './messageDelete';
import InteractionCreate from './interactionCreate';
import userUpdateEvent from './userUpdate';
import guildCreate from './guildCreate';
import voiceChannelJoin from './voiceChannelJoin';
import Pubsub from './pubsub';
import threadCreate from './threadCreate';
import threadUpdate from './threadUpdate';
import threadDelete from './threadDelete';
import Logger from '@ayanaware/logger';
import { setTokenStatus } from '../../base/premium_state';
import { redactSecrets } from '../../base/redact';

const logger = Logger.get();
export default async function () {
    pub.on('message', Pubsub);
    if (global.botnumber === 1) {
        pub.subscribe('embed', function (_err: any, _count: any) {
            logger.info(`subscribed to embed`);
        });
    }
    if (global.botnumber === 1 && bot.options.firstShardID === 0) {
        pub.subscribe('votes', function (_err: any, _count: any) {
            logger.info(`subscribed to votes`);
        });

        pub.subscribe('votes_discordbotlist', function (_err, _count) {
            logger.info(`subscribed to votes_discordbotlist`);
        });
    } else if (global.botnumber > 2) {
        pub.subscribe('vip', function (_err: any, _count: any) {
            logger.info(`subscribed to vip`);
        });
    }
    pub.subscribe('mod_actions', function (_err: any, _count: any) {
        logger.info(`subscribed to Mod Actions`);
    });
    pub.subscribe('embed', function (_err: any, _count: any) {
        logger.info(`subscribed to embed`);
    });
    pub.subscribe('reload', function (_err: any, _count: any) {
        logger.info(`subscribed to reload`);
    });
    pub.subscribe('reaction_roles', function (_err: any, _count: any) {
        logger.info(`subscribed to reaction roles`);
    });
    pub.subscribe('restart_premium', function (_err: any, _count: any) {
        logger.info(`subscribed to restart premium`);
    });
    pub.subscribe('sharder', function (_err: any, _count: any) {
        logger.info(`subscribed to sharder`);
    });
    pub.subscribe('automod_updated', function (_err: any, _count: any) {
        logger.info(`subscribed to AutoMod`);
    });
    pub.subscribe("colors_roles", function (_err: any, _count: any) {
        logger.info(`subscribed to Colors Roles`);
    })
    pub.subscribe("track_user", function (_err: any, _count: any) {
        logger.info(`subscribed to customer tracking`);
    })
    bot.on("ready", ready);
    bot.on('userUpdate', userUpdateEvent);


    bot.on("guildCreate", guildCreate);
    bot.on("guildUpdate", require('./guildUpdate'));
    bot.on("guildDelete", guildDelete);
    bot.on("guildMemberAdd", guildMemberAdd);
    bot.on("guildMemberUpdate", require('./guildMemberUpdate'));
    bot.on("guildMemberRemove", guildMemberRemove);
    bot.on("rawREST", require('./rawREST.js'));
    bot.on("messageReactionAdd", messageReactionAdd);
    bot.on("messageReactionRemove", messageReactionRemove);
    bot.on("guildEmojisUpdate", require("./guildEmojisUpdate"));
    bot.on("interactionCreate", InteractionCreate);
    bot.on("threadCreate", threadCreate);
    bot.on("threadUpdate", threadUpdate);
    bot.on("threadDelete", threadDelete);

    /*
    let onlineGuilds = {};
    let ic = 0;
   
    bot.on("presenceUpdate", async (member, oldPresence) => {
        if(oldPresence && oldPresence.status && oldPresence.status === "idle" && member && member.status === "online") {
            if(!onlineGuilds[member.guild.id]) {
                onlineGuilds[member.guild.id] = true;
                redis.hset(`daily_${member.guild.id}`,`online`,member.guild.members.filter(m => m.status && ["online","idle","dnd"].includes(m.status)).length);
                redis.hset(`daily_${member.guild.id}`,`members`,member.guild.members.size);
                setTimeout(function(){
                    delete onlineGuilds[member.guild.id];
                }, 300000);

            }

        }
    });
     */
    bot.on("guildBanAdd", guildBanAdd);
    bot.on("messageUpdate", require('./messageUpdate'));
    bot.on("messageDelete", messageDelete);
    bot.on("voiceStateUpdate", require('./voiceStateUpdate'));
    bot.on("channelUpdate", channelUpdate);
    bot.on("voiceChannelJoin", voiceChannelJoin);
    bot.on("voiceChannelSwitch", require('./voiceChannelSwitch'));
    bot.on("voiceChannelLeave", require('./voiceChannelLeave'));
    bot.on("messageCreate", require('./messageCreate'));
    bot.on("error", (err, id) => {
        // NEVER log the raw error object: Eris puts the bot token in the 4004 message
        // (gateway/Shard.js:2540 -> `new Error(\`Invalid token: ${this._token}\`)`), so logging it
        // verbatim writes a live customer credential to the log stream.
        logger.error("~# ProShard " + id + " error!")
        logger.error(redactSecrets(err, bot._token));
    });
    // A customer-owned bot can be rejected at identify for reasons only the customer can fix, so
    // record which one it was — the dashboard reads token_status to explain it rather than leaving
    // them with a process that silently never comes up.
    bot.on("shardDisconnect", async (err: any) => {
        const code = err?.code;
        if (code !== 4004 && code !== 4014) return;

        // The public bot and Prime have no BYOT row semantics to record, but these two close codes
        // are terminal — the process will never connect — so they must not be lost in the noise of
        // ordinary reconnects. 4014 here means MESSAGE_CONTENT or SERVER MEMBERS is off on our own
        // application; see check-intents.js.
        if (global.botnumber <= 2) {
            logger.error(`[FATAL] Gateway rejected identify with ${code} on bot #${global.botnumber} — ${code === 4014 ? 'a privileged intent is not enabled on this application' : 'the token is invalid'}. This process cannot connect.`);
            return;
        }

        const token_status = code === 4014 ? 'intents_missing' : 'invalid';
        try {
            await setTokenStatus(global.botnumber, token_status);
            logger.error(`Gateway rejected identify (${code}); marked premium #${global.botnumber} as ${token_status}`);
        } catch (updateErr) {
            logger.error(`Failed to record token_status for premium #${global.botnumber}: ${updateErr}`);
        }
    });
    bot.on("warn", (_err, _id) => {
        //logger.warn("~# ProShard "+id+" warn!")
        //logger.warn(err);
    });
    bot.on("debug", require('./debug'));
    bot.on("rawWS", handler);
};
