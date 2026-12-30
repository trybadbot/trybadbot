const Eris = require("eris");
const moment = require("moment");
const publicIp = require("public-ip");
const fs = require("fs");
const knex = require("../knex");
const bot = require("../bot");
const config = require("../config");
const componentsV2 = require("./componentsV2");
const attachments = require("../data/attachments");
const constants = require("./constants");

class BotError extends Error { }

const userMentionRegex = /^<@!?([0-9]+?)>$/;

// Language constants
const LANG_AR = "ar";
const LANG_EN = "en";

/**
 * Safely resolve a role from a guild supporting both Eris and discord.js shapes.
 * @param {Object} guild
 * @param {String} roleId
 * @returns {Object|null} role or null
 */
function getRoleSafe(guild, roleId) {
  if (!guild || !roleId) return null;
  try {
    if (guild.roles && typeof guild.roles.get === "function") {
      return guild.roles.get(roleId) || null;
    }
    if (guild.roles && guild.roles.cache && typeof guild.roles.cache.get === "function") {
      return guild.roles.cache.get(roleId) || null;
    }
    // fallback: try iterable roles
    if (guild.roles && typeof guild.roles.find === "function") {
      return guild.roles.find(r => r && (r.id === roleId || r.id == roleId)) || null;
    }
  } catch (e) {
    // ignore and return null
  }
  return null;
}

let inboxGuild = null;
let mainGuild = null;
let logChannel = null;

/**
 * @returns {Promise<Eris.Guild>}
 */
async function getInboxGuild(client = bot) {
  if (inboxGuild && inboxGuild.client === client) return inboxGuild;

  // Support multiple inbox server IDs via config.inboxServerIds (preferred).
  const serverIds = Array.isArray(config.inboxServerIds) && config.inboxServerIds.length > 0
    ? config.inboxServerIds
    : [];

    if (!serverIds.length) {
    throw new BotError("No inbox server IDs configured (config.inboxServerIds).");
  }

  // Try to find the first guild the bot is actually a member of.
  for (const id of serverIds) {
    if (!id) continue;
    // Prefer cached guilds
    const cached = client.guilds.find(g => g.id === id);
    if (cached) {
      inboxGuild = cached;
      return inboxGuild;
    }
    // Fall back to REST fetch (may succeed if in guild but not cached)
    try {
      const restGuild = await client.getRESTGuild(id).catch(() => null);
      if (restGuild) {
        inboxGuild = restGuild;
        return inboxGuild;
      }
    } catch (e) {
      // ignore and try next
    }
  }

  throw new BotError(`The bot is not present in any configured inbox server. Tried: ${JSON.stringify(serverIds)}`);
}

/**
 * @returns {Promise<Eris.Guild>}
 */
async function getMainGuild() {
  if (!mainGuild) mainGuild = bot.guilds.find(g => g.id === config.mainGuildId);
  if (!mainGuild) mainGuild = await bot.getRESTGuild(config.mainGuildId).catch(() => { });
  if (!mainGuild) console.warn("[WARN] The bot is not on the main server! If this is intentional, you can ignore this warning.");
  return mainGuild;
}

/**
 * Returns the designated log channel, or the default channel if none is set
 * @returns {Promise<Eris.TextChannel>}
 */
async function getLogChannel() {
  const inboxGuild = await getInboxGuild();

  if (!config.logChannelId) {
    logChannel = inboxGuild.channels.get(inboxGuild.id);
  } else if (!logChannel) {
    logChannel = inboxGuild.channels.get(config.logChannelId);
  }

  if (!logChannel) {
    logChannel = await bot.getRESTChannel(config.logChannelId || inboxGuild.id).catch(() => {
      throw new BotError("Log channel not found!");
    });
  }

  return logChannel;
}

/**
 * Posts an info embed to an interaction
 * @param {Eris.ComponentInteraction} interaction the interaction to respond to
 * @param {String} text the message to send
 * @param {Eris.Component} component the compnent to add to the message
 * @param {Boolean} ephemeral Whether the message should be ephemeral
 */
