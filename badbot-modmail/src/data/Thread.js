const moment = require("moment");
const Eris = require("eris");
const SSE = require("express-sse");
const humanizeDuration = require("humanize-duration");

const fs = require("fs");
const path = require("path");
const bot = require("../bot");
const knex = require("../knex");
const config = require("../config");
const attachments = require("./attachments");
const utils = require("../utils/utils");
const componentsV2 = require("../utils/componentsV2");

const ThreadMessage = require("./ThreadMessage");
const activity = require("../utils/activity");

const { THREAD_MESSAGE_TYPE, THREAD_STATUS } = require("../utils/constants");
const { internalButtons, internalButtonsAr, cancelClose } = require("../utils/components");
const lastMsgs = new Map();

// Message grouping threshold: 7 minutes in milliseconds
const MESSAGE_GROUPING_THRESHOLD_MS = 7 * 60 * 1000;

/**
 * @property {String} id
 * @property {Boolean} closed
 * @property {Number} status
 * @property {String} user_id
 * @property {String} user_name
 * @property {String} channel_id
 * @property {String} scheduled_close_at
 * @property {String} scheduled_close_id
 * @property {String} scheduled_close_name
 * @property {String?} alert_users
 * @property {Object?} staff_role_overrides
 * @property {String} created_at
 * @param {String} topic the button the user clicked if any
 */
class Thread {
  constructor(props) {
    utils.setDataModelProps(this, props);
  }

  /**
   * @param {Eris.Member} moderator
   * @param {String} text
   * @param {Eris.Attachment[]} [replyAttachments=[]]
   * @param {Boolean} [isAnonymous=false]
   * @param {SSE} [sse]
   * @returns {Promise<void>}
   */
  async replyToUser(moderator, text, replyAttachments = [], isAnonymous = false, sse) {
    // Username to reply with
    let modUsername, logModUsername;
    let channel = moderator.guild && moderator.guild.channels && moderator.guild.channels.get(this.channel_id);
    let mainRole = this.getMainRole(moderator, channel ? channel.parentID : undefined, this.topic);

    if (isAnonymous) {
      modUsername = mainRole.name;
      logModUsername = `(${moderator.user.username}) ${modUsername}`;
    } else {
      const name = (config.useNicknames ? moderator.nick || moderator.user.username : moderator.user.username);
      modUsername = `(${name}) ${mainRole.name}`;
      logModUsername = modUsername;
    }

    // Build the reply message
    let dmContent = `**${modUsername}:** ${text}`;
    let threadContent = `**${logModUsername}:** ${text}`;
    let logContent = text;

    if (config.threadTimestamps) {
      const timestamp = utils.getTimestamp();
      threadContent = `[**${timestamp}**] » ${threadContent}`;
    }

    // Prepare attachments, if any
    let files = [];

    if (replyAttachments.length > 0) {
      for (const attachment of replyAttachments) {
        files.push(await attachments.attachmentToFile(attachment));
        const url = await attachments.getUrl(attachment.id, attachment.filename);

        logContent += `\n\n**Attachment:** ${url}`;
      }
    }

    // Send the reply DM
    let dmMessage;
    try {
      dmMessage = await this.postToUser(dmContent, files);
    } catch (e) {
      utils.postError(this, `Error while replying to user: ${e.message}`);
      return;
    }

    // Send the reply to the modmail thread
    const threadMessage = await this.postToThreadChannel(threadContent, files);
    if (!threadMessage) return; // This will be undefined if the channel is deleted

    // Add the message to the database
    await this.addThreadMessageToDB({
      message_type: THREAD_MESSAGE_TYPE.TO_USER,
      user_id: moderator.id,
      user_name: logModUsername,
      body: logContent,
      is_anonymous: (isAnonymous ? 1 : 0),
      dm_message_id: dmMessage.id,
      thread_message_id: threadMessage.id
    }, sse);

    // Record staff activity (increment counters and possibly trigger reports)
    try {
      await activity.recordStaffReply(moderator.id, bot);
    } catch (e) {
      console.error("[activity] Failed to record staff reply:", e);
    }

    if (this.scheduled_close_at) {
      await this.cancelScheduledClose();
      const systemMessage = utils.postInfo(this, "Cancelling scheduled closing of this thread due to new reply");
      if (systemMessage) {
        setTimeout(() => systemMessage.delete(), 30000);
      }
    }
  }

  /**
   * @param {Eris.Message} msg
   * @param {SSE} sse
   * @returns {Promise<void>}
   */
  async receiveUserReply(msg, sse) {
    const extraContent = [];
    const stickers = msg.stickerItems && msg.stickerItems.map((s) => s.name);

    if (msg.embeds && msg.embeds.length) {
      extraContent.push(`${msg.embeds.length} embed${msg.embeds.length == 1 ? "" : "s"}`);
    }

    if (stickers && stickers.length) {
      extraContent.push(`${stickers.length} sticker${stickers.length == 1 ? "" : "s"} (${stickers.join(", ")})`);
    }

    let logContent = msg.content;

    if (extraContent.length) {
      logContent += `\n\n<message contains ${extraContent.join(" & ")}>`;
    }

    // Prepare attachments, if any

    const attachmentFiles = [];

    if (msg.attachments.length) {
      for (const attachment of msg.attachments) {
        await attachments.saveAttachment(attachment);

        // Forward small attachments (<2MB) as attachments, just link to larger ones

        const formatted = "\n\n" + await utils.formatAttachment(attachment);

        logContent += formatted; // Logs always contain the link

        if (config.relaySmallAttachmentsAsAttachments && attachment.size <= 1024 * 1024 * 2) {
          const file = await attachments.attachmentToFile(attachment);
          attachmentFiles.push(file);
        }
      }
    }

    let threadContent = `**${msg.author.username}:** ${logContent}`;

    if (config.threadTimestamps) {
      const timestamp = utils.getTimestamp(msg.timestamp, "x");
      threadContent = `[**${timestamp}**] « ${threadContent}`;
    }

    const threadMessage = await this.postToThreadChannel(threadContent, attachmentFiles);
    if (!threadMessage) {
      await bot.createMessage(msg.channel.id, "The current thread was automatically closed due to an internal error. Please send another message to open a new thread.");
      return;
    }

    await this.addThreadMessageToDB({
      message_type: THREAD_MESSAGE_TYPE.FROM_USER,
      user_id: this.user_id,
      user_name: `${msg.author.username}`,
      body: logContent,
      is_anonymous: 0,
      dm_message_id: msg.id,
      thread_message_id: threadMessage.id
    }, sse);

    if (this.alert_users) {
      const alerts = this.alert_users.split(", ")
        .filter(id => {
          const wait = lastMsgs.get(`${this.id}-${id}`);

          if (wait && Date.now() - wait < 10000) {
            return false;
          }

          lastMsgs.set(`${this.id}-${id}`, Date.now());

          return id !== this.scheduled_close_id;
        })
        .map((id, i, arr) => (i == 0 ? "" : (i == arr.length - 1 ? " and " : ", ")) + `<@${id}>`)
        .join("");

      if (alerts.length) {
        this.postSystemMessage(`${alerts}, there is a new message from **${this.user_name}**!`);
      }
    }

    if (this.scheduled_close_at) {
      const now = moment();
      const closedAt = moment(this.scheduled_close_at);

      let systemMessage;

      if (closedAt.diff(now) <= 30000) {
        await this.cancelScheduledClose();
        systemMessage = await this.postSystemMessage({
          content: `<@${this.scheduled_close_id}> Thread that was scheduled to be closed got a new reply. Cancelling.`,
        });
      } else {
        systemMessage = await this.postSystemMessage({
          content: `<@${this.scheduled_close_id}> The thread was updated, use \`!close cancel\` or press the button below if you would like to cancel.`,
          components: cancelClose
        });
      }

      if (systemMessage) {
        setTimeout(() => systemMessage.delete().catch(() => null), 30000);
      }
    }
  }

  /**
   * @returns {Promise<Eris.PrivateChannel>}
   */
  getDMChannel() {
    return bot.getDMChannel(this.user_id);
  }

  /**
   * @param {Eris.MessageContent} text
   * @param {Eris.MessageFile|Eris.MessageFile[]} [file=null]
   * @returns {Promise<Eris.Message<Eris.PrivateChannel>>}
   * @throws Error
   */
  async postToUser(text, file = null) {
    // Try to open a DM channel with the user
    const dmChannel = await this.getDMChannel();
    if (!dmChannel) {
      throw new Error("Could not open DMs with the user. They may have blocked the bot or set their privacy settings higher.");
    }

    // Send the DM
    return dmChannel.createMessage(text, file);
  }

