const Eris = require("eris");
const SSE = require("express-sse");
const fs = require("fs");

const config = require("./config");
const bot = require("./bot");
const Queue = require("./utils/queue");
const utils = require("./utils/utils");
const componentsV2 = require("./utils/componentsV2");
const blocked = require("./data/blocked");
const threads = require("./data/threads");

const reply = require("./modules/reply");
const alert = require("./modules/alert");
const role = require("./modules/role");
const purge = require("./modules/purge");
const close = require("./modules/close");
const snippets = require("./modules/snippets");
const logs = require("./modules/logs");
const hide = require("./modules/hide");
const move = require("./modules/move");
const block = require("./modules/block");
const suspend = require("./modules/suspend");
const webserver = require("./modules/webserver");
const typingProxy = require("./modules/typingProxy");
const version = require("./modules/version");
const newthread = require("./modules/newthread");
const notes = require("./modules/notes");
const idcmd = require("./modules/id");
const ping = require("./modules/ping");
const restart = require("./modules/restart");
const info = require("./modules/info");
const setavatar = require("./modules/setavatar");
const dmlink = require("./modules/dmlink");
const stats = require("./modules/stats");
const say = require("./modules/say");
const modformat = require("./modules/modformat");
const resetlang = require("./modules/resetlang");
const userlogs = require("./modules/userlogs");
const activityModule = require("./modules/activity");

const attachments = require("./data/attachments");
const userLanguages = require("./data/userLanguages");
const { ACCIDENTAL_THREAD_MESSAGES } = require("./utils/constants");
const { mainGuildId } = require("./config");

const messageQueue = new Queue();
const awaitingOpen = new Map();
// const redirectCooldown = new Map();
const interactionList = new Map();
const sse = new SSE();
let webInit = false;

// Once the bot has connected, set the bot status & activity
bot.on("ready", () => {
  bot.editStatus(null, {
    name: config.status ?? "DM me to contact staff!",
    type: 0
  });

  console.log("Connected! Now listening to DMs.");

  const data = updateSSE();

  sse.updateInit({
    users: data.users,
    roles: data.roles,
    channels: data.channels
  });

  if (!webInit && config.port && config.port > 0) {
    webserver(bot, sse);
    webInit = true;
  }
});

bot.on("guildAvailable", guild => {
  if (guild.id !== config.mainGuildId) return;
  if (webInit === true) return;

  console.log("Registering main guild.");

  const data = updateSSE();

  sse.updateInit({
    users: data.users,
    roles: data.roles,
    channels: data.channels
  });

  if (!webInit && config.port && config.port > 0) {
    webserver(bot, sse);
    webInit = true;
  }
});

bot.on("error", (e) => process.emit("unhandledRejection", e, Promise.resolve()));

/**
 * When a moderator posts in a modmail thread...
 * 1) If alwaysReply is enabled, reply to the user
 * 2) If alwaysReply is disabled, save that message as a chat message in the thread
 */
bot.on("messageCreate", async msg => {
  if (!msg.guildID || msg.author.bot) return;
  if (!(await utils.messageIsOnInboxServer(msg))) return;
  if (!utils.isStaff(msg.member) && !utils.isCommunityTeam(msg.member)) return; // Only run if messages are sent by moderators (and now ct too) to avoid a ridiculous number of DB calls

  // Lance $ping command

  if (utils.isStaff(msg.member) && msg.content === "$ping") {
    let start = Date.now();
    return bot.createMessage(msg.channel.id, "Pong!")
      .then(m => {
        let diff = (Date.now() - start);
        return m.edit(`Pong! \`${diff}ms\``);
      });
  }

  const thread = await threads.findByChannelId(msg.channel.id);
  if (!thread) return;

  if (msg.content.startsWith(config.prefix) || msg.content.startsWith(config.snippetPrefix)) {
    // Save commands as "command messages"
    if (msg.content.startsWith(config.snippetPrefix)) return; // Ignore snippets
    thread.saveCommandMessage(msg, sse);
  } else if (config.alwaysReply) {
    // AUTO-REPLY: If config.alwaysReply is enabled, send all chat messages in thread channels as replies

    if (msg.attachments.length) await attachments.saveAttachmentsInMessage(msg);
    await thread.replyToUser(msg.member, msg.content.trim(), msg.attachments, config.alwaysReplyAnon, sse);
    msg.delete();
  }
  // Don't save chat messages that aren't sent to the user - only log messages that are actually sent (TO_USER)
});

