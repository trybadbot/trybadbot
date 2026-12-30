const config = require("../config");
const knex = require("knex")(config.knex);

async function ensureCycleExists() {
  const cycle = await knex("activity_cycle").first();
  if (!cycle) {
    await knex("activity_cycle").insert({ start_date: new Date(), last_week_report: 0 });
    return { start_date: new Date(), last_week_report: 0 };
  }
  return cycle;
}

async function recordStaffReply(userId, bot) {
  // Ensure cycle exists (create on first staff message)
  let cycle = await knex("activity_cycle").first();
  if (!cycle) {
    await knex("activity_cycle").insert({ start_date: new Date(), last_week_report: 0 });
    cycle = await knex("activity_cycle").first();
  }

  // Upsert staff_activity
  const existing = await knex("staff_activity").where("user_id", userId).first();
  if (existing) {
    await knex("staff_activity").where("user_id", userId).update({ messages: existing.messages + 1 });
  } else {
    await knex("staff_activity").insert({ user_id: userId, messages: 1 });
  }

  // After increment, check weekly/monthly
  await checkReportsAndMaybeSend(bot);
}

async function getTop(limit = 10) {
  return await knex("staff_activity").select("user_id", "messages").orderBy("messages", "desc").limit(limit);
}

async function getUserCount(userId) {
  const row = await knex("staff_activity").where("user_id", userId).first();
  return row ? row.messages : 0;
}

async function checkReportsAndMaybeSend(bot) {
  const cycle = await knex("activity_cycle").first();
  if (!cycle || !cycle.start_date) return;

  const start = new Date(cycle.start_date).getTime();
  const now = Date.now();
  const days_since_start = Math.floor((now - start) / (1000 * 60 * 60 * 24));

  // Weekly checks
  const next_week_threshold = (cycle.last_week_report + 1) * 7;
  if (days_since_start >= next_week_threshold) {
    // Send weekly leaderboard
    const top = await getTop(10);
    const lines = top.map((t, i) => `${i + 1}. <@${t.user_id}> — ${t.messages} replies`);
    const content = `📊 Weekly Support Activity\n\n${lines.join("\n")}`;
    try {
      if (!config.activityReportChannelId) {
        console.warn("[activity] activityReportChannelId not configured; skipping weekly report send.");
      } else {
        await bot.createMessage(config.activityReportChannelId, { content });
      }
    } catch (e) {
      console.error("[activity] Failed to send weekly report:", e);
    }
    // increment last_week_report
    await knex("activity_cycle").update({ last_week_report: cycle.last_week_report + 1 });
  }

  // Monthly check (30 days)
  if (days_since_start >= 30) {
    const top = await getTop(10);
    const lines = top.map((t, i) => `${i + 1}. <@${t.user_id}> — ${t.messages} replies`);
    const content = `🏆 Monthly Support Leaderboard\n\n${lines.join("\n")}`;
    try {
      if (!config.activityReportChannelId) {
        console.warn("[activity] activityReportChannelId not configured; skipping monthly report send.");
      } else {
        await bot.createMessage(config.activityReportChannelId, { content });
      }
    } catch (e) {
      console.error("[activity] Failed to send monthly report:", e);
    }
    // Clear counters and reset cycle
    await knex("staff_activity").del();
    await knex("activity_cycle").del();
  }
}

module.exports = {
  recordStaffReply,
  getTop,
  getUserCount,
  checkReportsAndMaybeSend
};