  /**
   * @param {Eris.MessageContent} content
   * @param {Eris.MessageFile|Eris.MessageFile[]} [file]
   * @returns {Promise<Eris.Message<Eris.GuildTextableChannel>>}
   */
  async postToThreadChannel(content, file) {
    try {
      return await bot.createMessage(this.channel_id, content, file);
    } catch (e) {
      // Channel not found
      if (e.code === 10003) {
        console.log(`[INFO] Auto-closing thread with ${this.user_name} because the channel no longer exists`);
        this.close(bot.user, true);
      } else {
        throw e;
      }
    }
  }

  /**
   * @param {Eris.MessageContent} text
   * @param {Boolean} [plainBody] Whether the bot should save a plain text version of an embed (if provided) to the DB
   * @returns {Promise<Eris.Message<Eris.GuildTextableChannel>>}
   */
  async postSystemMessage(text, plainBody) {
    const msg = await this.postToThreadChannel(text);
    if (!msg) return; // This will be undefined if the channel is deleted

    if (plainBody === true && text.embed) {
      const strings = [];
      const embed = text.embed;

      if (text.content)
        strings.push(text.content);

      if (embed.author && embed.author.name)
        strings.push(embed.author.name);

      if (embed.title)
        strings.push(embed.title);

      if (embed.description)
        strings.push(embed.description);

      if (embed.fields)
        strings.push(embed.fields.map((f) => `**${f.name}:** ${f.value}`).join("\n"));

      if (embed.footer && embed.footer.text)
        strings.push(embed.footer.text);

      if (strings.length)
        text = strings.join("\n");
    }

    await this.addThreadMessageToDB({
      message_type: THREAD_MESSAGE_TYPE.SYSTEM,
      user_id: null,
      user_name: "",
      body: typeof text === "string" ? text : (text.content + (text.embed ? "\n\n<embed>" : "")).trim(),
      is_anonymous: 0,
      dm_message_id: msg.id,
      thread_message_id: msg.id
    });

    // return the message so we can delete it if we want.
    return msg;
  }

  /**
   * @param {Eris.MessageContent} content
   * @param {Eris.MessageFile|Eris.MessageFile[]} [file]
   * @returns {Promise<void>}
   */
  async postNonLogMessage(content, file) {
    await this.postToThreadChannel(content, file);
  }

  async sendThreadInfo() {
    const now = Date.now();
    const user = bot.users.get(this.user_id);
    const [
      member,
      userLogCount,
      userNotes
    ] = await Promise.all([
      utils.getMainGuild().then((g) => g.getRESTMember(user.id)).catch(() => null),
      threads.getClosedThreadCountByUserId(user.id),
      notes.get(user.id),
    ]);

    // NOTE: Legacy embed-based role mentions removed.
    // Language-based mentions are handled explicitly at thread creation time.
    const roleMentions = "";
    let displayNote = "None";

    if (userNotes && userNotes.length) {
      const note = userNotes[userNotes.length - 1];
      displayNote = `${note.note} - [${note.created_at}] (${note.created_by_name})`;
    }

    const mainGuildNickname = member && member.nick && `(${member.nick})`;
    const accountAge = humanizeDuration(now - user.createdAt, { largest: 2 });
    const memberFor = member ? humanizeDuration(now - member.joinedAt, { largest: 2 }) : "Unavailable";
    const fields = [
      { name: "User", value: `${user.username} ${mainGuildNickname || ""}`, inline: true },
      { name: "Account age", value: accountAge, inline: true },
      { name: "Member for", value: memberFor, inline: true },
      { name: `Thread ID (${userLogCount} Logs)`, value: this.id, inline: true }
    ];

    if (this.topic) {
      fields.push({
        name: "Topic",
        value: this.topic,
        inline: true
      });
    }

    const roles = member && member.roles
      .map((r) => utils.getRoleSafe(member.guild, r))
      .filter(Boolean)
      .sort((a, b) => b.position - a.position);
    const highestColor = utils.getUserRoleColor(member);

    fields.push(
      {
        name: `Last note (${userNotes.length})`,
        value: displayNote
      },
      {
        name: `Roles (${roles && roles.length || 0})`,
        value: roles ? roles.filter(Boolean).map((r) => r.name).join(", ") || "None" : "Unavailable"
      }
    );

    const contentMention = `${user.mention || user.id}`;

    // Build Components V2 payload
    const containerComponents = [];

    // Header: support label and username, with user's avatar as accessory
    let supportMention = "";
    let langLabel;
    if (this._userLang === "ar") {
      langLabel = "[Arabic]";
    } else if (this._userLang === "other") {
      // For "Other" language, mention configured role (but mention is sent separately)
      supportMention = config.otherLanguageRoleId ? `<@&${config.otherLanguageRoleId}>` : "";
      langLabel = "[Another language]";
    } else {
      langLabel = "[English]";
    }
    // Compute user avatar URL (Discord CDN) or fallback to default avatar
    let userAvatarUrl = `https://cdn.discordapp.com/embed/avatars/${parseInt(user.id) % 5}.png`;
    try {
      if (user && user.avatar) {
        const ext = user.avatar.startsWith("a_") ? "gif" : "png";
        userAvatarUrl = `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=128`;
      }
    } catch (e) {
      // ignore and use fallback
    }

    // Attempt to resolve the guild member from the main guild so we can use their server nickname/display name
    try {
      const guild = bot.guilds.get(config.mainGuildId) || await utils.getMainGuild().catch(() => null);
      if (guild) {
        // Try cached member first
        let guildMember = (guild.members && typeof guild.members.get === "function") ? guild.members.get(user.id) : null;
        // Fallback to REST fetch for the member
        if (!guildMember && typeof guild.getRESTMember === "function") {
          guildMember = await guild.getRESTMember(user.id).catch(() => null);
        }
        if (guildMember) member = guildMember;
      }
    } catch (e) {
      // ignore any errors resolving guild/member
    }

    // Build display name with priority:
    // 1) member.nick (server nickname)
    // 2) member.username (fallback from member object)
    // 3) user.username
    // 4) user.id
    const displayName = (member && member.nick) || (member && member.username) || (user && user.username) || user.id;
    const usernameRaw = (user && user.username) || user.id;
    const nameText = (displayName === usernameRaw) ? `**${displayName}**` : `**${displayName}** (${usernameRaw})`;
    // Do not include role mention inside Components V2 header (mentions may not notify reliably).
    containerComponents.push({
      type: 9,
      components: [
        { type: 10, content: `## ${langLabel}` }
      ],
      accessory: { type: 11, media: { url: userAvatarUrl } }
    });

    // Divider
    containerComponents.push({ type: 14 });

    // Add fields as text blocks (with translations where needed)
    const isAr = this._userLang === utils.LANG_AR;
    const translations = {
      User: isAr ? "User" : "User",
      "Account age": isAr ? "Account age" : "Account age",
      "Member for": isAr ? "Member for" : "Member for",
      "Thread ID": isAr ? "Thread ID" : "Thread ID",
      Topic: isAr ? "Topic" : "Topic",
      "Last note": isAr ? "Last note" : "Last note",
      Roles: isAr ? "Roles" : "Roles",
      Unavailable: isAr ? "Unavailable" : "Unavailable"
    };

    function translateFieldName(name) {
      if (!name) return name;
      if (name.startsWith("Thread ID")) {
        // preserve suffix like " (N Logs)"
        const suffix = name.slice("Thread ID".length);
        return `${translations["Thread ID"]}${suffix}`;
      }
      if (name.startsWith("Last note")) {
        const suffix = name.slice("Last note".length);
        return `${translations["Last note"]}${suffix}`;
      }
      if (name.startsWith("Roles")) {
        const suffix = name.slice("Roles".length);
        return `${translations["Roles"]}${suffix}`;
      }
      // Exact matches
      return translations[name] || name;
    }

    for (const f of fields) {
      // Translate 'Unavailable' value if present
      let value = f.value;
      if (typeof value === "string" && value.includes("Unavailable")) {
        value = value.replace("Unavailable", translations.Unavailable);
      }
      containerComponents.push({
        type: 10,
        content: `**${translateFieldName(f.name)}:** ${value}`
      });
    }

    // Divider before buttons
    containerComponents.push({ type: 14 });

    // Buttons: split into two rows, Block as its own row
    const firstRowComponents = [];
    const isArabic = this._userLang === utils.LANG_AR;
    firstRowComponents.push({
      type: 2,
      style: 2,
      label: isArabic ? "الحصول على الايدي" : "Send UserID",
      custom_id: "thread:sendUserId"
    });
    firstRowComponents.push({
      type: 2,
      style: 1,
      label: isArabic ? "اختر رسالة لإرسالها" : "Greetings",
      custom_id: isArabic ? "thread:greetingsAr" : "thread:greetings"
    });
    firstRowComponents.push({
      type: 2,
      style: 1,
      label: isArabic ? "إعادة توجيه للدعم" : "Redirect to Support",
      custom_id: isArabic ? "thread:redirectSupportAr" : "thread:redirectSupport"
    });
    firstRowComponents.push({
      type: 2,
      style: 1,
      label: isArabic ? "نقل" : "Move",
      custom_id: isArabic ? "thread:moveThreadAr" : "thread:moveThread"
    });

    containerComponents.push({
      type: 1,
      components: firstRowComponents
    });

    // Second row: Block (danger)
    containerComponents.push({
      type: 1,
      components: [
        {
          type: 2,
          style: 4,
          label: isArabic ? "حظر" : "Block",
          custom_id: "thread:blockUser"
        }
      ]
    });

    const componentsPayload = {
      components: [
        {
          type: 17,
          components: containerComponents
        }
      ]
    };

    // Compute plain body similar to postSystemMessage plainBody handling
    const plainParts = [];
    if (contentMention) plainParts.push(contentMention);
    if (fields && fields.length) {
      plainParts.push(fields.map(f => `**${f.name}:** ${f.value}`).join("\n"));
    }
    if (user.id) plainParts.push(user.id);
    const plainBody = plainParts.join("\n\n");

    // Try to send via Components V2 helper; fallback to legacy embed if it fails
    try {
      // If language is "other", send a separate plain mention message first so the role is properly notified.
      if (this._userLang === "other" && config.otherLanguageRoleId) {
        try {
          await bot.createMessage(this.channel_id, { content: `<@&${config.otherLanguageRoleId}>` });
        } catch (e) {
          console.error("[thread] Failed to send role mention for 'other' language:", e);
        }
      }

      const sent = await componentsV2.sendComponentsV2Message(this.channel_id, componentsPayload);
      // Save to DB similar to postSystemMessage behavior
      if (sent && sent.id) {
        await this.addThreadMessageToDB({
          message_type: THREAD_MESSAGE_TYPE.SYSTEM,
          user_id: null,
          user_name: "",
          body: plainBody,
          is_anonymous: 0,
          dm_message_id: sent.id,
          thread_message_id: sent.id
        });
        return sent;
      } else {
        // If send returned unexpected result, fallback
        return await this.postSystemMessage({
          content: contentMention,
          embed: {
            fields,
            footer: { text: user.id },
            timestamp: new Date(),
            color: highestColor || 0x337FD5,
          },
          components: internalButtons
        }, true);
      }
    } catch (err) {
      console.error("[componentsV2] Failed to send thread info via Components V2:", err);
      // Fallback to previous embed-based message
      const data = {
        content: contentMention,
        embed: {
          fields,
          footer: { text: user.id },
          timestamp: new Date(),
          color: highestColor || 0x337FD5,
        }
      };
      if (this.topic) {
        const buttonsByLang = {
          ar: internalButtonsAr,
          en: internalButtons,
        };
        data.components = buttonsByLang[this._userLang] || internalButtons;
      }
      return await this.postSystemMessage(data, true);
    }
  }