function postInteractionInfo(interaction, text, component, ephemeral = false) {
  const daveInfo = {
    embeds: [{
      color: 0x337FD5,
      description: `<:a_smile:950381514401665024> ${text}`,
    }]
  };
  if (component) {
    daveInfo.components = component;
  }
  if (ephemeral === true) {
    daveInfo.flags = 64;
  }
  interaction.createMessage(daveInfo);
}

/**
 * Posts an error embed to an interaction
 * @param {Eris.ComponentInteraction} interaction the interaction to respond to
 * @param {String} text the message to send
 * @param {Eris.Component} component the compnent to add to the message
 * @param {Boolean} ephemeral Whether the message should be ephemeral
 */
async function postInteractionError(interaction, text, component, ephemeral = false) {
  const daveError = {
    embeds: [{
      color: 0xF04947,
      description: `<:r_x:1081103826397958216> ${text}`,
    }]
  };
  if (component) {
    daveError.components = component;
  }
  if (ephemeral === true) {
    daveError.flags = 64;
  }
  try {
    await interaction.acknowledge();
  } catch (e) {
    // Interaction may already be acknowledged
  }
  await interaction.createFollowup(daveError);
}

/**
 * Posts a success embed to an interaction
 * @param {Eris.ComponentInteraction} interaction the interaction to respond to
 * @param {String} text the message to send
 * @param {Eris.Component} component the compnent to add to the message
 * @param {Boolean} ephemeral Whether the message should be ephemeral
 */
async function postInteractionSuccess(interaction, text, component, ephemeral = false) {
  const daveSuccess = {
    embeds: [{
      color: 0x43B581,
      description: `<:r_tick:1081103616175259690> ${text}`,
    }]
  };
  if (component) {
    daveSuccess.components = component;
  }
  if (ephemeral === true) {
    daveSuccess.flags = 64;
  }
  await interaction.acknowledge();
  try {
    await interaction.acknowledge();
  } catch (e) {
    // Interaction may already be acknowledged
  }
  await interaction.createFollowup(daveSuccess);
}

/**
 * Posts an info embed to a thread
 * @param {Thread} thread the thread the log is referencing
 * @param {String} text the message to send
 * @param {Eris.Component} component the compnent to add to the message
 * @param {Eris.Message} msg the message object
 */
function postInfo(thread, text, component, msg) {
  const daveInfo = {
    embeds: [{
      color: 0x337FD5,
      description: `<:a_smile:950381514401665024> ${text}`,
    }]
  };
  if (component) {
    daveInfo.components = component;
  }
  postSystemMessageWithFallback(msg ? msg.channel : thread.channel_id, thread, daveInfo, true);
}

/**
 * Posts an error embed to a thread
 * @param {Thread} thread the thread the log is referencing
 * @param {String} text the message to send
 * @param {Eris.Component} component the compnent to add to the message
 * @param {Eris.Message} msg the message object
 */
function postError(thread, text, component, msg) {
  const daveError = {
    embeds: [{
      color: 0xF04947,
      description: `<:r_x:1081103826397958216> ${text}`,
    }]
  };
  if (component) {
    daveError.components = component;
  }
  postSystemMessageWithFallback(msg ? msg.channel : thread.channel_id, thread, daveError);
}

/**
 * Posts a success embed to a thread
 * @param {Thread} thread the thread the log is referencing
 * @param {String} text the message to send
 * @param {Eris.Component} component the compnent to add to the message
 * @param {Eris.Message} msg the message object
 */
function postSuccess(thread, text, component, msg) {
  const daveSuccess = {
    embeds: [{
      color: 0x43B581,
      description: `<:r_tick:1081103616175259690> ${text}`,
    }]
  };
  if (component) {
    daveSuccess.components = component;
  }
  postSystemMessageWithFallback(msg ? msg.channel : thread.channel_id, thread, daveSuccess);
}

/**
 * Posts a thread log in log channel
 * @param {Thread} thread the thread the log is referencing
 * @param {Eris.Member} moderator the moderator that executed the log
 * @param {String} logLink the url of the thread
 * @param {String} reason reason the thread was closed, if automatic
 */
