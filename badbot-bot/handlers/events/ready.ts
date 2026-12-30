"use strict";
import bot from '../../base/bot';
import locale from '../../assets/locale_bot/index';
import { database } from '../../base/prisma';
import countServers from '../../assets/count_servers';
import updateBotGlobalCommands from '../../assets/slash_commands';
import Logger from '@ayanaware/logger';
import { getTokenStatus, setTokenStatus } from '../../base/premium_state';
import { redis } from '../../base/redis';
import { claimBoundGuild } from '../../base/released_guild';

const logger = Logger.get();

let once = false;
let commandsRegistered = false;
export default async function ready(){
    if (bot.options.firstShardID === 0 && !commandsRegistered) {
        // Claim before the await so a second `ready` (rapid reconnect) during the retry window doesn't
        // fire a concurrent duplicate PUT; release on failure OR throw so a later `ready` can retry.
        commandsRegistered = true;
        try {
            const __ = locale("en");
            const ok = await updateBotGlobalCommands(__ as Function);
            if (!ok) commandsRegistered = false;
        } catch {
            commandsRegistered = false;
        }
    }
    logger.info('Ready! v3', bot.user.id);
    countServers();

    if (global.botnumber <= 2)
        bot.editStatus('online', { name: '/help' });
    global.userId = bot.user.id;
    if (global.botnumber === 2) {
        let activePrime = await database.prime.findMany({
            where: {
                end: {
                    gt: new Date(),
                },
            }
        });
        let primes = activePrime.map((p: any) => p.guild);
        logger.info("LIST ALL PRIMES")
        logger.info(primes);
        bot.guilds
            .filter((g) => !primes.includes(g.id))
            .some((g: any, index: number) => {
                logger.info(`leaving .... ${g.name} (${g.id}) no active prime `);
                if (index === 5) return;
            });
    }

    if (global.botnumber > 2 && global.botnumber !== 6000) {
        let premium = await database.premium.findUnique({ where: { n: global.botnumber } });

        if (premium?.status) {
            const status = JSON.parse(premium.status);
            bot.editStatus(status.presence ?? "online", status);
        }

        logger.info("Checking premium status...");
        logger.info("Connected guilds: " + Array.from(bot.guilds.values()).map(g => g.id).join(", "));
        logger.info("Premium server ID: " + (premium?.serverid ?? "Not set"));

        // Expired premium bots must self-disconnect regardless of serverid/guild-count — otherwise an
        // expired unbound bot in >1 guild (which now refuses to auto-bind) would keep running past expiry.
        if (premium?.end && new Date(premium.end) < new Date()) {
            logger.info(premium.end + ' bot ended ... Stopping ...');
            bot.disconnect({ reconnect: false });
            return;
        }

        if (!once) {
            once = true;

            // The bot is the customer's, so it may already be serving other communities. Bind only
            // when the target is unambiguous, and never leave a guild while unbound — the sweep below
            // is gated on serverid precisely so an idle bot cannot evict itself from anywhere.
            if (premium && !premium.serverid) {
                const guildList = Array.from(bot.guilds.values());
                // Eris fires ready once guildCreateTimeout elapses and parks outage-affected guilds in
                // a separate collection, so bot.guilds alone can under-count. Binding on an under-count
                // would pick the wrong guild and evict the customer's real server on the next boot.
                const knownGuilds = guildList.length + (bot.unavailableGuilds?.size ?? 0);

                // Only auto-assign when the binding is unambiguous (exactly one guild). Picking the
                // "largest" guild across several would let a premium bot invited to an attacker guild
                // bigger than the real one rebind there and leave the genuine premium guild.
                if (knownGuilds === 1 && guildList.length === 1) {
                    const only = guildList[0];
                    await database.premium.update({
                        where: { n: global.botnumber },
                        data: { serverid: only.id, servername: only.name, serverowner: only.ownerID }
                    });
                    await setTokenStatus(global.botnumber, 'active');
                    logger.info(`Premium server ID was not set. Bound to the only connected guild: ${only.id} (${only.name})`);
                    premium = { ...premium, serverid: only.id };
                } else {
                    // 'rebinding' is an owner-initiated move window that outlives a restart — overwriting
                    // it here would make guildCreate refuse the very re-point the customer just asked for.
                    if (await getTokenStatus(global.botnumber, premium) !== 'rebinding') {
                        await setTokenStatus(global.botnumber, guildList.length === 0 ? 'awaiting_guild' : 'ambiguous_guild');
                    }
                    logger.warn(guildList.length === 0
                        ? 'Bot is not in any guild — staying idle until it is invited to one.'
                        : `Bot is in ${guildList.length} guilds and none is bound — staying idle until one is chosen.`);
                    return;
                }
            }

            if (premium?.serverid) {
                const serverId = premium.serverid;
                // Only sweep once the bot is actually IN its bound guild. serverid can be written from
                // dashboard page context before the customer has invited the bot, and leaving every
                // other guild then accomplishes nothing except evicting it from communities we do not
                // own — the bound guild is not among them.
                if (!bot.guilds.has(serverId)) {
                    logger.warn(`Bound to ${serverId} but not a member yet — not leaving any guild.`);
                } else {
                // A release hands the guild back to the public bot (premium_lifecycle). A renewal
                // inside the grace window resumes this bot without a guildCreate, so take it back here.
                try {
                    if (await claimBoundGuild({ guild: database.guild, unlink: (key) => redis.unlink(key) }, global.botnumber, serverId)) {
                        logger.info(`Took back guild ${serverId} (botnumber ${global.botnumber}) after resume`);
                    }
                } catch (err) {
                    logger.error(`Could not set botnumber ${global.botnumber} on bound guild ${serverId}: ${err}`);
                }
                bot.guilds
                    .filter((g) => g.id !== serverId)
                    .forEach((g) => {
                        logger.info(`Leaving unauthorized guild: ${g.id} (premium server: ${serverId})`);
                        if (!process.env.DEV) {
                            g.leave();
                        }
                    });
                }
                let botAvatar = bot.user.avatarURL ? bot.user.avatarURL : bot.user.defaultAvatarURL;
                if (premium.name !== bot.user.username ||
                    premium.botid !== bot.user.id ||
                    premium.avatar !== botAvatar) {
                    await database.premium.update({
                        where: { n: global.botnumber },
                        data: {
                            botid: bot.user.id,
                            avatar: botAvatar,
                            discriminator: parseInt(bot.user.discriminator),
                            name: bot.user.username,
                        }
                    });
                }
                // Expiry self-disconnect is handled earlier (before the once-block), regardless of serverid.
            }
        }
    }
};