  /**
   * @param {Eris.Message<Eris.GuildTextableChannel>} msg
   * @param {SSE} sse
   * @returns {Promise<void>}
   */
  async saveChatMessage(msg, sse) {
    return this.addThreadMessageToDB({
      message_type: THREAD_MESSAGE_TYPE.CHAT,
      user_id: msg.author.id,
      user_name: `${msg.author.username}`,
      body: msg.content,
      is_anonymous: 0,
      dm_message_id: msg.id,
      thread_message_id: msg.id
    }, sse);
  }

  /**
   * @param {Eris.Message<Eris.GuildTextableChannel>} msg
   * @param {SSE} sse
   * @returns {Promise<void>}
   */
  async saveCommandMessage(msg, sse) {
    return this.addThreadMessageToDB({
      message_type: THREAD_MESSAGE_TYPE.COMMAND,
      user_id: msg.author.id,
      user_name: `${msg.author.username}`,
      body: msg.content,
      is_anonymous: 0,
      dm_message_id: msg.id,
      thread_message_id: msg.id
    }, sse);
  }

  /**
   * @param {Eris.Message} msg
   * @param {Eris.Message} threadMessage
   * @returns {Promise<void>}
   */
  async updateChatMessage(msg, threadMessage) {
    await knex("thread_messages")
      .where("thread_id", this.id)
      .where("dm_message_id", msg.id)
      .update({
        body: msg.content,
        thread_message_id: threadMessage.id,
      });
  }

  async getThreadMessageFromDM(msg) {
    return knex("thread_messages")
      .where("thread_id", this.id)
      .where("dm_message_id", msg.id)
      .first();
  }

  async getThreadMessageFromThread(msgID) {
    return knex("thread_messages")
      .where("thread_id", this.id)
      .where("thread_message_id", msgID)
      .first();
  }

  /**
   * @param {String} messageId
   * @returns {Promise<void>}
   */
  async deleteChatMessage(messageId) {
    await knex("thread_messages")
      .where("thread_id", this.id)
      .where("dm_message_id", messageId)
      .delete();
  }

  /**
   * @param {{ [s: string]: any; }} data
   * @param {SSE} [sse]
   * @returns {Promise<void>}
   */
  async addThreadMessageToDB(data, sse) {
    const threadMessage = {
      thread_id: this.id,
      created_at: moment.utc().format("YYYY-MM-DD HH:mm:ss"),
      is_anonymous: 0,
      ...data
    };

    await knex("thread_messages").insert(threadMessage);

    if (sse) {
      sse.send({
        message: threadMessage
      }, "newMessage", null);
    }
  }

  /**
   * @returns {Promise<ThreadMessage[]>}
   */
  async getThreadMessages() {
    const threadMessages = await knex("thread_messages")
      .where("thread_id", this.id)
      .orderBy("created_at", "ASC")
      .orderBy("id", "ASC")
      .select();

    return threadMessages.map(row => new ThreadMessage(row));
  }

  /**
   * @param {String} userId
   * @param {Boolean} status
   * @returns {Promise<void>}
   */
  async alertStatus(userId, status) {
    let alerts = await knex("threads")
      .where("id", this.id)
      .select("alert_users")
      .first();

    alerts = (alerts.alert_users && alerts.alert_users.split(", ")) || [];

    if (!alerts.includes(userId) && status === true) {
      alerts.push(userId);
    } else if (status === false) {
      const index = alerts.indexOf(userId);

      if (index > -1) {
        alerts.splice(index, 1);
      }
    }

    if (alerts.length > 0) {
      alerts = alerts.join(", ");
    } else {
      alerts = null;
    }

    await knex("threads")
      .where("id", this.id)
      .update({
        alert_users: alerts
      });
  }