/**
 * When we get a private message...
 * 1) Find the open modmail thread for this user, or create a new one
 * 2) Post the message as a user reply in the thread
 */
bot.on("messageCreate", async msg => {
  if (msg.author.bot || !(msg.type === 0 || msg.type === 19)) return; // Ignore bots & everything that isn't an actual message
  if (msg.guildID) return; // Ignore messages sent to a guild

  // Prevent duplicate message processing
  const messageKey = msg.channel.id + '_' + msg.id;
  if (awaitingOpen.has(messageKey)) return;
  awaitingOpen.set(messageKey, Date.now());

  const isBlocked = await blocked.isBlocked(msg.author.id);

  if (isBlocked) return;
  if (msg.content.length > 1900) return bot.createMessage(msg.channel.id, `Your message is too long to be recieved by BadBot Modmail. Please shorten it! (${msg.content.length}/1900)`);

  // Private message handling is queued so e.g. multiple message in quick succession don't result in multiple channels being created

  // Clean up expired entries (older than 5 minutes) and keep map size manageable
  const now = Date.now();
  const expireTime = 300000; // 5 minutes
  if (awaitingOpen.size > 100 || Math.random() < 0.1) { // 10% chance to cleanup on each message
    for (const [key, timestamp] of awaitingOpen.entries()) {
      if (now - timestamp > expireTime) {
        awaitingOpen.delete(key);
      }
    }
    // If still too large, remove oldest entries
    if (awaitingOpen.size > 100) {
      const entries = Array.from(awaitingOpen.entries()).sort((a, b) => a[1] - b[1]);
      entries.slice(0, 50).forEach(([key]) => awaitingOpen.delete(key));
    }
  }

  messageQueue.add(async () => {
    let thread = await threads.findOpenThreadByUserId(msg.author.id);

    // Check user language preference
    let userLang = await userLanguages.getUserLanguage(msg.author.id);

    // If no language set, show language selection (Components V2 layout)
    if (!userLang && !thread) {
      const payload = {
        components: [
          {
            type: 17,
            components: [
              { type: 10, content: "## BadBot Support" },

              { type: 10, content: "Please select your native language to continue" },

              {
                type: 1,
                components: [
                  { type: 2, style: 3, label: "🇺🇸 English", custom_id: "lang_en" }
                ]
              },

              { type: 14 },

              { type: 10, content: "**يرجى اختيار لغتك الام للمتابعة**" },

              {
                type: 1,
                components: [
                  { type: 2, style: 3, label: "🇸🇦 العربية", custom_id: "lang_ar" }
                ]
              },

              { type: 14 },

              {
                type: 1,
                components: [
                  { type: 2, style: 3, label: "🌍 Other Language", custom_id: "lang_other" }
                ]
              }
            ]
          }
        ]
      };

      // Fallback embed for Eris clients (do not include this when sending the V2 payload)
      const fallbackEmbed = {
        color: 0x5865F2,
        author: {
          name: "BadBot Support",
          icon_url: "https://probot.io/static/media/probot_logo.png"
        },
        title: "Language Selection",
        description: "Please select your preferred language to continue.\n\nيرجى اختيار لغتك المفضلة للمتابعة.",
        thumbnail: {
          url: "https://cdn.discordapp.com/emojis/1073248543028404224.webp"
        },
        footer: { text: "BadBot Modmail System" },
        timestamp: new Date()
      };

      try {
        await componentsV2.sendComponentsV2Message(msg.channel.id, payload);
      } catch (err) {
        console.error("[componentsV2] Failed to send V2 components message:", err);
        // Fallback to Eris send to avoid breaking UX in older environments
        await bot.createMessage(msg.channel.id, { embeds: [fallbackEmbed] });
      }
      return;
    }

    // Check message length for new threads (must have content OR attachments)
    const hasContent = msg.content && msg.content.trim().length > 0;
    const hasAttachments = msg.attachments && msg.attachments.length > 0;
    if (!thread && (!hasContent || (hasContent && msg.content.length < (config.minMessageLength || 20))) && !hasAttachments) {
      const minLength = config.minMessageLength || 20;
      const currentLength = msg.content.length;
      const remaining = minLength - currentLength;
      
      const minLengthText = userLang === utils.LANG_AR ? `${minLength} حرف` : `${minLength} characters`;
      const currentLengthText = userLang === utils.LANG_AR ? `${currentLength} حرف` : `${currentLength} characters`;
      const remainingText = userLang === utils.LANG_AR ? `${remaining} حرف` : `${remaining} characters`;

      const descriptionText = userLang === utils.LANG_AR
        ? "لمساعدتك بشكل أسرع، يرجى تزويدنا بمزيد من المعلومات حول مشكلتك."
        : "To help you faster, please provide more information about your issue.";

      const instructionText = userLang === utils.LANG_AR
        ? "يجب أن تتضمن رسالتك:\n- وصف المشكلة\n- الخطوات التي قمت بها\n- أي رسائل خطأ ظهرت لك"
        : "Your message should include:\n- What problem you're experiencing\n- What steps you've already tried\n- Any error messages you received";

      const statusText = userLang === utils.LANG_AR
        ? `الحد الأدنى المطلوب: ${minLengthText}\nرسالتك الحالية: ${currentLengthText}\nالمتبقي: ${remainingText}`
        : `Minimum required: ${minLengthText}\nYour message: ${currentLengthText}\nRemaining: ${remainingText}`;

      const payload = {
        components: [
          {
            type: 17,
            components: [
              { type: 10, content: "## BadBot Support" },
              { type: 10, content: "### More Details Needed" },
              { type: 14 },
              { type: 10, content: descriptionText },
              { type: 10, content: instructionText },
              { type: 14 },
              { type: 10, content: statusText }
            ]
          }
        ]
      };

      try {
        await componentsV2.sendComponentsV2Message(msg.channel.id, payload);
      } catch (err) {
        console.error("[componentsV2] Failed to send insufficient-info Components V2 message:", err);
        // Fallback to legacy embed
        const warningEmbed = {
          color: 0xED4245,
          author: {
            name: "BadBot Support",
            icon_url: "https://probot.io/static/media/probot_logo.png"
          },
          title: userLang === utils.LANG_AR ? "معلومات غير كافية" : "Insufficient Information",
          description: userLang === utils.LANG_AR 
            ? `لمساعدتك بشكل أفضل، نحتاج إلى مزيد من التفاصيل حول مشكلتك.\n\nيرجى كتابة رسالة أطول تتضمن:\n• وصف المشكلة\n• الخطوات التي قمت بها\n• أي رسائل خطأ ظهرت لك`
            : `To assist you better, we need more details about your issue.\n\nPlease write a longer message that includes:\n• Description of the problem\n• Steps you've taken\n• Any error messages you received`,
          fields: [
            {
              name: userLang === utils.LANG_AR ? "الحد الأدنى المطلوب" : "Minimum Required",
              value: `\`${minLength}\` ${userLang === utils.LANG_AR ? "حرف" : "characters"}`,
              inline: true
            },
            {
              name: userLang === utils.LANG_AR ? "رسالتك الحالية" : "Your Message",
              value: `\`${currentLength}\` ${userLang === utils.LANG_AR ? "حرف" : "characters"}`,
              inline: true
            },
            {
              name: userLang === utils.LANG_AR ? "المتبقي" : "Remaining",
              value: `\`${remaining}\` ${userLang === utils.LANG_AR ? "حرف" : "characters"}`,
              inline: true
            }
          ],
          footer: {
            text: "BadBot Modmail System"
          },
          timestamp: new Date()
        };

        await bot.createMessage(msg.channel.id, { embeds: [warningEmbed] });
      }
      return;
    }

    // New thread
    if (!thread) {
      const opening = awaitingOpen.get(msg.channel.id);

      if (opening) {
        const timestamp = Date.now();

        if (timestamp - opening.timestamp > 300000) {
          awaitingOpen.delete(msg.channel.id);
        } else {
          if (timestamp - opening.lastWarning < 10000) return;

          opening.lastWarning = timestamp;
          awaitingOpen.set(msg.channel.id, opening);

          return bot.createMessage(msg.channel.id, "Please press one of the options provided before sending anymore messages!");
        }
      }

      // Ignore messages that shouldn't usually open new threads, such as "ok", "thanks", etc.

      if (config.ignoreAccidentalThreads && msg.content && ACCIDENTAL_THREAD_MESSAGES.includes(msg.content.trim().toLowerCase())) return;
      if (config.autoResponses && config.autoResponses.length && msg.content) {
        const result = config.autoResponses.filter(o => o).find(o => {
          const doesMatch = (o, match) => {
            let text;

            if (o.matchStart) {
              if (!msg.content.toLowerCase().startsWith(match.toLowerCase())) return false;
              return true;
            }

            if (o.wildcard) {
              text = `.*${utils.regEscape(match)}.*`;
            } else {
              text = `^${utils.regEscape(match)}$`;
            }

            return msg.content.match(new RegExp(text, "i"));
          };

          if (Array.isArray(o.match)) {
            for (let m of o.match) {
              if (doesMatch(o, m)) return true;
            }
          } else {
            return doesMatch(o, o.match);
          }
        });

        if (result) {
          return bot.createMessage(msg.channel.id, result.response);
        }
      }

      awaitingOpen.set(msg.channel.id, msg);

      // Get opening message based on user language
      const openingMsg = userLang === utils.LANG_AR ? (config.openingMessageAr || config.openingMessage) : config.openingMessage;

      const payload = {
        content: openingMsg,
        components: [{
          type: 1,
          components: [
            {
              type: 2,
              custom_id: "threadopen:support",
              style: 1,
              label: userLang === utils.LANG_AR ? "دعم BadBot" : "BadBot Support"
            },
            {
              type: 2,
              custom_id: "threadopen:premium",
              style: 1,
              label: userLang === utils.LANG_AR ? "مشاكل الاشتراك/الدفع" : "Subscription/Payment Issues"
            },
            {
              type: 2,
              custom_id: "threadopen:moderation",
              style: 1,
              label: userLang === utils.LANG_AR ? "تواصل مع فريق الإشراف" : "Moderation Help"
            },
            {
              type: 2,
              custom_id: "threadopen:noFuckingClue",
              style: 1,
              label: userLang === utils.LANG_AR ? "أخرى" : "Other"
            }
          ]
        }, {
          type: 1,
          components: [
            {
              type: 2,
              custom_id: "threadopen:cancel",
              style: 4,
              label: userLang === utils.LANG_AR ? "إلغاء" : "Cancel Thread"
            }
          ]
        }]
      };

      return bot.createMessage(msg.channel.id, payload);
    }

    await thread.receiveUserReply(msg, sse);
  });
});

