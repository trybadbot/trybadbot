import { Logger } from "../base/logger";
import { Users_Tokens } from "@prisma/client";
import { Response } from "express";
import https from "https";
import fetch from "node-fetch";
import { creds } from "..";
import { prisma } from "../base/prisma";
import { redis } from "../base/redis";
import { fetchWithRetry } from "./guild_ratelimiter";
import { sendTelegram } from "./utils";

const logger = Logger.get("Guilds")
interface SafeParseOptions {
  maxDepth?: number;
  maxKeys?: number;
}

function safeJSONParse<T = any>(
  jsonString: string | null | undefined,
  fallback: T | null = null,
  options: SafeParseOptions = {}
): T | null {
  const {
    maxDepth = 100,
    maxKeys = 10000
  } = options;

  if (!jsonString || typeof jsonString !== 'string') {
    return fallback;
  }

  if (jsonString.length > 1 * 1024 * 1024) { // 1MB max
    logger.warn('[SECURITY] JSON string too large, rejecting parse');
    return fallback;
  }

  // Use a reviver function to block dangerous keys during parsing
  function prototypePollutionReviver(key: string, value: any) {
    if (
      key === '__proto__' ||
      key === 'constructor' ||
      key === 'prototype'
    ) {
      throw new Error(`[SECURITY] Prototype pollution key detected: ${key}`);
    }
    return value;
  }

  try {
    const parsed = JSON.parse(jsonString, prototypePollutionReviver);

    const depth = getObjectDepth(parsed);
    if (depth > maxDepth) {
      logger.warn(`[SECURITY] JSON object too deep (${depth}), rejecting parse`);
      return fallback;
    }

    const keyCount = countObjectKeys(parsed);
    if (keyCount > maxKeys) {
      logger.warn(`[SECURITY] JSON object too many keys (${keyCount}), rejecting parse`);
      return fallback;
    }

    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if (parsed.constructor !== Object) {
        return Object.assign({}, parsed) as T;
      }
    }

    return parsed as T;
  } catch (error: any) {
    logger.warn(`[SECURITY] JSON parse error: ${error.message || 'Invalid JSON'}`);
    return fallback;
  }
}

function getObjectDepth(obj: any, currentDepth: number = 0, maxDepth: number = 0): number {
  if (currentDepth > 1000) return currentDepth; // Safety limit

  if (obj === null || obj === undefined) return maxDepth;
  if (typeof obj !== 'object') return maxDepth;

  const depth = Math.max(currentDepth, maxDepth);

  if (Array.isArray(obj)) {
    return obj.reduce((max: number, item: any) => Math.max(max, getObjectDepth(item, currentDepth + 1, depth)), depth);
  }

  return Object.values(obj).reduce(
    (max: number, value: any) => Math.max(max, getObjectDepth(value, currentDepth + 1, depth)),
    depth
  );
}

function countObjectKeys(obj: any, count: number = 0): number {
  if (count > 100000) return count; // Safety limit

  if (obj === null || obj === undefined) return count;
  if (typeof obj !== 'object') return count;

  if (Array.isArray(obj)) {
    return obj.reduce((total, item) => countObjectKeys(item, total), count);
  }

  const keys = Object.keys(obj);
  const newCount = count + keys.length;

  return keys.reduce((total, key) => countObjectKeys(obj[key], total), newCount);
}

export async function isBotInGuild(guildId: string) {
  try {
    const guild = await prisma.guild.findUniqueOrThrow({
      where: {
        id: guildId
      },
      select: {
        id: true,
        deleted: true
      }
    });

    logger.debug(`Guild found: ${JSON.stringify(guild)}`)

    return !guild?.deleted;
  } catch (e) {
    return false;
  }

}