  /**
   * @param {Eris.User|{ id: string; username: string; }} author
   * @param {Boolean} [silent=false]
   * @param {SSE} [sse]
   * @returns {Promise<void>}
   */
  async close(author, silent = false, sse) {
    if (!silent) {
      console.log(`Closing thread ${this.id}`);
      await this.postToThreadChannel("Closing thread...");
    }

    if (!author) {
      let newThread = await knex("threads")
        .where("id", this.id)
        .first();
      author = {
        id: newThread.scheduled_close_id,
        username: newThread.scheduled_close_name,
      };
    }
    // Update DB status
    await knex("threads")
      .where("id", this.id)
      .update({
        status: THREAD_STATUS.CLOSED,
        scheduled_close_at: moment().utc().format("YYYY-MM-DD HH:mm:ss"),
        scheduled_close_id: author.id,
        scheduled_close_name: `${author.username}`,
        alert_users: null,
        staff_role_overrides: null
      });

    if (sse)
      sse.send({
        thread: await knex("threads")
          .where("id", this.id)
          .first()
      }, "threadClose", null);

    // Attempt to generate and save HTML log BEFORE deleting the channel so we can attach it to the log message.
    let generatedLogPath = null;
    try {
      generatedLogPath = await this.saveLogHtml();
    } catch (err) {
      console.error(`[THREAD] Failed to generate log HTML for thread ${this.id}:`, err);
    }

    // Schedule cleanup of the generated transcript file after a configurable delay (default 30 minutes)
    try {
      const cleanupDelay = Number(config.logFileCleanupDelay) || (30 * 60 * 1000);
      if (generatedLogPath && typeof generatedLogPath === "string") {
        setTimeout(() => {
          try {
            if (fs.existsSync(generatedLogPath)) {
              fs.unlinkSync(generatedLogPath);
              console.log(`[LOG CLEANUP] Deleted transcript: ${generatedLogPath}`);
            }
          } catch (cleanupErr) {
            console.error("[LOG CLEANUP] Failed to delete transcript file:", cleanupErr);
          }
        }, cleanupDelay);
      }
    } catch (e) {
      console.error("[LOG CLEANUP] Failed to schedule transcript cleanup:", e);
    }

    // Delete channel
    /**
     * @type {Eris.GuildTextableChannel}
     */
    const channel = bot.getChannel(this.channel_id);
    if (channel) {
      if (!this.isCT && channel.parentID == config.communityThreadCategoryId) {
        this.addCommunityAccess();
      }
      const isNewThreadCategory = config.newThreadCategoryIds && config.newThreadCategoryIds.includes(channel.parentID) || channel.parentID == config.newThreadCategoryId;
      if (this.isPrivate && (isNewThreadCategory || channel.parentID == config.communityThreadCategoryId)) {
        this.makePublic();
      } else if (!this.isPrivate && (!isNewThreadCategory && channel.parentID != config.communityThreadCategoryId)) {
        this.makePrivate();
      }

      console.log(`Deleting channel ${this.channel_id}`);

      await channel.delete("Thread closed");
    }

    // Clean up old attachments to save disk space
    try {
      const deletedCount = await attachments.cleanupOldAttachments(30); // Delete files older than 30 days
      if (deletedCount > 0) {
        console.log(`[THREAD CLOSE] Cleaned up ${deletedCount} old attachment files`);
      }
    } catch (error) {
      console.error("[THREAD CLOSE] Error during attachment cleanup:", error.message);
    }

    // Trigger feedback request in user's DMs (multilingual)
    try {
      // In-memory guard to prevent duplicate sends within same runtime
      if (this.feedbackSent) {
        // already sent for this thread instance
        // ensure DB flag also set for persistence
        try { await knex("threads").where("id", this.id).update({ feedback_sent: true }); } catch (e) {}
        return;
      }
      // set in-memory flag immediately to prevent re-entrancy
      this.feedbackSent = true;

      // Proceed to send feedback below
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      
      const user = bot.users.get(this.user_id) || await bot.getRESTUser(this.user_id).catch(() => null);
      if (user) {
        const dmChannel = await this.getDMChannel();
        if (dmChannel) {
          const lang = this._userLang || "en";
          const isArabic = lang === "ar";

          const title = isArabic ? "⭐ **تقييم الدعم**" : "⭐ **Support Feedback**";
          const thanks = isArabic ? "شكراً لتواصلك مع فريق الدعم." : "Thank you for contacting support.";
          const prompt = isArabic ? "كيف تقيم تجربتك مع الدعم؟" : "How would you rate your support experience?";

          // Buttons with custom_id: feedback:<threadId>_<rating>
          const buttons = {
            type: 1,
            components: [
              { type: 2, style: 1, label: "⭐", custom_id: `feedback:${this.id}_1` },
              { type: 2, style: 1, label: "⭐⭐", custom_id: `feedback:${this.id}_2` },
              { type: 2, style: 1, label: "⭐⭐⭐", custom_id: `feedback:${this.id}_3` },
              { type: 2, style: 1, label: "⭐⭐⭐⭐", custom_id: `feedback:${this.id}_4` },
              { type: 2, style: 1, label: "⭐⭐⭐⭐⭐", custom_id: `feedback:${this.id}_5` }
            ]
          };

          const payload = {
            components: [
              {
                type: 17,
                components: [
                  { type: 10, content: title },
                  { type: 14 },
                  { type: 10, content: thanks },
                  { type: 10, content: prompt },
                  buttons
                ]
              }
            ]
          };

          // Database-level guard: check if feedback was already sent for this thread
          const threadRow = await knex("threads").where("id", this.id).first();
          if (threadRow && threadRow.feedback_sent) {
            // already sent, skip
            // also set in-memory flag
            this.feedbackSent = true;
            return;
          }

          // Mark as sent in DB before sending to prevent race conditions
          try {
            await knex("threads").where("id", this.id).update({ feedback_sent: true });
          } catch (e) {
            console.error("[THREAD CLOSE] Failed to mark feedback_sent before sending:", e);
            // proceed anyway to avoid blocking user notification
          }

          // set in-memory guard
          this.feedbackSent = true;

          // Send the feedback DM
          try {
            await componentsV2.sendComponentsV2Message(dmChannel.id, payload);
          } catch (e) {
            console.error("[THREAD CLOSE] Failed to send feedback DM:", e);
          }
        }
      }
    } catch (err) {
      console.error("[THREAD CLOSE] Failed to send feedback DM:", err);
    }
  }

  /**
   * @param {String} time
   * @param {Eris.User} user
   * @returns {Promise<void>}
   */
  async scheduleClose(time, user) {
    await knex("threads")
      .where("id", this.id)
      .update({
        scheduled_close_at: time,
        scheduled_close_id: user.id,
        scheduled_close_name: `${user.username}`
      });
  }

  /**
   * @returns {Promise<void>}
   */
  async cancelScheduledClose() {
    await knex("threads")
      .where("id", this.id)
      .update({
        scheduled_close_at: null,
        scheduled_close_id: null,
        scheduled_close_name: null
      });
  }

  /**
   * @returns {Promise<void>}
   */
  async suspend() {
    await knex("threads")
      .where("id", this.id)
      .update({
        status: THREAD_STATUS.SUSPENDED
      });
  }

  /**
   * @returns {Promise<void>}
   */
  async unsuspend() {
    await knex("threads")
      .where("id", this.id)
      .update({
        status: THREAD_STATUS.OPEN
      });
  }

  /**
   * @param {String} userId
   * @param {String} roleId
   * @returns {Promise<void>}
   */
  async setStaffRoleOverride(userId, roleId) {
    let overrides = await knex("threads")
      .where("id", this.id)
      .select("staff_role_overrides")
      .first();

    if (overrides.staff_role_overrides) {
      overrides = JSON.parse(overrides.staff_role_overrides);
    } else {
      overrides = {};
    }

    overrides[userId] = roleId;

    await knex("threads")
      .where("id", this.id)
      .update({
        staff_role_overrides: JSON.stringify(overrides)
      });
  }

  /**
   * @param {String} userId
   * @returns {Promise<void>}
   */
  async deleteStaffRoleOverride(userId) {
    let overrides = await knex("threads")
      .where("id", this.id)
      .select("staff_role_overrides")
      .first();

    if (overrides.staff_role_overrides) {
      overrides = JSON.parse(overrides.staff_role_overrides);

      if (overrides[userId]) {
        delete overrides[userId];
        await knex("threads")
          .where("id", this.id)
          .update({
            staff_role_overrides: JSON.stringify(overrides)
          });
      }
    }
  }

  /**
   * @returns {Promise<void>}
   */
  async makePrivate() {
    return await knex("threads")
      .where("id", this.id)
      .update({
        isPrivate: true
      });
  }

  /**
   * @returns {Promise<void>}
   */
  async makePublic() {
    return await knex("threads")
      .where("id", this.id)
      .update({
        isPrivate: false
      });
  }

  /**
   * @returns {Promise<void>}
   */
  async addCommunityAccess() {
    return await knex("threads")
      .where("id", this.id)
      .update({
        isCT: true
      });
  }
  /**
   * @param {String} userId
   * @returns {String?}
   */
  getStaffRoleOverride(userId) {
    if (this.staff_role_overrides) {
      return JSON.parse(this.staff_role_overrides)[userId];
    }
  }

  /**
   * @param {Eris.Member} member
   * @param {String} categoryID
   * @param {String} topic If the user opened the thread, this will be the label of which ever button they pressed
   * @returns {Eris.Role}
   */
  getMainRole(member, categoryID) {
    const role = this.getStaffRoleOverride(member.id);
    const guild = member.guild;

    if (role) {
      const override = guild && utils.getRoleSafe(guild, role);

      if (override) {
        return override;
      }
    }

    if (categoryID) {
      const adminOverrides = { // These hard-coded IDs are temp
        "429054322555355158": "203040224597508096",
        "842139696313139309": "523021576128692239"
      };

      if (adminOverrides[categoryID]) {
        const role = guild && utils.getRoleSafe(guild, adminOverrides[categoryID]);

        if (role) {
          return role;
        }
      }
    }

    if (this.topic === "Moderation Help") {
      return { name: "Moderator" };
    } else return { name: "Staff" };
  }

  /**
   * @returns {Promise<String>}
   */
  async getLogUrl() {
    if (this.log_message_id && config.logChannelId) {
      try {
        const inboxGuild = await utils.getInboxGuild().catch(() => null);
        const guildId = (inboxGuild && inboxGuild.id);
        if (guildId) {
          return `https://discord.com/channels/${guildId}/${config.logChannelId}/${this.log_message_id}`;
        }
      } catch (e) {
        // fall through to fallback below
      }
    }

    return utils.getSelfUrl(`logs/${this.id}.html`);
  }

