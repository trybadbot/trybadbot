import { Client, TextChannel, Guild } from 'eris';
import { database } from '../base/prisma';
import { redis } from '../base/redis';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

// Webhooks created before the rebrand are named ProBot; they are reused, not duplicated.
const LOG_WEBHOOK_NAMES = ['BadBot', 'ProBot'];

const characters ='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export function generateString(length: number) {
    let result = '';
    const charactersLength = characters.length;
    for ( let i = 0; i < length; i++ ) {
        result += characters.charAt(Math.floor(Math.random() * charactersLength));
    }

    return result;
}


export function splitArray(array: unknown[], rows: number) {
  const results = [];
  let n = 0;
  while (n < array.length) results.push(array.slice(n, (n += rows)));
  return results;
}

const deletedChannels: string[] = [];
export async function createWebhook(bot: Client, channel: TextChannel, guild: Guild, id: string, deleteOld?: boolean) {
  logger.log(`Starting createWebhook for channel ${channel.id} in guild ${guild.id}`);

  if (
    !bot.guilds.has(guild.id) ||
    !bot.guilds.get(guild.id)?.channels.has(channel.id) ||
    deletedChannels.includes(channel.id)
  ) {
    logger.log(`Guild or channel not available, or channel is deleted. Exiting createWebhook.`);
    return;
  }

  let hook;
  // first case: we get webhook from redis (v2)
  let webhook = JSON.parse(await redis.get(`webhook_v2_${channel.id}`) || "{}");
  logger.log(`Webhook from Redis (v2): ${JSON.stringify(webhook)}`);

  // second case: if webhook not in redis (v2) we going to get data from database
  if (!webhook || !webhook.token) {
    logger.log(`Webhook not found in Redis (v2), checking database`);
    const webhookDB = await database.webhooks.findUnique({ where: { channel: channel.id } });
    
    // third case: if webhook stored in database, we going to set webhook (v2) in redis with expire in 2 days
    if (webhookDB) {
      logger.log(`Webhook found in database, setting in Redis (v2)`);
      webhook = webhookDB;
      await redis.set(`webhook_v2_${channel.id}`, JSON.stringify(webhookDB), 'EX', 172800);
    } else {
      logger.log(`Webhook not found in database`);
    }
  }

  if (deleteOld) {
    logger.log(`deleteOld flag set, resetting webhook`);
    webhook = false;
  }

  if (webhook && webhook.token) {
    logger.log(`Using existing webhook`);
    hook = webhook;
  } else if (channel.permissionsOf(bot.user.id).has('manageWebhooks')) {
    logger.log(`No valid webhook found, checking for existing BadBot webhook`);
    const ourHook = (await bot.getChannelWebhooks(channel.id)).find(hook => LOG_WEBHOOK_NAMES.includes(hook.name));
    
    if (ourHook && ourHook.token) {
      logger.log(`Found existing BadBot webhook`);
      hook = ourHook;
    }

    if (!hook) {
      logger.log(`No BadBot webhook found, creating new webhook`);
      try {
        hook = await bot.createChannelWebhook(channel.id, { name: 'BadBot' }, 'LOGGER');
        if (hook.token) {
          logger.log(`New webhook created, storing in Redis and database`);
          await redis.set(`webhook_v2_${channel.id}`, JSON.stringify(hook), 'EX', 172800);
          await database.webhooks.upsert({
            where: { channel: channel.id },
            update: { token: hook.token },
            create: {
              channel: channel.id,
              token: hook.token,
              guild: guild.id,
              id: hook.id!,
            },
          });
        }
      } catch (err: any) {
        logger.error(`BOT [${global.botnumber}] ... LOGS ${id} CAN'T CREATE WEBHOOK \nGUILD: ${guild.name} [${
          guild.id
        }]\nCHANNEL:${channel.name} [${channel.id}] \n${err.toString()}\n\ngetting an existing webhook`);
        
        if (err.toString().includes('Unknown Channel')) {
          logger.log(`Channel not found, adding to deletedChannels`);
          return deletedChannels.push(channel.id);
        }
      }
    }
  } else {
    logger.log(`Bot doesn't have manageWebhooks permission in this channel`);
  }

  logger.log(`createWebhook completed. Webhook ${hook ? 'created/found' : 'not available'}`);
  return hook;
}