/**
 * When a message is edited...
 * 1) If that message was in DMs, and we have a thread open with that user, post the edit as a system message in the thread
 * 2) If that message was moderator chatter in the thread, update the corresponding chat message in the DB
 */
bot.on("messageUpdate", async (msg, oldMessage) => {
  if (!msg || !msg.author || msg.author.bot) return;
  if (await blocked.isBlocked(msg.author.id)) return;

  // Old message content doesn't persist between bot restarts
  const oldContent = oldMessage && oldMessage.content || "*Unavailable due to bot restart*";
  const newContent = msg.content;

  // Ignore bogus edit events with no changes
  if (newContent.trim() === oldContent.trim()) return;

  // 1) Edit in DMs
  if (!msg.guildID) {
    const thread = await threads.findOpenThreadByUserId(msg.author.id);

    if (!thread) return;
    if (msg.content.length > 1900) return bot.createMessage(msg.channel.id, `Your edited message (<${utils.discordURL("@me", msg.channel.id, msg.id)}>) is too long to be recieved by Dave. (${msg.content.length}/1900)`);

    const oldThreadMessage = await thread.getThreadMessageFromDM(msg);
    const editMessage = `**EDITED <${utils.discordURL(mainGuildId, thread.channel_id, oldThreadMessage.thread_message_id)}>:**\n${newContent}`;
    const newThreadMessage = await thread.postSystemMessage(editMessage);

    thread.updateChatMessage(msg, newThreadMessage);
  }

  // 2) Edit in the thread
  else if ((await utils.messageIsOnInboxServer(msg)) && (utils.isStaff(msg.member) || utils.isCommunityTeam(msg.member))) {
    const thread = await threads.findOpenThreadByChannelId(msg.channel.id);
    if (!thread) return;

    thread.updateChatMessage(msg, msg);
  }
});

