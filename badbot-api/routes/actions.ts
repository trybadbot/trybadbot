import { Router } from "..";
import { ensureActiveSubscription } from "../_utils/subscriptionGate";
import { redis } from "../base/redis"
import { signPublish } from "../_utils/internalSign";
import { redis_cache } from "../base/redis_cache"
import { getGuilds } from "../_utils/guilds";
import { prisma } from "../base/prisma";
import { getUser } from "../_utils/userCache";
Router.set("actions", async function (request, response) {
  if (!request.query.guild_id) return response.status(400).json({ error: "No guild_id provided in params." });
  if (!request.headers.authorization) return response.status(401).json({ error: "no authorization code" });

  const guilds = await getGuilds(request.headers.authorization);
  if (guilds.error) return response.status(403).json("NO_ACCESS");

  const guild = guilds.filter((g: any) => (g.permissions & 8) === 8).find((g: { id: string }) => g.id === request.query.guild_id);
  if (!guild) {
    // Audit log: Permission denied or not in guild
    const allGuilds = Array.isArray(guilds) ? guilds : [];
    const foundGuild = allGuilds.find((g: { id: string }) => g.id === request.query.guild_id);
    if (foundGuild && (foundGuild.permissions & 8) !== 8) {
      console.warn(`[AUDIT] Permission denied - User attempted to access guild ${request.query.guild_id} without administrator permission`);
    }
    return response.status(403).json("NO ACCESS");
  }
  if (!(await ensureActiveSubscription(guild.id, response))) return;

  const page = Number(request.query.page) || 1;
  const MAX_LIMIT = 20;

  const filter: Record<string, unknown> = { guild: request.query.guild_id };
  if (request.query.type && request.query.type !== "warn" && request.query.type !== "all") filter.action = request.query.type;
  if (request.query.user_id) filter["OR"] = [{ member: request.query.user_id }, { by: request.query.user_id }];

  const cacheKey = `actions:${request.query.guild_id}:${page}:${request.query.type || "all"}:${request.query.sort || "1"}:${request.query.user_id || "none"}`;

  const cached = await redis_cache.get(cacheKey);
  if (cached) {
    return response.status(200).json(JSON.parse(cached));
  }

  const [totalActions, actions] = request.query.type === "warn" ? await Promise.all([
    prisma.warnings.count({ where: filter }),
    prisma.warnings.findMany({
      where: filter,
      take: MAX_LIMIT,
      skip: (page - 1) * MAX_LIMIT,
      orderBy: {
        last_modified: request.query.sort === "-1" ? "desc" : "asc",
      },
    })
  ]) : await Promise.all([
    prisma.actions.count({ where: filter }),
    prisma.actions.findMany({
      where: filter,
      take: MAX_LIMIT,
      skip: (page - 1) * MAX_LIMIT,
      orderBy: {
        lastmodified: request.query.sort === "-1" ? "desc" : "asc",
      },
    })
  ]);

  const rawUserIDs = [...actions.map(p => p.member), ...actions.map(p => p.by)];
  const userIDs = [...new Set(rawUserIDs.filter(id => id != null))] as string[];
  const users = await Promise.all(userIDs.map(id => getUser(id)));
    const responseData = {
      total: totalActions,
      actions,
        users: users
          .filter(Boolean)
          .map(u => ({
            id: u.id,
            name: u.name,
            discriminator: String(u.discriminator).padStart(4, "0"),
            avatar: u.avatar,
            cachedAt: Date.now(),
          })),
    };

    await redis_cache.set(cacheKey, JSON.stringify(responseData), "EX", 60 * 60); // 1 hour

  return response.status(200).json(responseData);
});