  getLogDirectory() {
    let logDir;
    if (config.logDir) {
      logDir = path.isAbsolute(config.logDir)
        ? config.logDir
        : path.resolve(process.cwd(), config.logDir);
    } else {
      logDir = path.join(process.cwd(), "logs");
    }

    return logDir;
  }

  getLogFilePath() {
    return path.join(this.getLogDirectory(), `${this.id}.html`);
  }

  /**
   * Save thread log as a static HTML file
   * @returns {Promise<void>}
   */
  async saveLogHtml() {
    const logs = await this.getThreadMessages();
    
    // Get avatar URLs for all users + bot for System messages
    const userIds = new Set();
    logs.forEach(log => {
      if (log.user_id) userIds.add(log.user_id);
    });
    // Add bot user ID for System messages
    if (bot.user && bot.user.id) {
      userIds.add(bot.user.id);
    }
    
    const avatarMap = new Map();
    const userNameMap = new Map();
    for (const userId of userIds) {
      try {
        const user = bot.users.get(userId) || await bot.getRESTUser(userId).catch(() => null);
        if (user) {
          userNameMap.set(userId, user.username);
          // Get avatar URL - user.avatarURL is a getter that returns the full URL
          let avatarURL = user.avatarURL;
          if (!avatarURL && user.avatar) {
            const extension = user.avatar.startsWith('a_') ? 'gif' : 'png';
            avatarURL = `https://cdn.discordapp.com/avatars/${userId}/${user.avatar}.${extension}?size=256`;
          }
          if (avatarURL) {
            avatarMap.set(userId, avatarURL);
          } else {
            // Default Discord avatar
            avatarMap.set(userId, `https://cdn.discordapp.com/embed/avatars/${parseInt(userId) % 5}.png`);
          }
        } else {
          // Default Discord avatar if user not found
          avatarMap.set(userId, `https://cdn.discordapp.com/embed/avatars/${parseInt(userId) % 5}.png`);
        }
      } catch (e) {
        console.error(`[THREAD] Error fetching avatar for user ${userId}:`, e);
        avatarMap.set(userId, `https://cdn.discordapp.com/embed/avatars/${parseInt(userId) % 5}.png`);
      }
    }
    
    let roleNameMap = new Map();
    try {
      const inboxGuild = await utils.getInboxGuild();
      if (inboxGuild && inboxGuild.roles) {
        roleNameMap = new Map(inboxGuild.roles.map(role => [role.id, role.name]));
      }
    } catch (e) {
      roleNameMap = new Map();
    }
    
    // Use config.logDir if available, otherwise use default path
    let logDir;
    logDir = this.getLogDirectory();
    
    // Ensure logs directory exists
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }

    const mentionMeta = { users: userNameMap, roles: roleNameMap };
    const html = this.generateLogHtml(logs, avatarMap, mentionMeta);
    const filePath = this.getLogFilePath();
    