/**
 * When a staff message is deleted in a modmail thread, delete it from the database as well
 */
bot.on("messageDelete", async msg => {
  if (!msg.member) return; // Eris 0.15.0
  if (!utils.isStaff(msg.member) && !utils.isCommunityTeam(msg.member)) return; // Only to prevent unnecessary DB calls, see first messageCreate event

  const thread = await threads.findOpenThreadByChannelId(msg.channel.id);
  if (!thread) return;

  deleteMessage(thread, msg);
});

/**
 * Bulk delete messages from the DB when a modmail thread is purged
 */
bot.on("messageDeleteBulk", async messages => {
  const { channel, member } = messages[0];

  if (!member) return;
  if (!utils.isStaff(member) && !utils.isCommunityTeam(member)) return; // Same as above

  const thread = await threads.findOpenThreadByChannelId(channel.id);
  if (!thread) return;

  for (let msg of messages) {
    deleteMessage(thread, msg);
  }
});

/**
 * If a modmail thread is manually deleted, close the thread automatically
 */
bot.on("channelDelete", async (channel) => {
  if (!(channel instanceof Eris.TextChannel)) return;
  // Only process deletions from configured inbox servers (support multiple configured IDs)
  const inboxIds = Array.isArray(config.inboxServerIds) && config.inboxServerIds.length > 0 ? config.inboxServerIds : [];
  if (!inboxIds.includes(channel.guild.id)) return;

  const thread = await threads.findOpenThreadByChannelId(channel.id);
  if (thread) {
    await thread.close(bot.user, false, sse);

    const logUrl = await thread.getLogUrl();
    utils.postLog(thread, bot.user, logUrl, "Thread channel deleted.");
  }
});