Router.set("deleteActions", async function (request, response) {
  if (!request.headers.authorization) return response.status(401).json({ error: "no authorization code" });
  if (!request.body.guild_id) {
    return response.status(401).json({ error: "No guild_id in the body", success: false });
  }

  const guilds = await getGuilds(request.headers.authorization);
  const guild = guilds.filter((g: any) => (g.permissions & 8) === 8).find((g: { id: string }) => g.id === request.body.guild_id);
  if (!guild) {
    // Audit log: Permission denied or not in guild
    const allGuilds = Array.isArray(guilds) ? guilds : [];
    const foundGuild = allGuilds.find((g: { id: string }) => g.id === request.body.guild_id);
    if (foundGuild && (foundGuild.permissions & 8) !== 8) {
      console.warn(`[AUDIT] Permission denied - User attempted to delete actions in guild ${request.body.guild_id} without administrator permission`);
    }
    return response.status(403).json("NO ACCESS");
  }
  if (!(await ensureActiveSubscription(guild.id, response))) return;

  const id = typeof request.body.id === "number" ? request.body.id : parseInt(request.body.id);
  if (isNaN(id)) return response.status(400).json({ error: "Invalid id", success: false });

  let action = await prisma.actions.findUnique({ where: { id } });

  // Only signal the bot to reverse the action AFTER confirming the action belongs to the guild the
  // caller administers — otherwise any guild admin could enumerate action ids and unban/unmute in
  // guilds they do not administer. A missing or foreign action is reported as not-found rather than
  // silently returning success for a no-op.
  if (!action || action.guild !== request.body.guild_id) {
    return response.status(404).json({ error: "Action not found", success: false });
  }

  await redis.publish("mod_actions", signPublish(JSON.stringify(action)));
  await prisma.actions.delete({ where: { id } });
  let cursor = "0";
  do {
    const [nextCursor, keys] = await redis_cache.scan(cursor, "MATCH", `actions:${guild.id}:*`, "COUNT", 100);
    if (keys.length > 0) {
      await redis_cache.del(...keys);
    }
    cursor = nextCursor;
  } while (cursor !== "0");

  return response.status(200).json({ success: true });
});



Router.set("editAction", async function (request, response) {
  if (!request.headers.authorization) return response.status(401).json({ error: "no authorization code" });
  if (!request.body.guild_id) {
    return response.status(401).json({ error: "No guild_id in the body", success: false });
  }

  const guilds = await getGuilds(request.headers.authorization);
  const guild = guilds.filter((g: any) => (g.permissions & 8) === 8).find((g: { id: string }) => g.id === request.body.guild_id);
  if (!guild) {
    // Audit log: Permission denied or not in guild
    const allGuilds = Array.isArray(guilds) ? guilds : [];
    const foundGuild = allGuilds.find((g: { id: string }) => g.id === request.body.guild_id);
    if (foundGuild && (foundGuild.permissions & 8) !== 8) {
      console.warn(`[AUDIT] Permission denied - User attempted to edit action in guild ${request.body.guild_id} without administrator permission`);
    }
    return response.status(403).json("NO ACCESS");
  }
  if (!(await ensureActiveSubscription(guild.id, response))) return;

  if (!request.body.id) return response.status(400).json({ error: "Please provide the _id to edit an action." });
  if (!request.body.time && !request.body.reason)
    return response.status(400).json({ error: "Nothing was provided to change. Need a new time or reason." });

  const payload: Record<string, unknown> = {};
  if (request.body.type !== "warning" && request.body.time) payload.time = request.body.time;
  if (request.body.reason) payload.reason = request.body.reason;

  if (request.body.type === "warning") {
    await prisma.warnings.update({ where: { id: request.body.id }, data: payload });
  } else {
    await prisma.actions.update({ where: { id: request.body.id }, data: payload });
  }

  // Use SCAN to delete matching keys in batches (avoid KEYS)
  let cursor = "0";
  do {
    const [nextCursor, keys] = await redis_cache.scan(cursor, "MATCH", `actions:${guild.id}:*`, "COUNT", 100);
    if (keys.length > 0) {
      await redis_cache.del(...keys);
    }
    cursor = nextCursor;
  } while (cursor !== "0");

  return response.status(200).json({ success: true });
});