export async function getGuilds(accessToken: string, force: boolean = false, fuserIdQuery?: any, res?: Response) {
    if (!accessToken) return { error: "No credentials sent!", status: 401 };

    let userIdQuery: Users_Tokens | null = fuserIdQuery;
    if (!userIdQuery) userIdQuery = await prisma.users_Tokens.findUnique({
        where: {
            id: accessToken,
        },
    });
    if (!userIdQuery) return { error: "wrong token" };

    let RedisGetGuilds = await redis.get(`guildsCache_${userIdQuery.user}`);
    let gc: any = safeJSONParse<{ guilds: any }>(RedisGetGuilds || null, undefined);

    if (gc && !force) {
        if (res) res.setHeader("Request-is-cached", "TRUE");
        return gc.guilds;
    }

    if (res) res.setHeader("Request-is-cached", "FALSE");

    try {
        let checkCookie = await prisma.user.findUnique({
            where: { id: userIdQuery.user }
        });
        if (!checkCookie) {
            logger.info(`NO_COOKIE_IN_DB ${accessToken} ${userIdQuery.user}`);
            return { error: "NO_COOKIE_IN_DB", status: 401 };
        }

        let accessData = safeJSONParse<any>(checkCookie.access || null, null);
        if (!accessData) {
            logger.info(`No access data for user ${userIdQuery.user}, forcing re-login`);
            await prisma.user.update({
                where: { id: userIdQuery.user },
                data: { access: null }
            });
            await redis.del(`guildsCache_${userIdQuery.user}`);
            await redis.del(`user_to_bucket_${userIdQuery.user}`);
            return { error: "No valid access token. Please login again.", status: 401 };
        }

        let refreshJson = null;
        if (new Date() > new Date(accessData.expires_in)) {
            try {
                const params = new URLSearchParams({
                    "grant_type": "refresh_token",
                    "refresh_token": accessData.refresh_token
                });

                const refreshResponse = await fetch("https://discord.com/api/oauth2/token", {
                    method: "POST",
                    body: params,
                    headers: {
                        Authorization: `Basic ${creds}`,
                        "content-type": "application/x-www-form-urlencoded",
                    },
                    agent: new https.Agent()
                });

                const refreshText = await refreshResponse.text();
                refreshJson = safeJSONParse<any>(refreshText, null, {
                  maxDepth: 20,
                  maxKeys: 100
                });

            } catch (err: any) {
                logger.error(`Failed to refresh token for user ${userIdQuery.user}: ${err}`);
            }

            if (!refreshJson?.access_token) {
                logger.error(`ERROR LOGIN access_token for user ${userIdQuery.user}`);
                return { error: "Internal error 5", status: 500 };
            }
            if (refreshJson) {
                accessData = refreshJson;
                let t = new Date();
                t.setSeconds(t.getSeconds() + refreshJson.expires_in);
                accessData.expires_in = t;

                const accessUpdateData = {
                    access_token: accessData.access_token,
                    refresh_token: accessData.refresh_token,
                    expires_in: accessData.expires_in
                };
                await prisma.user.update({
                    where: { id: userIdQuery.user },
                    data: { access: JSON.stringify(accessUpdateData) }
                });
            }
        }

        const response = await fetchWithRetry(
            "https://discord.com/api/users/@me/guilds",
            {
                headers: {
                    Authorization: `Bearer ${accessData.access_token}`,
                },
                agent: new https.Agent(),
            },
            userIdQuery.user
        );

        if (response.status === 401) {
            logger.info(`401 Forbidden, clearing cookie for user ${userIdQuery.user}`);
            await prisma.user.update({
                where: { id: userIdQuery.user },
                data: { access: null },
            });
            await redis.del(`guildsCache_${userIdQuery.user}`);
            await redis.del(`user_to_bucket_${userIdQuery.user}`);
            return { error: "Cookie expired. Please login again.", status: 401 };
        }

        if (response.status === 429) {
            let staleCache = await redis.get(`guildsCache_${userIdQuery.user}_stale`);
            if (staleCache) {
                if (res) res.setHeader("Request-is-cached", "STALE");
                logger.warn(`[RateLimit] Returning stale cache for user ${userIdQuery.user}`);
                const cached = safeJSONParse<{ guilds: any }>(staleCache, null);
                return cached?.guilds || { error: "RateLimited", status: 429 };
            }
            return { error: "RateLimited", status: 429 };
        }

        const responseText = await response.text();
        const body = safeJSONParse<any>(responseText, null, {
          maxDepth: 50,
          maxKeys: 5000
        });

        if (body === null) {
          logger.warn(`Invalid JSON response from Discord API for user ${userIdQuery.user}`);
          return { error: "Internal error 5", status: 500 };
        }

        if (Array.isArray(body)) {
            await redis.set(`guildsCache_${userIdQuery.user}`, JSON.stringify({ guilds: body }), "EX", 86400);
            await redis.set(`guildsCache_${userIdQuery.user}_stale`, JSON.stringify({ guilds: body }), "EX", 172800);
            return body;
        }

        if (body?.retry_after || body?.global) {
            sendTelegram(`WEBSITE (ratelimit) ||USER (${userIdQuery.user}) ${JSON.stringify(body)}`);
            return { error: "Please Wait", status: 429 };
        }

        if (body.code) {
            if (body.code === 40002) return { error: "Please reauthorize your account", status: 401 };
            sendTelegram(`WEBSITE (error) ||USER (${userIdQuery.user}) ${JSON.stringify(body)}`);
            return { error: "Internal error 5", status: 500 };
        }

      return [];
    } catch (err: any) {
        logger.error(`GUILDS ERROR: ${err}`);
        return { error: "Internal error 6", status: 500 };
    }
}

