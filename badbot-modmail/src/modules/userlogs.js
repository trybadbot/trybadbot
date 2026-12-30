const Eris = require("eris");
const moment = require("moment");
const threads = require("../data/threads");
const threadUtils = require("../utils/threadUtils");
const utils = require("../utils/utils");
const userlogsInteraction = require("../interactions/userlogs");

/**
 * @param {Eris.CommandClient} bot
 */
module.exports = (bot) => {
  // Detailed user logs command - Specific roles only
  threadUtils.addInboxServerCommand(bot, "userlogs", async (msg, args, thread) => {
    // Check if user has allowed role
    if (!userlogsInteraction.hasAllowedRole(msg.member)) {
      return bot.createMessage(msg.channel.id, "❌ You don't have permission to use this command!");
    }

    let userId = thread && thread.user_id;

    if (args.length > 0) {
      userId = utils.getUserMention(args.join(" "));
    }

    if (!userId) {
      return bot.createMessage(msg.channel.id, "❌ Please provide a user mention or ID!\nUsage: `!userlogs <user_id>`");
    }

    // Get all closed threads for this user
    let userThreads = await threads.getClosedThreadsByUserId(userId);

    if (!userThreads.length) {
      return bot.createMessage(msg.channel.id, `❌ No logs found for <@${userId}>`);
    }

    // Sort by date (newest first)
    userThreads.sort((a, b) => {
      if (a.created_at > b.created_at) return -1;
      if (a.created_at < b.created_at) return 1;
      return 0;
    });

    const perPage = 5;
    const totalPages = Math.ceil(userThreads.length / perPage);
    const page = 0;
    
    // Generate unique ID for this pagination session using crypto
    const crypto = require("crypto");
    const uniqueId = `${msg.author.id}_${crypto.randomBytes(8).toString('hex')}`;
    
    // Store pagination data
    userlogsInteraction.paginationData.set(uniqueId, {
      userId,
      userThreads,
      page,
      perPage,
      channelId: msg.channel.id,
      expires: Date.now() + 600000 // 10 minutes
    });

    const embed = await userlogsInteraction.buildLogsEmbed(userThreads, userId, page, perPage);
    const components = totalPages > 1 ? userlogsInteraction.buildPaginationButtons(page, totalPages, uniqueId) : [];

    await bot.createMessage(msg.channel.id, { 
      embeds: [embed],
      components: components
    });
  });

  // Quick stats command
  threadUtils.addInboxServerCommand(bot, "userstats", async (msg, args, thread) => {
    // Check if user has allowed role
    if (!userlogsInteraction.hasAllowedRole(msg.member)) {
      return bot.createMessage(msg.channel.id, "❌ You don't have permission to use this command!");
    }

    let userId = thread && thread.user_id;

    if (args.length > 0) {
      userId = utils.getUserMention(args.join(" "));
    }

    if (!userId) {
      return bot.createMessage(msg.channel.id, "❌ Please provide a user mention or ID!\nUsage: `!userstats <user_id>`");
    }

    // Get all closed threads for this user
    let userThreads = await threads.getClosedThreadsByUserId(userId);

    if (!userThreads.length) {
      return bot.createMessage(msg.channel.id, `❌ No logs found for <@${userId}>`);
    }

    // Calculate stats
    const totalThreads = userThreads.length;
    
    // Get unique staff members who closed threads
    const staffMembers = {};
    userThreads.forEach(t => {
      const closer = t.scheduled_close_name || "Unknown";
      staffMembers[closer] = (staffMembers[closer] || 0) + 1;
    });

    // Sort staff by most closures
    const sortedStaff = Object.entries(staffMembers)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);

    // Get topics
    const topics = {};
    userThreads.forEach(t => {
      const topic = t.topic || "No topic";
      topics[topic] = (topics[topic] || 0) + 1;
    });

    const sortedTopics = Object.entries(topics)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    // First and last thread dates
    const firstThread = userThreads[userThreads.length - 1];
    const lastThread = userThreads[0];

    const embed = {
      color: 0x57F287,
      author: {
        name: "User Statistics",
        icon_url: "https://probot.io/static/media/probot_logo.png"
      },
      title: `📊 Stats for User`,
      description: `<@${userId}> (${userId})`,
      fields: [
        {
          name: "📝 Total Threads",
          value: `\`${totalThreads}\``,
          inline: true
        },
        {
          name: "📅 First Thread",
          value: moment.utc(firstThread.created_at).format("YYYY-MM-DD"),
          inline: true
        },
        {
          name: "📅 Last Thread",
          value: moment.utc(lastThread.created_at).format("YYYY-MM-DD"),
          inline: true
        },
        {
          name: "👥 Staff Members (Top 10)",
          value: sortedStaff.map(([name, count]) => `${name}: \`${count}\``).join("\n") || "None",
          inline: false
        },
        {
          name: "🏷️ Topics (Top 5)",
          value: sortedTopics.map(([topic, count]) => `${topic}: \`${count}\``).join("\n") || "None",
          inline: false
        }
      ],
      footer: {
        text: "BadBot Modmail System"
      },
      timestamp: new Date()
    };

    await bot.createMessage(msg.channel.id, { embeds: [embed] });
  });

  // Clean up expired pagination data every 5 minutes
  setInterval(() => {
    const now = Date.now();
    for (const [key, data] of userlogsInteraction.paginationData.entries()) {
      if (now > data.expires) {
        userlogsInteraction.paginationData.delete(key);
      }
    }
  }, 300000);
};