function postLog(thread, moderator, logLink, reason) {
  const friendlyLabel = thread && thread.friendly_id ? `Thread #${thread.friendly_id}` : `Thread`;
  const threadIdentifier = thread && thread.friendly_id ? `#${thread.friendly_id}` : thread?.id;

  const baseEmbed = {
    author: { name: `Thread Closed | ${thread.user_name}` },
    color: 0x337FD5,
    timestamp: new Date(),
    footer: { text: `UserID: ${thread.user_id}` },
    fields: [
      { name: "User", value: `<@${thread.user_id}>`, inline: true },
      { name: "Moderator", value: `${moderator.mention}`, inline: true },
      {
        name: friendlyLabel,
        value: `${threadIdentifier ? `\`${threadIdentifier}\`\n` : ""}[Log Link](${logLink})`,
        inline: true
      }
    ]
  };

  if (reason) {
    baseEmbed.fields.push({ name: "Reason", value: `${reason}`, inline: true });
  }

  const logData = { embeds: [baseEmbed] };
  // Convert embed-based thread log into Components V2 panel and send to the thread log channel
  (async () => {
    try {
      const logChannelId = config.logChannelId;
      if (!logChannelId) {
        console.warn("[postLog] logChannelId not configured; skipping thread log.");
        return;
      }

      // Determine HTML log URL (hosted or fallback)
      const htmlUrl = await (async () => {
        try {
          return await thread.getLogUrl();
        } catch (e) {
          return null;
        }
      })();

      // Build components payload preserving the same info as the embed
      const components = [
        { type: 10, content: `🔒 **Thread Closed | ${thread.user_name}**` },
        { type: 14 },

        { type: 10, content: `**User:** <@${thread.user_id}>` },
        { type: 10, content: `**Moderator:** ${moderator.mention}` },
        { type: 10, content: `**${friendlyLabel}:** \`${threadIdentifier}\`` },

        // Only include the reason and surrounding divider when a reason exists
        ...(reason ? [
          { type: 14 },
          { type: 10, content: `**Reason:** ${reason}` }
        ] : []),

        { type: 14 },
        { type: 10, content: `**User ID:** ${thread.user_id}` },
        // { type: 10, content: `${new Date().toLocaleString()}` }
      ];

      const payload = {
        components: [
          {
            type: 17,
            components
          }
        ]
      };

      // 1) Upload the transcript HTML as a real file attachment message (Eris file upload),
      //    so Discord displays it as a downloadable file.
      try {
        const logFilePath = thread.getLogFilePath && typeof thread.getLogFilePath === "function" ? thread.getLogFilePath() : null;
        if (logFilePath && fs.existsSync(logFilePath)) {
          const fileName = thread && thread.friendly_id ? `thread-${thread.friendly_id}.html` : `${thread.id}.html`;
          const fileBuffer = fs.readFileSync(logFilePath);
          try {
            await bot.createMessage(logChannelId, {
              content: `📄 Transcript for ${friendlyLabel} ${threadIdentifier ? `\`${threadIdentifier}\`` : ""}`
            }, { file: fileBuffer, name: fileName });
          } catch (err) {
            // If Eris createMessage with file fails, log and continue to send panel
            console.error("[postLog] Failed to upload transcript file message:", err);
          }
        } else {
          // If file not found locally, as a fallback post the hosted htmlUrl (no file)
          if (htmlUrl) {
            try {
              await bot.createMessage(logChannelId, { content: `📄 Transcript: ${htmlUrl}` });
            } catch (err) {
              console.error("[postLog] Failed to post transcript URL fallback message:", err);
            }
          }
        }
      } catch (err) {
        console.error("[postLog] Error while preparing transcript upload:", err);
      }

      // 2) Now send the Components V2 panel as a separate message (no file attached)
      try {
        const panelMsg = await componentsV2.sendComponentsV2Message(logChannelId, payload);
        // Save panel message id in DB so getLogUrl can point to this panel
        if (panelMsg && panelMsg.id && thread && thread.id) {
          try {
            await knex("threads").where("id", thread.id).update({ log_message_id: panelMsg.id });
          } catch (err) {
            console.error("[postLog] Failed to save log message ID for thread:", err);
          }
        }
      } catch (err) {
        console.error("[postLog] Failed to send thread Components V2 panel:", err);
      }
    } catch (err) {
      console.error("[postLog] Failed to send thread Components V2 log:", err);
    }
  })();
}

function postErrorLog(str) {
  getLogChannel().then(c => c.createMessage({
    content: `${getInboxMention()}**Error:** ${str.trim()}`,
    allowedMentions: {
      everyone: false
    }
  }));
}

function handleError(error) {
  if (!config.errorWebhookId || !config.errorWebhookToken) {
    getLogChannel().then(c => c.createMessage("**Error:**\n"
      + `\`\`\`js\n${error.stack}\n\`\`\``));
    return;
  }
  bot.executeWebhook(config.errorWebhookId, config.errorWebhookToken, {
    content: "**Error:**\n"
      + `\`\`\`js\n${error.stack}\n\`\`\``
  }).catch(() => { // If no webhook configs are supplied, promise will be rejected
    getLogChannel().then(c => c.createMessage("**Error:**\n"
      + `\`\`\`js\n${error.stack}\n\`\`\``));
  });
}

/**
 * Returns whether the given member has an administrator role
 * @param {Eris.Member} member
 * @returns {boolean}
 */
function isDev(member) {
  return member.user.id === "496941648576643092";
}

function isAdmin(member) {
  if (!config.inboxAdminRoleIDs.length) return false;
  if (!member) return false;
  return member.roles.some((r) => config.inboxAdminRoleIDs.includes(r)) || isDev(member);
}

/**
 * Returns whether the given member is a developer based on user ID
 * @param {Eris.Member} member
 * @returns {boolean}
 */
function isDev(member) {
  return member.user.id === "496941648576643092" ||
         member.user.id === "643530703002140718";
}

/**
 * Returns whether the given member has permission to use modmail commands
 * @param {Eris.Member} member
 * @returns {boolean}
 */
function isStaff(member) {
  if (!config.inboxServerRoleIDs.length) return true;
  if (!member) return false;
  return member.roles.some((r) => config.inboxServerRoleIDs.includes(r)) || isDev(member);
}

/**
 * Returns whether the given member has permission to use some specific modmail commands
 * @param {Eris.Member} member
 * @returns {boolean}
 */
function isCommunityTeam(member) {
  if (!config.inboxCTRoleIDs.length) return true;
  if (!member) return false;
  return member.roles.some((r) => config.inboxCTRoleIDs.includes(r)) || isDev(member);
}

/**
 * Returns whether the given message is on the inbox server
 * @param {Eris.Message} msg
 * @returns {Promise<boolean>}
 */
async function messageIsOnInboxServer(msg) {
  if (!msg.guildID) return false;
  if (msg.guildID !== (await getInboxGuild()).id) return false;
  return true;
}

/**
 * Returns whether the given message is on the main server
 * @param {Eris.Message} msg
 * @returns {Promise<boolean>}
 */
async function messageIsOnMainServer(msg) {
  if (!msg.guildID) return false;
  if (msg.guildID !== (await getMainGuild()).id) return false;
  return true;
}

/**
 * @param attachment
 * @returns {Promise<string>}
 */
async function formatAttachment(attachment) {
  let filesize = attachment.size || 0;
  filesize /= 1024;

  // For testing/development, use direct Discord links instead of self-hosted URLs
  let attachmentUrl;
  if (config.useDirectDiscordLinks) {
    attachmentUrl = attachment.url;
  } else {
    attachmentUrl = await attachments.getUrl(attachment.id, attachment.filename);
  }

  return `**Attachment:** ${attachment.filename} (${filesize.toFixed(1)}KB)\n${attachmentUrl}`;
}

/**
 * Returns the user ID of the user mentioned in str, if any
 * @param {String} str
 * @returns {String|null}
 */
function getUserMention(str) {
  if (!str) return null;

  str = str.trim();

  if (str.match(/^[0-9]+$/)) {
    // User ID
    return str;
  } else {
    let mentionMatch = str.match(userMentionRegex);
    if (mentionMatch) return mentionMatch[1];
  }

  return null;
}

/**
 * Returns the color of the members' highest role which has a color
 * @param {Eris.Member} member
 */
function getUserRoleColor(member) {
  if (!member || !member.roles) return 0;

  const roles = member.roles.map((r) => member.guild.roles.get(r)).sort((a, b) => b.position - a.position) || [];
  const colored = roles.filter((r) => r.color !== 0) || [];

  return colored[0] && colored[0].color;
}

/**
 * Returns the current timestamp in an easily readable form
 * @returns {String}
 */
function getTimestamp(...momentArgs) {
  return moment.utc(...momentArgs).format("[Today] [at] hh:mm A");
}

/**
 * Disables link previews in the given string by wrapping links in < >
 * @param {String} str
 * @returns {String}
 */
function disableLinkPreviews(str) {
  return str.replace(/(^|[^<])(https?:\/\/\S+)/ig, "$1<$2>");
}

/**
 * Returns a URL to the bot's web server
 * @param {String} path
 * @returns {Promise<String>}
 */
async function getSelfUrl(path = "") {
  if (config.url) {
    // Use configured URL (for production/hosting)
    return `${config.url}/${path}`;
  } else {
    const port = config.port || 8890;

    // Auto-detect environment: use public IP for production, localhost for development
    // Check if we're in production by checking NODE_ENV or PRODUCTION env variable
    const isProduction = process.env.NODE_ENV === "production" ||
                         process.env.PRODUCTION === "true";

    if (isProduction) {
      // In production/hosting, try to use public IP
      try {
        const ip = await publicIp.v4();
        return `http://${ip}:${port}/${path}`;
      } catch (e) {
        // Fallback to localhost if public IP fetch fails
        console.warn("[WEBSERVER] Failed to get public IP, using localhost");
        return `http://localhost:${port}/${path}`;
      }
    } else {
      // In development, use localhost
      return `http://localhost:${port}/${path}`;
    }
  }
}

/**
 * Splits array items into chunks of the specified size
 * @param {Array} items
 * @param {Number} chunkSize
 * @returns {Array}
 */
function chunk(items, chunkSize) {
  const result = [];

  for (let i = 0; i < items.length; i += chunkSize) {
    result.push(items.slice(i, i + chunkSize));
  }

  return result;
}

/**
 * Trims every line in the string
 * @param {String} str
 * @returns {String}
 */
function trimAll(str) {
  return str
    .split("\n")
    .map(str => str.trim())
    .join("\n");
}

/**
 * Turns a "delay string" such as "1h30m" to milliseconds
 * @param {String} str
 * @returns {Number}
 */
function convertDelayStringToMS(str) {
  const regex = /^([0-9]+)\s*([dhms])?[a-z]*\s*/;
  let match;
  let ms = 0;

  str = str.trim();

  while (str !== "" && (match = str.match(regex)) !== null) {
    if (match[2] === "d") ms += match[1] * 1000 * 60 * 60 * 24;
    else if (match[2] === "h") ms += match[1] * 1000 * 60 * 60;
    else if (match[2] === "m") ms += match[1] * 1000 * 60;
    else if (match[2] === "s" || !match[2]) ms += match[1] * 1000;

    str = str.slice(match[0].length);
  }

  // Invalid delay string
  if (str !== "") {
    return null;
  }

  return ms;
}

function getInboxMention() {
  if (config.mentionRole == null) return "";
  else if (config.mentionRole === "here") return "@here ";
  else if (config.mentionRole === "everyone") return "@everyone ";
  else return `<@&${config.mentionRole}> `;
}

function awaitPostSystemMessageWithFallback(channel, thread, text) {
  if (thread) {
    return thread.postSystemMessage(text);
  } else {
    return bot.createMessage(channel.id, text);
  }
}

/**
 * @param {Eris.GuildTextableChannel} channel
 * @param {import('./data/Thread')} thread
 * @param {Eris.MessageContent} text
 */
function postSystemMessageWithFallback(channel, thread, text) {
  awaitPostSystemMessageWithFallback(channel, thread, text);
}

/**
 * A normalized way to set props in data models, fixing some inconsistencies between different DB drivers in knex
 * @param {Object} target
 * @param {Object} props
 */
function setDataModelProps(target, props) {
  for (const prop in props) {
    if (!props.hasOwnProperty(prop)) continue;
    // DATETIME fields are always returned as Date objects in MySQL/MariaDB
    if (props[prop] instanceof Date) {
      // ...even when NULL, in which case the date's set to unix epoch
      if (props[prop].getUTCFullYear() === 1970) {
        target[prop] = null;
      } else {
        // Set the value as a string in the same format it's returned in SQLite
        target[prop] = moment.utc(props[prop]).format("YYYY-MM-DD HH:mm:ss");
      }
    } else {
      target[prop] = props[prop];
    }
  }
}

function regEscape(str) {
  return str.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
}

function discordURL(guildID, channelID, messageID) {
  return `https://discord.com/channels/${guildID}/${channelID}/${messageID}`;
}

function paginate(items, nPerPage) {
  if (!items || !items.length) throw new RangeError("Expected an array with elements");

  const chunks = [[]];
  let index = 0;

  for (const i of items) {
    if (chunks[index].length >= nPerPage) {
      index++;
      chunks.push([]);
    }
    chunks[index].push(i);
  }

  return chunks;
}

/**
 * @param {String} text
 */
async function parseText(text) { // TODO Prevent circular references. Current setup is fine for now as nested inline snippets is not currently possible
  const matches = text.match(constants.INLINE_SNIPPET_REGEX); // Get text that should be converted
  if (!matches) return text;

  const fetched = await Promise.all(
    matches
      .filter((v, i, a) => a.indexOf(v) === i) // Remove duplicates
      .map(async (m) => {
        const ret = {
          word: m.replace(constants.REMOVE_INLINE_BRACKETS, ""),
          full: m
        };

        let snippet = await snippets.get(ret.word);
        snippet = snippet && snippet.body;
        ret.content = snippet;
        return ret;
      })
  );

  const noMatch = fetched.filter((s) => !s.content);
  if (noMatch.length) {
    const error = new Error("UNKNOWN_SNIPPETS");
    error.matches = noMatch.map((m) => m.word);
    throw error;
  }

  let toReturn = text;
  for (const s of fetched) {
    toReturn = toReturn.replace(RegExp("(?<!\\\\)" + s.full, "g"), s.content);
  }
  return toReturn;
}

/**
 * Finds an available category for creating a new thread
 * Checks each category in the priority order and returns the first one that has space
 * @returns {Promise<Eris.CategoryChannel|null>}
 */
async function findAvailableCategory() {
  const guild = await getInboxGuild();

  // Determine which category ID list to try in order:
  // 1) config.newThreadCategoryIds (preferred)
  // 2) config.allowedCategories (fallback)
  // 3) config.newThreadCategoryId (legacy single-id fallback)
  const categoryIds = Array.isArray(config.newThreadCategoryIds) && config.newThreadCategoryIds.length > 0
    ? config.newThreadCategoryIds
    : Array.isArray(config.allowedCategories) && config.allowedCategories.length > 0
      ? config.allowedCategories
      : [config.newThreadCategoryId];

  // Allow overriding Discord's hard limit if necessary via config (defaults to 50)
  const maxChannelsPerCategory = Number(config.maxChannelsPerCategory) || 50;

  // Support both Eris and discord.js guild channel collections:
  // - Eris: guild.channels is a Collection-like object with .get and .filter
  // - discord.js: guild.channels.cache is a Collection
  const channelsCollection = (guild.channels && guild.channels.cache) ? guild.channels.cache : guild.channels;

  for (const categoryId of categoryIds) {
    if (!categoryId) continue;

    // Try to resolve the category channel in a few ways to be robust across libs
    let category = null;
    if (!channelsCollection) {
      console.warn(`[WARN] Guild channels collection is unavailable when checking category ${categoryId}`);
      continue;
    }

    if (typeof channelsCollection.get === "function") {
      category = channelsCollection.get(categoryId);
    }
    if (!category && typeof channelsCollection.find === "function") {
      category = channelsCollection.find(c => c && (c.id === categoryId || c.id == categoryId));
    }
    if (!category) {
      // As a last resort, iterate values (covers plain objects / Maps)
      const values = typeof channelsCollection.values === "function"
        ? Array.from(channelsCollection.values())
        : Array.isArray(channelsCollection) ? channelsCollection : Object.values(channelsCollection || {});
      category = values.find(c => c && (c.id === categoryId || c.id == categoryId));
    }

    if (!category) {
      console.warn(`[WARN] Category ${categoryId} not found in guild`);
      continue;
    }

    // Normalize parentID for counting. Prefer `parentID` (Eris) but fall back to `parentId` if necessary.
    // We intentionally use `parentID` terminology when possible to keep compatibility with Eris.
    const getParentID = (ch) => {
      if (!ch) return undefined;
      if (ch.parentID !== undefined) return ch.parentID; // Eris
      if (ch.parentId !== undefined) return ch.parentId; // discord.js fallback
      return undefined;
    };

    // Count channels whose parent is this category.
    // Exclude category channels themselves (type 4 in Eris) and ensure we compare parentID.
    let channelCount = 0;
    if (typeof channelsCollection.filter === "function") {
      try {
        // Prefer using ch.parentID directly where available (Eris)
        channelCount = channelsCollection.filter(ch => {
          const pid = getParentID(ch);
          // Exclude category channels themselves (type 4) and ensure parent matches
          return pid === categoryId && (ch.type === undefined || ch.type !== 4) && ch.id !== categoryId;
        }).length;
      } catch (err) {
        // Some Collection/filter implementations return Collections rather than arrays
        const filtered = Array.from(channelsCollection.values ? channelsCollection.values() : channelsCollection).filter(ch => {
          const pid = getParentID(ch);
          return pid === categoryId && (ch.type === undefined || ch.type !== 4) && ch.id !== categoryId;
        });
        channelCount = filtered.length;
      }
    } else {
      const values = Array.from(channelsCollection.values ? channelsCollection.values() : channelsCollection);
      channelCount = values.filter(ch => {
        const pid = getParentID(ch);
        return pid === categoryId && (ch.type === undefined || ch.type !== 4) && ch.id !== categoryId;
      }).length;
    }

    if (channelCount < maxChannelsPerCategory) {
      console.log(`[INFO] Found available category: ${category.name} (${channelCount}/${maxChannelsPerCategory} channels)`);
      return category;
    } else {
      console.log(`[INFO] Category ${category.name} is full (${channelCount}/${maxChannelsPerCategory} channels)`);
    }
  }

  // No available category found — return null so callers can handle fallback or error
  console.error(`[ERROR] No available categories found. All configured categories are full or unavailable.`);
  return null;
}

module.exports = {
  BotError,

  getInboxGuild,
  getMainGuild,
  getLogChannel,
  getRoleSafe,
  LANG_AR,
  LANG_EN,
  postInteractionInfo,
  postInteractionError,
  postInteractionSuccess,
  postInfo,
  postError,
  postSuccess,
  postLog,
  postErrorLog,
  handleError,

  isDev,
  isAdmin,
  isStaff,
  isCommunityTeam,
  messageIsOnInboxServer,
  messageIsOnMainServer,

  formatAttachment,

  getUserMention,
  getUserRoleColor,
  getTimestamp,
  disableLinkPreviews,
  getSelfUrl,
  convertDelayStringToMS,
  getInboxMention,
  postSystemMessageWithFallback,
  awaitPostSystemMessageWithFallback,

  chunk,
  trimAll,

  setDataModelProps,

  regEscape,
  discordURL,
  paginate,
  parseText,
  findAvailableCategory
};
const Thread = require("../data/Thread");
const snippets = require("../data/snippets");