    fs.writeFileSync(filePath, html, "utf8");
    console.log(`[THREAD] Saved log HTML file: ${filePath}`);
    return filePath;
  }

  /**
   * Generate HTML content for thread log
   * @param {Array} logs - Thread messages
   * @param {Map} avatarMap - Map of user IDs to avatar URLs
   * @returns {String} HTML content
   */
  /**
   * Generate HTML for attachment images
   * @param {string} url - Image URL
   * @param {string} filename - File name
   * @param {string} size - File size
   * @returns {string} HTML string
   */
  generateAttachmentImageHtml(url, filename, size) {
    return `<div class="attachment-container">
      <img class="attachment-image" src="${escapeHtml(url)}" alt="${escapeHtml(filename)}" loading="lazy"
           onerror="this.onerror=null; this.parentElement.innerHTML='<a href=\\'${escapeHtml(url)}\\' target=\\'_blank\\'>${escapeHtml(filename)} (${size})</a>'">
      <div class="attachment-info">
        <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(filename)} (${size})</a>
      </div>
    </div>
    <div style="clear: both; display: block; height: 0; line-height: 0; font-size: 0; overflow: hidden;"></div>`;
  }

  generateLogHtml(logs, avatarMap = new Map(), mentionMeta = { users: new Map(), roles: new Map() }) {
    function escapeHtml(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function getAvatarUrl(userId) {
      if (avatarMap && avatarMap.has(userId)) {
        return avatarMap.get(userId);
      }
      // Fallback to default Discord avatar
      return `https://cdn.discordapp.com/embed/avatars/${parseInt(userId) % 5}.png`;
    }

    function formatTimestamp(date) {
      if (!date) return '';
      const d = new Date(date);
      return d.toLocaleString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
    }

    const messagesHtml = logs.map((log, index) => {
      const timestamp = formatTimestamp(log.created_at);
      const type = log.message_type;
      const prevLog = index > 0 ? logs[index - 1] : null;
      // Group messages only if same user, same type, and within 7 minutes
      // Also check that previous message doesn't have attachments (attachments break grouping)
      const prevHasAttachments = prevLog && prevLog.body && prevLog.body.includes('**Attachment:**');
      const isGrouped = prevLog && 
                       prevLog.user_id === log.user_id && 
                       prevLog.message_type === log.message_type &&
                       !prevHasAttachments &&
                        new Date(log.created_at) - new Date(prevLog.created_at) < MESSAGE_GROUPING_THRESHOLD_MS;
      
      let author = escapeHtml(log.user_name || '');
      let authorColor = '#ffffff';
      let isUser = false;

      // Add "Staff" prefix for staff members (but not for system/command messages)
      if (author && type !== 1 && type !== 6) {
        if (!(type === 3 || (type === 5 && log.user_id === this.user_id))) {
          // Remove existing "Staff" as a whole word, then add it at the beginning
          author = author.replace(/\bStaff\b/g, '').trim();
          author = `Staff ${author}`;
        }
      }
      
      
      if (!author) {
        switch (type) {
          case 1: // SYSTEM
            author = 'System';
            authorColor = '#faa61a';
            // Use bot user ID for System messages
            if (bot.user && bot.user.id) {
              log.user_id = bot.user.id;
            }
            break;
          case 6: // COMMAND
            author = 'Command';
            authorColor = '#b9bbbe';
            break;
          default:
            author = 'Unknown';
        }
      } else {
        // Determine if user or staff
        if (type === 3 || (type === 5 && log.user_id === this.user_id)) {
          isUser = true;
          authorColor = '#00aff4'; // Discord blue for users
        } else {
          isUser = false;
          authorColor = '#57f287'; // Discord green for staff
        }
      }
      
      // Check if message has embed tag
      const hadEmbedTag = (log.body || '').includes('<embed>');
      let rawContent = (log.body || '').replace(/<embed>/g, '').trim();
      
      // Convert Discord markdown to HTML
      function parseDiscordMarkdown(text) {
        if (!text) return '';
        
        let temp = text;
        const linkPlaceholders = [];

        function formatLinkDisplay(href, text) {
          const safeHref = href.trim();
          const label = (text && text.trim()) ? text.trim() : safeHref;
          return `<span class="log-link-display">• <strong>${escapeHtml(label)}</strong> — ${escapeHtml(safeHref)}</span>`;
        }
        
        // STEP 0: Convert broken HTML hyperlink fragments (missing <a href=") into markdown links
        temp = temp.replace(/-?\s*(https?:\/\/[^\s"'<>]+)["']?\s*target\s*=\s*["']?blank["']?\s*rel\s*=\s*["']?noopener\s+noreferrer["']?\s*>\s*([^\n<>]+)/gi, (match, url, linkText) => {
          const cleanText = linkText.trim().replace(/\s*-\s*https?:\/\/.*$/, "");
          if (!cleanText) return match; // fall back if we didn't capture text
          return `[${cleanText}](${url.trim()})`;
        });

        const replaceMentions = (str) => {
          if (!str) return '';
          return str
            .replace(/<@&(\d+)>/g, (match, id) => {
              const roleName = mentionMeta.roles && mentionMeta.roles.get(id);
              return roleName ? `@${roleName}` : '@role';
            })
            .replace(/<@!?(\d+)>/g, (match, id) => {
              const username = mentionMeta.users && mentionMeta.users.get(id);
              return username ? `@${username}` : '@user';
            });
        };

        temp = replaceMentions(temp);

        // STEP 1: Find and convert Discord hyperlinks [text](url) to HTML
        // This is the Discord hyperlink format - convert it directly to HTML
        temp = temp.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (match, linkText, url) => {
          const placeholder = `__HYPERLINK_${linkPlaceholders.length}__`;
          // Clean the URL - remove any extra characters
          let href = url.trim();
          // Remove any trailing attributes, quotes, or special characters
          href = href.split('"')[0].split("'")[0].split(' ')[0].split('>')[0].split('<')[0].split('target')[0].trim();
          // Ensure it's a valid URL
          if (!href.startsWith('http://') && !href.startsWith('https://') && !href.startsWith('/')) {
            href = `https://${href}`;
          }
          // Create the HTML link
          const htmlLink = formatLinkDisplay(href, linkText);
          linkPlaceholders.push(htmlLink);
          return placeholder;
        });
        
        // STEP 2: Find and fix broken hyperlinks
        // Pattern: URL" target="blank" rel="noopener noreferrer">text
        // This pattern matches broken HTML links that are missing the opening <a href=" part
        // Search for the pattern: find URL before " target="blank" rel="noopener noreferrer"> and text after
        temp = temp.replace(/(https?:\/\/[^"<>'`\s]+)"\s*target\s*=\s*["']?blank["']?\s*rel\s*=\s*["']?noopener\s+noreferrer["']?\s*>\s*([^\n<>]+)/g, (match, url, linkText) => {
          // Skip if already processed
          if (match.includes('__HYPERLINK_')) {
            return match;
          }
          const placeholder = `__HYPERLINK_${linkPlaceholders.length}__`;
          let safeHref = url.trim();
          if (!safeHref.startsWith('http://') && !safeHref.startsWith('https://')) {
            safeHref = `https://${safeHref}`;
          }
          let cleanLinkText = linkText.trim();
          // Remove any trailing characters that might have been captured
          cleanLinkText = cleanLinkText.replace(/\s*$/, '').replace(/\s*-\s*https?:\/\/.*$/, '');
          if (!cleanLinkText) {
            cleanLinkText = safeHref;
          }
          const htmlLink = formatLinkDisplay(safeHref, cleanLinkText);
          linkPlaceholders.push(htmlLink);
          return placeholder;
        });
        
        // STEP 3: Find and preserve existing HTML links <a href="url">text</a>
        temp = temp.replace(/<a\s+[^>]*href\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a>/gi, (match, href, linkText) => {
          const placeholder = `__HYPERLINK_${linkPlaceholders.length}__`;
          let safeHref = href.trim();
          safeHref = safeHref.split('"')[0].split("'")[0].split(' ')[0].split('>')[0];
          if (!safeHref.startsWith('http://') && !safeHref.startsWith('https://') && !safeHref.startsWith('/')) {
            safeHref = `https://${safeHref}`;
          }
          let cleanLinkText = linkText.replace(/<[^>]+>/g, '').trim();
          if (!cleanLinkText) {
            cleanLinkText = safeHref;
          }
          const htmlLink = formatLinkDisplay(safeHref, cleanLinkText);
          linkPlaceholders.push(htmlLink);
          return placeholder;
        });
        
        // STEP 4: Remove any stray HTML tags (but keep placeholders)
        temp = temp.replace(/<\/?div[^>]*>/gi, '').replace(/<\/?[a-z][^>]*>/gi, '');
        
        // STEP 5: Escape everything (placeholders will be preserved)
        temp = escapeHtml(temp);
        
        // STEP 6: Restore all hyperlinks
        linkPlaceholders.forEach((link, index) => {
          temp = temp.replace(`__HYPERLINK_${index}__`, link);
        });
        
        let result = temp;
        
        // URLs (plain URLs, not in markdown links or existing HTML links)
        // Use a more precise regex that excludes URLs already in <a> tags
        const urlRegex = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
        result = result.replace(urlRegex, (url, offset, string) => {
          // Ensure string is actually a string
          if (typeof string !== 'string') {
            string = String(string);
          }
          // Check if this URL is already inside an <a> tag
          const before = string.substring(0, offset);
          const after = string.substring(offset);
          const lastOpenTag = before.lastIndexOf('<a');
          const lastCloseTag = before.lastIndexOf('</a>');
          if (lastOpenTag > lastCloseTag) {
            // We're inside an <a> tag, don't convert
            return url;
          }
          const href = url.startsWith('http') ? url : `https://${url}`;
          return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
        });

        // Fix leftover hyperlink fragments that were stored without <a href="">
        const brokenHtmlLinkRegex = /(https?:\/\/[^<\s]+)&quot;\s*target=&quot;blank&quot;\s*rel=&quot;noopener\s+noreferrer&quot;&gt;\s*([^<]+)/gi;
        result = result.replace(brokenHtmlLinkRegex, (match, url, text) => {
          const cleanUrl = url.replace(/&amp;/g, '&');
          const cleanText = text.trim().replace(/\s*-\s*https?:\/\/.*$/, '') || cleanUrl;
          return `<a href="${escapeHtml(cleanUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(cleanText)}</a>`;
        });
        
        // Bold: **text** or __text__
        result = result.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        result = result.replace(/__([^_]+)__/g, '<strong>$1</strong>');
        
        // Italic: *text* or _text_ (but not if it's part of bold or inside code)
        result = result.replace(/(?<![\*`])\*(?![\*`])([^*`]+)\*(?![\*`])/g, '<em>$1</em>');
        result = result.replace(/(?<![_`])_(?![_`])([^_`]+)_(?![_`])/g, '<em>$1</em>');
        
        // Strikethrough: ~~text~~
        result = result.replace(/~~([^~]+)~~/g, '<del>$1</del>');
        
        // Inline code: `text`
        result = result.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
        
        // Code block: ```language\ncode\n```
        result = result.replace(/```(\w+)?\n([\s\S]*?)```/g, '<pre><code class="code-block">$2</code></pre>');
        
        // New lines - must be last, and handle both \n and \r\n
        result = result.replace(/\r\n/g, '<br>').replace(/\n/g, '<br>').replace(/\r/g, '<br>');
        
        return result;
      }
      
      // Convert URLs to hyperlinks (simpler version for non-markdown text)
      function linkify(text) {
        if (!text) return '';
        // Match URLs (http, https, www)
        const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+)/gi;
        return text.replace(urlRegex, (url) => {
          const href = url.startsWith('http') ? url : `https://${url}`;
          return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
        });
      }
      
      // Process attachments - convert image URLs to <img> tags
      function processAttachments(text) {
        if (!text) return '';
        // Pattern: **Attachment:** filename (size)KB\nurl
        const attachmentRegex = /\*\*Attachment:\*\*\s*([^\n]+)\s*\(([^)]+)\)\s*\n\s*(https?:\/\/[^\s]+)/gi;
        let processed = text;
        let match;
        
        while ((match = attachmentRegex.exec(text)) !== null) {
          const filename = match[1].trim();
          const size = match[2].trim();
          const url = match[3].trim();
          
          // Check if it's an image by extension
          const imageExtensions = /\.(jpg|jpeg|png|gif|webp|bmp|svg)(\?.*)?$/i;
          if (imageExtensions.test(url) || imageExtensions.test(filename)) {
            // Replace with image tag - add clearfix and break after to ensure text below appears on new line
            processed = processed.replace(match[0], this.generateAttachmentImageHtml(url, filename, size));
          } else {
            // Keep as link for non-images
            processed = processed.replace(match[0], `<div class="attachment-container"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="attachment-link">📎 ${escapeHtml(filename)} (${size})</a></div><div style="clear: both; display: block; height: 0; line-height: 0; font-size: 0; overflow: hidden;"></div>`);
          }

        }
        
        return processed;
      }
      
      let content = escapeHtml(rawContent);
      let embedHtml = '';
      
      // Check if we have stored embed data (new format)
      if (log.embed_data) {
        try {
          const embeds = JSON.parse(log.embed_data);

          // Render each embed
          embedHtml = embeds.map(embed => {
            let embedContent = '';

            // Embed author
            if (embed.author) {
              let authorHtml = '';
              if (embed.author.icon_url) {
                authorHtml += `<img class="embed-author-icon" src="${escapeHtml(embed.author.icon_url)}" alt="">`;
              }
              if (embed.author.name) {
                if (embed.author.url) {
                  authorHtml += `<a class="embed-author-name" href="${escapeHtml(embed.author.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(embed.author.name)}</a>`;
                } else {
                  authorHtml += `<span class="embed-author-name">${escapeHtml(embed.author.name)}</span>`;
                }
              }
              if (authorHtml) {
                embedContent += `<div class="embed-author">${authorHtml}</div>`;
              }
            }

            // Embed title
            if (embed.title) {
              if (embed.url) {
                embedContent += `<div class="embed-title"><a href="${escapeHtml(embed.url)}" target="_blank" rel="noopener noreferrer">${parseDiscordMarkdown(embed.title)}</a></div>`;
              } else {
                embedContent += `<div class="embed-title">${parseDiscordMarkdown(embed.title)}</div>`;
              }
            }

            // Embed description
            if (embed.description) {
              embedContent += `<div class="embed-description">${parseDiscordMarkdown(embed.description)}</div>`;
            }

            // Embed fields
            if (embed.fields && embed.fields.length > 0) {
              embedContent += '<div class="embed-fields">';
              embed.fields.forEach(field => {
                const inlineClass = field.inline ? 'embed-field-inline' : '';
                embedContent += `<div class="embed-field ${inlineClass}">
                  <div class="embed-field-name">${parseDiscordMarkdown(field.name)}</div>
                  <div class="embed-field-value">${parseDiscordMarkdown(field.value)}</div>
                </div>`;
              });
              embedContent += '</div>';
            }

            // Embed image (large image)
            if (embed.image && embed.image.url) {
              embedContent += `<div class="embed-image-wrapper"><img class="embed-image" src="${escapeHtml(embed.image.url)}" alt="" loading="lazy"></div>`;
            }

            // Embed thumbnail
            let thumbnailHtml = '';
            if (embed.thumbnail && embed.thumbnail.url) {
              thumbnailHtml = `<img class="embed-thumbnail" src="${escapeHtml(embed.thumbnail.url)}" alt="" loading="lazy">`;
            }

            // Embed footer
            if (embed.footer) {
              let footerHtml = '';
              if (embed.footer.icon_url) {
                footerHtml += `<img class="embed-footer-icon" src="${escapeHtml(embed.footer.icon_url)}" alt="">`;
              }
              if (embed.footer.text) {
                footerHtml += `<span class="embed-footer-text">${escapeHtml(embed.footer.text)}</span>`;
              }
              if (embed.timestamp) {
                const date = new Date(embed.timestamp);
                footerHtml += `<span class="embed-footer-separator">•</span><span class="embed-footer-text">${date.toLocaleString('en-US')}</span>`;
              }
              if (footerHtml) {
                embedContent += `<div class="embed-footer">${footerHtml}</div>`;
              }
            }

            // Get embed color (default to Discord blurple if not set)
            const embedColor = embed.color ? `#${embed.color.toString(16).padStart(6, '0')}` : '#5865F2';

            return `
              <div class="discord-embed" style="border-left-color: ${embedColor};">
                <div class="discord-embed-content">
                  <div class="discord-embed-inner">
                    ${embedContent || '<div class="embed-description">(Empty embed)</div>'}
                  </div>
                  ${thumbnailHtml ? `<div class="discord-embed-thumbnail">${thumbnailHtml}</div>` : ''}
                </div>
              </div>
            `;
          }).join('');

          // If embed data exists, avoid duplicating raw content
          content = (rawContent && rawContent.trim() && !rawContent.includes('<message contains'))
            ? parseDiscordMarkdown(rawContent)
            : '';

        } catch (e) {
          console.error('Error parsing embed data:', e);
          embedHtml = '';
          content = rawContent ? parseDiscordMarkdown(rawContent) : '';
        }
      } else if (hadEmbedTag) {
        // Fallback: Parse embed content from old format - embeds are saved as plain text with fields like **Field:** value
        // Format from postSystemMessage: content\n\nauthor\ntitle\ndescription\n**field:** value\nfooter
        const lines = rawContent.split('\n').filter(l => l.trim());
        let embedParts = {
          content: '',
          author: '',
          title: '',
          description: '',
          fields: [],
          footer: ''
        };
        
        // Simple parsing: collect all non-field lines as description, fields separately
        let descriptionLines = [];
        let foundFields = false;
        
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          
          // Check for field pattern: **Field:** value
          if (/^\*\*([^*]+):\*\*\s*(.+)$/.test(line)) {
            const match = line.match(/^\*\*([^*]+):\*\*\s*(.+)$/);
            if (match) {
              foundFields = true;
              // Save description before fields
              if (descriptionLines.length > 0 && embedParts.description === '') {
                embedParts.description = descriptionLines.join('\n');
              }
              embedParts.fields.push({
                name: match[1].trim(),
                value: match[2].trim()
              });
            }
          } else {
            // Regular text line
            if (foundFields) {
              // After fields, this is footer
              embedParts.footer = line;
            } else {
              // Before fields, add to description
              descriptionLines.push(line);
            }
          }
        }
        
        // Save description if we have lines and no fields were found
        if (descriptionLines.length > 0 && embedParts.description === '') {
          embedParts.description = descriptionLines.join('\n');
        }
        
        // Build embed HTML with Discord markdown parsing
        let embedContent = '';
        if (embedParts.title) {
          embedContent += `<div class="embed-title">${parseDiscordMarkdown(embedParts.title)}</div>`;
        }
        if (embedParts.description) {
          embedContent += `<div class="embed-description">${parseDiscordMarkdown(embedParts.description)}</div>`;
        }
        if (embedParts.fields.length > 0) {
          embedContent += '<div class="embed-fields">';
          embedParts.fields.forEach(field => {
            embedContent += `<div class="embed-field">
              <div class="embed-field-name">${parseDiscordMarkdown(field.name)}</div>
              <div class="embed-field-value">${parseDiscordMarkdown(field.value)}</div>
            </div>`;
          });
          embedContent += '</div>';
        }
        if (embedParts.footer) {
          embedContent += `<div class="embed-footer">${parseDiscordMarkdown(embedParts.footer)}</div>`;
        }
        
        embedHtml = `
          <div class="discord-embed">
            <div class="discord-embed-left-border"></div>
            <div class="discord-embed-content">
              <div class="discord-embed-inner">
                ${embedContent || '<div class="embed-description">(Empty embed)</div>'}
              </div>
            </div>
          </div>
        `;
        content = '';
      } else {
        // Regular message - process attachments first (before escaping), then escape and linkify remaining URLs
        let processedContent = processAttachments(rawContent);
        // Escape HTML but preserve the HTML we just added for attachments
        // Split by attachment containers, escape text parts, then rejoin
        // Use a more robust regex that captures the full attachment div including nested content and clearfix div
        const parts = processedContent.split(/(<div class="attachment-container">[\s\S]*?<\/div><div style="clear: both;[\s\S]*?"><\/div>)/);
        processedContent = parts.map((part, index) => {
          if (part.trim().startsWith('<div class="attachment-container">')) {
            return part; // Keep attachment HTML as-is
          }
          // If this part comes after an attachment container, ensure it starts on a new line
          if (index > 0 && parts[index - 1] && parts[index - 1].trim().startsWith('<div class="attachment-container">') && part.trim()) {
            // Add a clear break and ensure text starts on new line
            return '<div style="clear: both; display: block; margin-top: 8px;"></div>' + parseDiscordMarkdown(part);
          }
          // Parse Discord markdown (includes escaping, linkify, and newlines)
          // Make sure to preserve newlines in the text parts - even empty parts need to be processed
          return parseDiscordMarkdown(part);
        }).join('');
        content = processedContent;
      }

      const avatarUrl = log.user_id ? getAvatarUrl(log.user_id) : '';
      const showAvatar = !isGrouped;
      // Ensure avatar URL is valid - use fallback if empty
      const finalAvatarUrl = avatarUrl || `https://cdn.discordapp.com/embed/avatars/${parseInt(log.user_id || '0') % 5}.png`;

      return `
        <div class="message-group ${isGrouped ? 'grouped' : ''}">
          ${showAvatar ? `<img class="avatar" src="${finalAvatarUrl}" alt="${author}" onerror="this.onerror=null; this.src='https://cdn.discordapp.com/embed/avatars/${parseInt(log.user_id || '0') % 5}.png'">` : '<div class="avatar-spacer"></div>'}
          <div class="message-content-wrapper">
            <div class="message-header">
              <span class="author" style="color: ${authorColor}">${author}</span>
              <span class="timestamp">${timestamp}</span>
            </div>
            ${embedHtml || `<div class="message-text">${content}</div>`}
          </div>
        </div>
      `;
    }).join('');

    const userDisplay = escapeHtml(this.user_name || 'Unknown');
    const messageCount = logs.length;

    return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${userDisplay} — ${messageCount} Messages</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        body {
            font-family: 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif;
            background: #36393f;
            color: #dcddde;
            min-height: 100vh;
            padding: 0;
            margin: 0;
            direction: ltr;
        }

        .container {
            width: 100%;
            max-width: 100%;
            margin: 0;
            background: #36393f;
            min-height: 100vh;
            padding: 0;
        }

        .header {
            margin-bottom: 24px;
        }

        .header h1 {
            font-size: 20px;
            font-weight: 600;
            color: #ffffff;
        }

        .header .meta {
            font-size: 14px;
            color: #b9bbbe;
            margin-top: 4px;
        }

        .messages {
            background: #36393f;
            padding: 8px;
        }

        @media (max-width: 768px) {
            .messages {
                padding: 4px;
            }

            .message-group {
                padding-left: 8px;
                padding-right: 8px;
            }

            .avatar,
            .avatar-spacer {
                width: 32px;
                height: 32px;
                margin-right: 12px;
            }

            .message-content-wrapper {
                width: 100%;
            }
        }

        .message-group {
            display: flex;
            padding: 0.125rem 0;
            padding-left: 16px;
            padding-right: 16px;
            position: relative;
            transition: background-color 0.15s ease-out;
        }

        .message-group:hover {
            background-color: #32353b;
        }

        .message-group.grouped {
            padding-top: 0.125rem;
        }

        .avatar {
            width: 40px;
            height: 40px;
            border-radius: 50%;
            margin-right: 16px;
            flex-shrink: 0;
            cursor: pointer;
        }

        .avatar-spacer {
            width: 40px;
            height: 0;
            margin-right: 16px;
            flex-shrink: 0;
        }

        .message-content-wrapper {
            flex: 1;
            min-width: 0;
            padding-top: 0.125rem;
        }

        .message-header {
            display: flex;
            align-items: baseline;
            margin-bottom: 4px;
            line-height: 1.375rem;
        }

        .author {
            font-weight: 500;
            font-size: 16px;
            margin-right: 6px;
            cursor: pointer;
        }

        .author:hover {
            text-decoration: underline;
        }

        .timestamp {
            font-size: 12px;
            color: #72767d;
            margin-left: 6px;
            direction: ltr;
        }

        .message-text {
            font-size: 16px;
            line-height: 1.375rem;
            color: #dcddde;
            word-wrap: break-word;
            white-space: normal;
            display: block !important;
            clear: both !important;
            width: 100% !important;
            float: none !important;
        }

        .message-text .attachment-container {
            margin-top: 8px;
            margin-bottom: 8px;
            display: block !important;
            clear: both !important;
            width: 100% !important;
            float: none !important;
        }

        .message-text .attachment-container + *,
        .message-text .attachment-container ~ * {
            clear: both !important;
            display: block !important;
            float: none !important;
        }

        .message-text br {
            display: block;
            content: "";
            margin: 0;
            line-height: 1.375rem;
        }

        .message-text strong {
            font-weight: 600;
            color: #ffffff;
        }

        .message-text em {
            font-style: italic;
        }

        .message-text del {
            text-decoration: line-through;
            opacity: 0.7;
        }

        .message-text .inline-code {
            background: #2f3136;
            padding: 2px 4px;
            border-radius: 3px;
            font-family: 'Consolas', 'Monaco', monospace;
            font-size: 14px;
            color: #e3e4e6;
        }

        .message-text pre {
            background: #2f3136;
            padding: 8px;
            border-radius: 4px;
            margin: 4px 0;
            overflow-x: auto;
        }

        .message-text .code-block {
            font-family: 'Consolas', 'Monaco', monospace;
            font-size: 14px;
            color: #e3e4e6;
            white-space: pre;
        }

        .message-text a,
        .discord-embed a {
            color: #00aff4;
            text-decoration: none;
        }

        .message-text a:hover,
        .discord-embed a:hover {
            text-decoration: underline;
        }

        .log-link-display {
            display: block;
            margin: 4px 0;
            color: #dcddde;
            font-size: 15px;
        }

        .discord-embed {
            display: flex;
            margin-top: 8px;
            max-width: 520px;
            border-left: 4px solid #202225;
            background: #2f3136;
            border-radius: 4px;
        }

        .discord-embed-content {
            display: flex;
            padding: 8px 16px 16px 12px;
            width: 100%;
        }

        .discord-embed-inner {
            flex: 1;
            min-width: 0;
        }

        .discord-embed-thumbnail {
            margin-left: 16px;
            flex-shrink: 0;
        }

        .embed-thumbnail {
            max-width: 80px;
            max-height: 80px;
            border-radius: 4px;
            object-fit: contain;
        }

        .embed-author {
            display: flex;
            align-items: center;
            margin-bottom: 8px;
        }

        .embed-author-icon {
            width: 24px;
            height: 24px;
            border-radius: 50%;
            margin-right: 8px;
        }

        .embed-author-name {
            font-size: 14px;
            font-weight: 600;
            color: #ffffff;
            text-decoration: none;
        }

        .embed-title {
            font-size: 16px;
            font-weight: 600;
            color: #ffffff;
            margin-bottom: 8px;
            word-wrap: break-word;
        }

        .embed-title a {
            color: #00aff4;
            text-decoration: none;
        }

        .embed-description {
            font-size: 14px;
            color: #dcddde;
            line-height: 1.375;
            white-space: pre-wrap;
            margin-bottom: 8px;
        }

        .embed-fields {
            display: flex;
            flex-wrap: wrap;
            margin-top: 8px;
            margin-bottom: 8px;
        }

        .embed-field {
            flex: 1 0 100%;
            min-width: 0;
            margin-bottom: 8px;
        }

        .embed-field-inline {
            flex: 1 0 auto;
            min-width: 150px;
            margin-right: 8px;
        }

        .embed-field-name {
            font-size: 14px;
            font-weight: 600;
            color: #ffffff;
            margin-bottom: 2px;
        }

        .embed-field-value {
            font-size: 14px;
            color: #dcddde;
            line-height: 1.375;
            white-space: pre-wrap;
        }

        .embed-image-wrapper {
            margin-top: 16px;
        }

        .embed-image {
            max-width: 100%;
            max-height: 300px;
            border-radius: 4px;
        }

        .embed-footer {
            display: flex;
            align-items: center;
            margin-top: 8px;
            font-size: 12px;
            color: #dcddde;
        }

        .embed-footer-icon {
            width: 20px;
            height: 20px;
            border-radius: 50%;
            margin-right: 8px;
        }

        .embed-footer-separator {
            margin: 0 4px;
            font-weight: 600;
        }



        .discord-embed-description strong,
        .embed-title strong,
        .embed-field-name strong {
            font-weight: 600;
            color: #ffffff;
        }

        .discord-embed-description em,
        .embed-field-value em {
            font-style: italic;
        }

        .discord-embed-description del,
        .embed-field-value del {
            text-decoration: line-through;
            opacity: 0.7;
        }

        .discord-embed-description .inline-code,
        .embed-field-value .inline-code {
            background: rgba(0, 0, 0, 0.3);
            padding: 2px 4px;
            border-radius: 3px;
            font-family: 'Consolas', 'Monaco', monospace;
            font-size: 13px;
            color: #e3e4e6;
        }

        .discord-embed-description pre,
        .embed-field-value pre {
            background: rgba(0, 0, 0, 0.3);
            padding: 8px;
            border-radius: 4px;
            margin: 4px 0;
            overflow-x: auto;
        }

        .discord-embed-description .code-block,
        .embed-field-value .code-block {
            font-family: 'Consolas', 'Monaco', monospace;
            font-size: 13px;
            color: #e3e4e6;
            white-space: pre;
        }

        .attachment-container {
            margin-top: 8px;
            margin-bottom: 8px;
            display: block !important;
            clear: both !important;
            width: 100% !important;
            overflow: hidden;
            position: relative;
            float: none !important;
        }

        .attachment-container::after {
            content: "";
            display: block;
            clear: both;
            height: 0;
            line-height: 0;
        }

        .attachment-container + *,
        .attachment-container + br,
        .attachment-container ~ * {
            clear: both !important;
            display: block !important;
            float: none !important;
        }

        .attachment-image {
            max-width: 100%;
            max-height: 400px;
            border-radius: 4px;
            cursor: pointer;
            display: block;
            margin-bottom: 4px;
            clear: both;
            float: none;
            position: relative;
        }

        .attachment-image:hover {
            opacity: 0.9;
        }

        .attachment-info {
            font-size: 12px;
            color: #72767d;
        }

        .attachment-info a {
            color: #00aff4;
            text-decoration: none;
        }

        .attachment-info a:hover {
            text-decoration: underline;
        }

        .attachment-link {
            color: #00aff4;
            text-decoration: none;
            display: inline-block;
            padding: 4px 8px;
            background: #2f3136;
            border-radius: 4px;
            font-size: 14px;
        }

        .attachment-link:hover {
            background: #36393f;
            text-decoration: underline;
        }

        @media (max-width: 768px) {
            .messages {
                padding: 8px 12px;
            }

            .message-group {
                padding-left: 8px;
                padding-right: 8px;
            }

            .avatar {
                width: 32px;
                height: 32px;
                margin-right: 12px;
            }

            .avatar-spacer {
                width: 32px;
                margin-right: 12px;
            }
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>${userDisplay}</h1>
            <div class="meta">${messageCount} message${messageCount === 1 ? "" : "s"}</div>
        </div>

        <div class="messages">
            ${messagesHtml}
        </div>
    </div>
</body>
</html>`;

  }
}

module.exports = Thread;
const threads = require("./threads");
const notes = require("./notes");