// NOTE New interaction handling. May or may not break

bot.on("interactionCreate", async (interaction) => {
  if (interaction.type !== 3 && interaction.type !== 5) {
    utils.postInteractionError(interaction, "Unknown Interaction. Please try again, If this issue persists let a staff member know.", null, true);
    throw new Error("Unknown/unhandled interaction type: " + interaction.type);
  }

  const rawInteractionId = (interaction.data.values?.[0] || interaction.data.custom_id || "");
  let interactionName, customID;

  if (rawInteractionId.includes(":")) {
    [interactionName, customID] = rawInteractionId.split(":");
  } else if (rawInteractionId.includes("_")) {
    [interactionName, customID] = rawInteractionId.split("_");
  } else {
    interactionName = rawInteractionId;
    customID = null;
  }

  if (!interactionName || !customID) {
    utils.postInteractionError(interaction, "Unknown Interaction. Please try again, If this issue persists let a staff member know.", null, true);
    throw new Error("Invalid custom_id value: " + (interaction.data.custom_id || rawInteractionId));
  }

  if (!interactionList.has(interactionName)) {
    utils.postInteractionError(interaction, "Unknown Interaction. Please try again, If this issue persists let a staff member know.", null, true);
    throw new Error("Unknown Interaction Name: " + interactionName);
  }

  const interact = interactionList.get(interactionName);
  if (Array.isArray(interact.type) ? !interact.type.includes(interaction.type) : interact.type !== interaction.type) {
    utils.postInteractionError(interaction, "Something went wrong. Please try again, If this issue persists let a staff member know.", null, true);
    throw new Error(`Mismatched interaction type for ${interactionName}. Expected: ${interact.type}. Received ${interaction.type}`);
  }

  try {
    await interact.handler(interaction, customID, sse);
  } catch (error) {
    awaitingOpen.delete(interaction.message.channel.id); // In case an error occurs in DM, allows user to immediately send another message
    if (!interaction.acknowledged) {
      utils.postInteractionError(interaction, "Something went wrong. Please try again, If this issue persists let a staff member know.", null, true);
    } else {
      interaction.createFollowup({
        content: "Something went wrong.",
        flags: 64
      });
    }
    throw error;
  }
});

