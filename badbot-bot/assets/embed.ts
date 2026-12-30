import { EmbedOptions } from 'eris';
import bot from '../base/bot';
import socket from '../base/socket';
import getGuildSettings from '../shared_functions';
import { MessageBuilderReactions } from '../types/guild_result';
import { splitArray } from './utils';
import { database } from '../base/prisma';
import { redis } from '../base/redis';

let latest = {};

function setupComponents(data: MessageBuilderReactions[]) {
  // buttons component
  const buttons = data.filter(component => component.type === 2).map(btn => ({
    ...btn,
    label: btn.label.substring(0, 80),
    custom_id: btn.id ? `mb:btn:${btn.id}` : null,
    emoji: btn.emoji ? (btn.emoji.custom ? { name: btn.emoji.name, id: btn.emoji.id } : { name: btn.emoji.native, id: null }) : null,
  })) || [];

  const selectMenus = data.filter(component => component.type === 3) ?? [];
  for (let i = 0; i < selectMenus.length; i++) {
    for (let o = 0; o < selectMenus[i].options.length; o++) {
      let option = selectMenus[i].options[o];
      // @ts-ignore
      selectMenus[i].options[o].emoji = option.emoji ? (option.emoji.custom ? { name: option.emoji.name, id: option.emoji.id } : { name: option.emoji.native, id: null }) : null,
      // @ts-ignore
      selectMenus[i].options[o].value = option.id ?? null,
      selectMenus[i].options[o].label = option.label.substring(0, 100),
      selectMenus[i].options[o].description = option.description?.substring(0, 100)
    }
    // @ts-ignore
    selectMenus[i].custom_id = selectMenus[i].id ? `mb:select:${selectMenus[i].id}` : null,
    // @ts-ignore
    selectMenus[i].placeholder = selectMenus[i].placeholder.length ? selectMenus[i].placeholder : null
    // @ts-ignore
    selectMenus[i].max_values = 1
  }

  return [...buttons, ...selectMenus];
}