function getSettingsRow(item: string | null | undefined, array?: boolean) {
  let myReturn: any = array ? [] : {};

  if (!item || typeof item !== 'string' || item.trim() === '') {
    return myReturn;
  }

  try {
    const parsed = safeJSONParse<any>(item, null, {
      maxDepth: 50,
      maxKeys: 5000
    });

    if (parsed === null) return myReturn;

    myReturn = parsed;

    // Handle double-encoded JSON strings
    if (typeof myReturn === 'string' && (myReturn.trim().startsWith('{') || myReturn.trim().startsWith('['))) {
      const doubleParsed = safeJSONParse<any>(myReturn, null, {
        maxDepth: 50,
        maxKeys: 5000
      });
      if (doubleParsed !== null) myReturn = doubleParsed;
    }

    if (array && !Array.isArray(myReturn)) {
      myReturn = myReturn !== null && myReturn !== undefined ? [myReturn] : [];
    }

    if (!array && (typeof myReturn !== 'object' || Array.isArray(myReturn) || myReturn === null)) {
      myReturn = {};
    }

    return myReturn;
  } catch (error: any) {
    logger.warn(`[SECURITY] Error parsing settings row: ${error.message || 'Unknown error'}`);
    return array ? [] : {};
  }
}

export async function getGuildSettings(guildID: string, botNumber?: number) {
  const redisKey = `guild_${guildID}`;
  const result = await redis.get(redisKey);
  let settings = safeJSONParse<any>(result || null, undefined, {
    maxDepth: 50,
    maxKeys: 10000
  });

  // Detect invalid or corrupted cache
  if (
    !settings ||
    typeof settings !== 'object' ||
    Array.isArray(settings) ||
    (settings.commands && typeof settings.commands === 'string' && settings.commands.trim() === 'null')
  ) {
    await redis.del(redisKey);
    settings = null;
  }

  if (!settings) {
    const serverSettings = await prisma.guild.findUnique({ where: { id: guildID } });
    settings = serverSettings ?? null;

    if (!settings) {
      try {
        settings = await prisma.guild.create({
          data: { id: guildID, botnumber: botNumber ?? 1, deleted: null }
        });
      } catch (err: any) {
        logger.error(`Failed to create guild ${guildID}: ${err}`);
        settings = { botnumber: 1 };
      }
    }

    if (settings) {
      // Parse all JSON-like fields
      settings.modules = getSettingsRow(settings.modules);
      settings.welcome_2_settings = getSettingsRow(settings.welcome_2_settings);
      settings.logs = getSettingsRow(settings.logs);
      settings.commands = getSettingsRow(settings.commands);
      settings.responses = getSettingsRow(settings.responses, true);
      settings.linksettings = getSettingsRow(settings.linksettings);
      settings.voice_online = getSettingsRow(settings.voice_online);
      settings.colors = getSettingsRow(settings.colors);
      settings.logs2 = getSettingsRow(settings.logs2);
      settings.temp = getSettingsRow(settings.temp);
      settings.moderation = getSettingsRow(settings.moderation);
      settings.protection = getSettingsRow(settings.protection);
      settings.auto_mod = getSettingsRow(settings.auto_mod);
      settings.music = getSettingsRow(settings.music);
      settings.autoroles = getSettingsRow(settings.autoroles);
      settings.leveling = getSettingsRow(settings.leveling);
      settings.reaction_roles = getSettingsRow(settings.reaction_roles, true);
      settings.anti_raid = getSettingsRow(settings.anti_raid);
      settings.automation = getSettingsRow(settings.automation, true); // Automation is an array

      // ✅ Always ensure ticket is an object
      settings.ticket = getSettingsRow(settings.ticket);
      if (typeof settings.ticket !== 'object' || Array.isArray(settings.ticket) || settings.ticket === null)
        settings.ticket = {};

      // Extra DB relations
      settings.notifications_twitch = await prisma.twitchNotification.findMany({ where: { guild: guildID } });
      // Parse channel from JSON string to array
      settings.notifications_twitch = settings.notifications_twitch.map((n: any) => {
        let channel = n.channel;
        if (typeof n.channel === 'string') {
          try {
            channel = JSON.parse(n.channel);
          } catch (e) {
            logger.warn(`Failed to parse Twitch notification channel for guild ${guildID}: ${e}`);
            channel = [];
          }
        }
        return { ...n, channel };
      });
      settings.starboard = await prisma.starboard.findMany({ where: { guild: guildID } });
      settings.notifications_youtube = await prisma.youtubeSubscription.findMany({ where: { guild: guildID } });

      // Normalize before caching
      if (typeof settings.ticket !== 'object' || Array.isArray(settings.ticket) || settings.ticket === null)
        settings.ticket = {};

      await redis.set(redisKey, JSON.stringify(settings), "EX", 7 * 24 * 60 * 60);
    }
  } else {
    // Cached version — revalidate JSON fields
    const jsonFields = [
      'modules', 'welcome_2_settings', 'logs', 'commands', 'linksettings',
      'voice_online', 'colors', 'logs2', 'temp', 'moderation', 'protection',
      'auto_mod', 'music', 'autoroles', 'leveling', 'anti_raid', 'ticket'
    ];
    const arrayFields = ['responses', 'reaction_roles', 'automation'];

    for (const field of jsonFields) {
      const val = settings[field];
      if (typeof val === 'string' && val.trim() !== '' && val.trim() !== 'null') {
        settings[field] = getSettingsRow(val);
      } else if (val === null || val === undefined || (typeof val !== 'object' && !Array.isArray(val))) {
        settings[field] = {};
      }
    }

    for (const field of arrayFields) {
      const val = settings[field];
      if (typeof val === 'string' && val.trim() !== '' && val.trim() !== 'null') {
        settings[field] = getSettingsRow(val, true);
      } else if (!Array.isArray(val)) {
        settings[field] = [];
      }
    }

    // ✅ Final hard guarantee for ticket
    if (settings.ticket === null || typeof settings.ticket !== 'object' || Array.isArray(settings.ticket)) {
      settings.ticket = {};
    }

    // Parse Twitch notification channels from cache if needed
    if (settings.notifications_twitch && Array.isArray(settings.notifications_twitch)) {
      settings.notifications_twitch = settings.notifications_twitch.map((n: any) => {
        let channel = n.channel;
        if (typeof n.channel === 'string') {
          try {
            channel = JSON.parse(n.channel);
          } catch (e) {
            logger.warn(`Failed to parse cached Twitch notification channel: ${e}`);
            channel = [];
          }
        }
        return { ...n, channel };
      });
    }
  }

  // Prefix fallback
  return {
    ...settings,
    prefix: settings.prefix === null ? "#" : settings.prefix
  };
}