/**
 * Create a new thread
 * @param {Eris.Interaction} interaction Response of the interaction
 * @param {Eris.Message} originalMsg Original object of the message sent to trigger the interactions to appear
 * @param {String} systemMsg The message which should first be sent when opening a new thread, before sending the users actual content
 * @param {String} clicked The button the user clicked (This will be removed in a future update, when it won't be needed anymore. For now, it's helpful to understand what button the user pressed)
 */
async function createThreadFromInteraction(interaction, originalMsg, systemMsg, clicked) {
  let thread;

  try {
    thread = await threads.createNewThreadForUser(originalMsg.author, clicked);
    if (!interaction.acknowledged) await interaction.acknowledge({
      type: 6
    });
  } catch (error) {
    console.error(`[ERROR] Failed to create thread for ${originalMsg.author.username} (${originalMsg.author.id}):`, error.message);
    console.error('[ERROR] Stack trace:', error.stack);

    if (error.code === 50035 && error.message.includes("words not allowed")) {
      utils.postErrorLog(`Tried to open a thread with ${originalMsg.author.username} (${originalMsg.author.id}) but failed due to a restriction on channel names for servers in Server Discovery`);
      return utils.postInteractionError(interaction, "Thread was unable to be opened - please change your username and try again!");
    }
    utils.postErrorLog(`\`\`\`js\nError creating modmail channel for ${originalMsg.author.username}!\n${error.stack}\n\`\`\``);
    return utils.postInteractionError(interaction, "Thread was unable to be opened due to an unknown error. If this persists, please contact a member of the staff team!");
  }

  sse.send({ thread }, "threadOpen");

  if (systemMsg) {
    await thread.postSystemMessage(systemMsg, true);
  }

  await thread.receiveUserReply(originalMsg, sse);
}

function updateSSE() {
  const data = { users: [], roles: [], channels: [] };
  const guild = bot.guilds.get(config.mainGuildId);

  if (guild) {
    for (let member of guild.members.values())
      data.users.push({ id: member.id, name: member.username });

    for (let role of guild.roles.values())
      data.roles.push({ id: role.id, name: role.name, color: role.color });

    for (let channel of guild.channels.values())
      data.channels.push({ id: channel.id, name: channel.name });
  }

  return data;
}

function loadInteractions() {
  console.log("Loading interactions...");

  const dir = __dirname + "/./interactions";
  const list = fs.readdirSync(dir);

  for (let i of list) {
    const file = dir + "/" + i;

    if (!fs.statSync(file).isDirectory()) {
      i = require(file);

      if (!i.name || !i.type || !i.handler) {
        console.error(`Interaction ${i.name} needs a name, interaction type, and handler!`);
        continue;
      }

      if (interactionList.has(i.name)) {
        console.warn(`Interaction ${i.name} already registered!`);
        continue;
      }

      interactionList.set(i.name, i);
    }
  }
}

/**
 * @param {import('./data/Thread')} thread
 * @param {Eris.Message} msg
 */
async function deleteMessage(thread, msg) {
  if (!msg.author) return;
  if (msg.author.bot) return;
  if (!(await utils.messageIsOnInboxServer(msg))) return;
  if (!utils.isStaff(msg.member) && !utils.isCommunityTeam(msg.member)) return;

  thread.deleteChatMessage(msg.id);
}

module.exports = {
  createThreadFromInteraction,
  awaitingOpen,
  async start() {
    // Connect to Discord
    console.log("Connecting to Discord...");
    await bot.connect();

    // Load modules
    console.log("Loading modules...");
    reply(bot, sse);
    alert(bot);
    role(bot);
    purge(bot);
    close(bot, sse);
    snippets(bot);
    logs(bot);
    hide(bot);
    move(bot);
    block(bot);
    suspend(bot);
    typingProxy(bot);
    version(bot);
    newthread(bot, sse);
    notes(bot);
    idcmd(bot);
    ping(bot);
    restart(bot);
    info(bot);
    setavatar(bot);
    dmlink(bot);
    stats(bot);
    say(bot);
    modformat(bot);
    resetlang(bot);
    userlogs(bot);
    activityModule(bot);

    // Load interactions

    loadInteractions();
  }
};