export default async function sendEmbedFromDashboard(payload: {
  guild_id: string;
  method: string;
  extra_info: string;
  embed: { content: string; embed: EmbedOptions; id: string, type: "message" | "embed", reactions: MessageBuilderReactions[]; };
  user_id: string;
}) {
  if (!bot.guilds.has(payload.guild_id)) return;
  let result = await getGuildSettings(payload.guild_id);
  if (result.botnumber !== global.botnumber || result.blacklist) return;

  if (latest[payload.guild_id]) return;
  if (!latest[payload.guild_id]) {
    latest[payload.guild_id] = true;
    setTimeout(function () {
      delete latest[payload.guild_id];
    }, 1500);
  }

  // Convert to array as discord now requires an array.
  let embeds = !payload.embed.embed || Object.keys(payload.embed.embed).length === 0 ? [] : [payload.embed.embed];

  // quick fix for: (PD-218) read https://probot.atlassian.net/browse/PD-218 for more info
  for (const embed of embeds) {
    if (embed.author && !embed.author.icon_url) embed.author.icon_url = undefined;
    if (embed.author && !embed.author.url) embed.author.url = undefined;
  }

  if (payload.method === 'SEND_EMBED') {
    if (!bot.guilds.get(payload.guild_id)?.channels.has(payload.extra_info)) return;
    // embed with message type
    if (payload.embed.type === "message") {
      let addRow: unknown[] = [];
      if (payload.embed.reactions) {
        const baseComponents = setupComponents(payload.embed.reactions);
        const components = splitArray(baseComponents, 5);

        const selectRows = components.flatMap((chunk) => {
          const isSelect = chunk.some((item: any) => item.type === 3);
          if (isSelect) {
            return chunk.map(item => ({
              type: 1,
              components: [item]
            }))
          } else {
            return [{ type: 1, components: chunk }]
          }
        })
        addRow = selectRows;
      }

      return bot.createMessage(payload.extra_info, {
        content: payload.embed.content || "",
        allowedMentions: { users: true, roles: true, everyone: true },
        // @ts-ignore
        components: addRow.length ? addRow : []
      })
      .then(async (newMsg) => {
        await database.sentEmbeds.create({
          data: {
            messageId: newMsg.id,
            guildId: payload.guild_id,
            channelId: payload.extra_info,
            embedId: payload.embed.id,
            date: new Date(),
            botnumber: global.botnumber || 1
          }
        });
        if (payload.embed.reactions) {  
          await database.messageBuilder.create({
            data: {
              guild: payload.guild_id,
              embedId: payload.embed.id,
              messageId: newMsg.id,
              responses: JSON.stringify(payload.embed.reactions)
            }
          })
        }
        socket.send(`guild_${payload.guild_id}`, {
          type: "embed",
          msg: { user_id: payload.user_id, success: true, message_id: newMsg.id }
        })
        await redis.del(`guild_${payload.guild_id}`);
      })
      .catch((err) => {
        console.warn(err);
        socket.send(`guild_${payload.guild_id}`, {
          type: 'embed',
          msg: { user_id: payload.user_id, success: false, error: err.toString().includes("DiscordRESTError") ? err.toString() : "Internal Error" },
        });
      })
    }

    let addRow: unknown[] = [];
    if (payload.embed.reactions) {
      const baseComponents = setupComponents(payload.embed.reactions);
      const components = splitArray(baseComponents, 5);
        
      const selectRows = components.flatMap((chunk) => {
        const isSelect = chunk.some((item: any) => item.type === 3);
        if (isSelect) {
          return chunk.map(item => ({
            type: 1,
            components: [item]
          }))
        } else {
          return [{ type: 1, components: chunk }]
        }
      })
      addRow = selectRows;
    }

    return bot
      .createMessage(payload.extra_info, {
        content: payload.embed.content || "",
        embeds,
        allowedMentions: { everyone: true, roles: true, users: true },
        // @ts-ignore,
        components: addRow.length ? addRow : []
      })
      .then(async (newMsg) => {
        await database.sentEmbeds.create({
          data: {
            messageId: newMsg.id,
            guildId: payload.guild_id,
            channelId: payload.extra_info,
            embedId: payload.embed.id,
            date: new Date(),
            botnumber: global.botnumber || 1
          }
        });
        if (payload.embed.reactions) {
          await database.messageBuilder.create({
            data: {
              guild: payload.guild_id,
              embedId: payload.embed.id,
              messageId: newMsg.id,
              responses: JSON.stringify(payload.embed.reactions)
            }
          })
        }
        socket.send(`guild_${payload.guild_id}`, {
          type: 'embed',
          msg: { user_id: payload.user_id, success: true, message_id: newMsg.id }
        });
        await redis.del(`guild_${payload.guild_id}`);
      })
      .catch((err) => {
        console.warn(err);
        socket.send(`guild_${payload.guild_id}`, {
          type: 'embed',
          msg: { user_id: payload.user_id, success: false, error: err.toString().includes("DiscordRESTError") ? err.toString() : "Internal Error" },
        });
      });
  } else if (payload.method === 'EDIT_EMBED') {
    if (!payload.extra_info) return;
    let info = JSON.parse(payload.extra_info);
    if (!bot.guilds.get(payload.guild_id)?.channels.has(info.channel)) return;

    let addRow: unknown[] = [];
    if (payload.embed.reactions) {
      const baseComponents = setupComponents(payload.embed.reactions);
      const components = splitArray(baseComponents, 5);
      
      const selectRows = components.flatMap((chunk) => {
        const isSelect = chunk.some((item: any) => item.type === 3);
        if (isSelect) {
          return chunk.map(item => ({
            type: 1,
            components: [item]
          }))
        } else {
          return [{ type: 1, components: chunk }]
        }
      })
      addRow = selectRows;
    }
    
    bot
      .editMessage(info.channel, info.msg, {
        content: payload.embed.content || '',
        embeds,
        // @ts-ignore
        components: addRow.length ? addRow : []
      })
      .then(async (newMsg) => {
        if (payload.embed.reactions) {
          await database.messageBuilder.update({
            where: { messageId: newMsg.id },
            data: {
              responses: JSON.stringify(payload.embed.reactions)
            }
          })
        }

        await redis.del(`guild_${payload.guild_id}`);
        socket.send(`guild_${payload.guild_id}`, {
          type: 'embed',
          msg: { user_id: payload.user_id, success: true, message_id: newMsg.id },
        });
      })
      .catch((err) => {
        console.warn(err);
        socket.send(`guild_${payload.guild_id}`, {
          type: 'embed',
          msg: { user_id: payload.user_id, success: false, error: err.toString().includes("DiscordRESTError") ? err.toString() : "Internal Error" },
        });
      });
  }
}
