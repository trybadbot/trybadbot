const activity = require("../utils/activity");
const utils = require("../utils/utils");
const config = require("../config");

console.log("Activity module loaded");

module.exports = (bot) => {
  // Helper permission check: staff OR admin OR community team
  function hasPermission(member) {
    return utils.isStaff(member) || utils.isAdmin(member) || utils.isCommunityTeam(member);
  }

  bot.registerCommand("top", async (msg) => {
    const REQUIRED_ROLE = config.activityCommandRoleId;
    if (!REQUIRED_ROLE) return; 
    if (!msg.member || !msg.member.roles || !msg.member.roles.includes(REQUIRED_ROLE)) {
      return; 
    }
    const top = await activity.getTop(10);
    if (!top || top.length === 0) {
      return bot.createMessage(msg.channel.id, "📊 Current Support Activity\n\nNo activity recorded yet.");
    }
    const lines = top.map((t, i) => `${i + 1}. <@${t.user_id}> — ${t.messages} replies`);
    const content = `📊 Current Support Activity\n\n${lines.join("\n")}`;
    return bot.createMessage(msg.channel.id, content);
  });

  bot.registerCommand("weekly", async (msg) => {
    const REQUIRED_ROLE = config.activityCommandRoleId || "1445393381772496958";
    if (!msg.member || !msg.member.roles || !msg.member.roles.includes(REQUIRED_ROLE)) {
      return msg.channel.createMessage("❌ You are not allowed to use this command.");
    }
    const top = await activity.getTop(10);
    if (!top || top.length === 0) {
      return bot.createMessage(msg.channel.id, "📊 Weekly Support Activity\n\nNo activity recorded yet.");
    }
    const lines = top.map((t, i) => `${i + 1}. <@${t.user_id}> — ${t.messages} replies`);
    const content = `📊 Weekly Support Activity\n\n${lines.join("\n")}`;
    return bot.createMessage(msg.channel.id, content);
  });

  bot.registerCommand("monthly", async (msg) => {
    const REQUIRED_ROLE = config.activityCommandRoleId || "1445393381772496958";
    if (!msg.member || !msg.member.roles || !msg.member.roles.includes(REQUIRED_ROLE)) {
      return msg.channel.createMessage("❌ You are not allowed to use this command.");
    }
    const top = await activity.getTop(10);
    if (!top || top.length === 0) {
      return bot.createMessage(msg.channel.id, "🏆 Monthly Support Leaderboard\n\nNo activity recorded yet.");
    }
    const lines = top.map((t, i) => `${i + 1}. <@${t.user_id}> — ${t.messages} replies`);
    const content = `🏆 Monthly Support Leaderboard\n\n${lines.join("\n")}`;
    return bot.createMessage(msg.channel.id, content);
  });

  bot.registerCommand("mystats", async (msg) => {
    const REQUIRED_ROLE = config.activityCommandRoleId || "1445393381772496958";
    if (!msg.member || !msg.member.roles || !msg.member.roles.includes(REQUIRED_ROLE)) {
      return msg.channel.createMessage("❌ You are not allowed to use this command.");
    }
    const count = await activity.getUserCount(msg.author.id);
    const content = `📈 Your Support Activity\n\nReplies sent: ${count}`;
    return bot.createMessage(msg.channel.id, content);
  });
};

