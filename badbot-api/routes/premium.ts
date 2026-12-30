import { createCanvas, loadImage } from "canvas";
import nfetch from "node-fetch";
import { Router } from "..";
import { redis } from "../base/redis"
import { signPublish } from "../_utils/internalSign";
import configs from "../configs";
import { convertToBase64 } from "../_utils/utils";
import { getGuilds } from "../_utils/guilds";
import { prisma } from "../base/prisma";
import https from "https";
import { AlertColors, sendAlert } from "../_utils/alerts";
import { decryptToken, encryptToken } from "../_utils/tokenCrypto";
import { PremiumBotTokenSchema } from "../validations/validations";
import { clearGrace, getTokenStatus, isPendingBotid, newPendingBotid, setTokenStatus } from "../_utils/premiumState";
import { Logger } from "../base/logger";
import { DiscordRequestError, fetchWithRateLimit } from "../_utils/discordFetch";
import {
  PrimeExchangeError,
  PrimeExchangeFailure,
  PrimeInviteFailure,
  resolvePrimeInvite
} from "../_utils/primeInvite";

const logger = Logger.get('Premium');

const RATELIMIT_TTL_SECONDS = 600;
const primeCreds = convertToBase64(`${configs.premium.id}:${configs.premium.secret}`);

// Must equal, byte for byte, the redirect_uri the dashboard put on the authorize URL, or Discord
// refuses the exchange — and the refusal is fatal, where the pre-#513 code discarded the result.
// The dashboard sends `${NEXT_PUBLIC_API_URL}/invite/prime`, which is an API origin this service
// cannot read, so PREMIUM_REDIRECT_URI_INVITE has to carry it anywhere that value is not
// `${CLIENT_WEB_URL}/api` — staging and local both are.
//
// Resolved once, at boot, and announced: two repositories deriving the same must-match string from
// two different variables is a 100%-closed failure that otherwise shows up only as customers saying
// the invite did not work. The line below is what an operator compares against the dashboard build.
const PRIME_REDIRECT_URI = configs.premium.redirect_uri_invite || `${configs.client.web_url}/api/invite/prime`;

if (configs.premium.redirect_uri_invite) {
  logger.info(`Prime invite redirect_uri (PREMIUM_REDIRECT_URI_INVITE): ${PRIME_REDIRECT_URI}`);
} else {
  logger.warn(
    `Prime invite redirect_uri derived from CLIENT_WEB_URL: ${PRIME_REDIRECT_URI} — every Prime invite ` +
      `fails unless this matches the dashboard's NEXT_PUBLIC_API_URL + "/invite/prime". Set ` +
      `PREMIUM_REDIRECT_URI_INVITE to pin it.`
  );
}

const DISCORD_API = "https://discord.com/api/v10";
const DISCORD_TIMEOUT_MS = 10000;

/** Wall clock for the Prime code exchange, retries included. See exchangePrimeCode. */
const PRIME_EXCHANGE_TIMEOUT_MS = 20000;

// Discord application flags. Each intent has an approved bit and a "limited" bit granted to bots in
// under 100 guilds; either satisfies us, because both mean the gateway will actually deliver events.
const FLAG_GUILD_MEMBERS = (1 << 14) | (1 << 15);
const FLAG_MESSAGE_CONTENT = (1 << 18) | (1 << 19);

// A dashboard session could otherwise be used as an unlimited token-validation oracle against Discord.
const TOKEN_ATTEMPT_LIMIT = 10;
const TOKEN_ATTEMPT_TTL_SECONDS = 3600;

async function discordGet(path: string, token: string): Promise<{ status: number; body: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DISCORD_TIMEOUT_MS);
  try {
    const result = await nfetch(`${DISCORD_API}${path}`, {
      headers: { Authorization: `Bot ${token}` },
      agent: new https.Agent(),
      signal: controller.signal as any,
    });
    return { status: result.status, body: await result.json().catch(() => null) };
  } catch (err) {
    logger.error(`discordGet ${path} failed: ${err}`);
    return { status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

Router.set("editPremium", async function (req, res) {
  if (!req.headers.authorization) return res.status(404).json({ error: "Wrong Authorization" });

  const userIdQuery = await prisma.users_Tokens.findUnique({
    where: {
      id: req.headers.authorization,
    },
  });
  if (!userIdQuery) return res.status(401).json({ error: "wrong token" });

  if (req.body._id) {
    return res.status(404).json({ error: "this method is deprecated" });
  }

  const n = Number(req.body.n);
  if (!Number.isInteger(n) || n <= 2) return res.status(404).json({ error: "wrong botnumber" });

  let premium = await prisma.premium.findFirst({
    where: {
      n,
      ...(req.body.serverId ? {} : { billing: userIdQuery.user })
    }
  })
  if (!premium) return res.status(401).json({ error: "wrong botnumber" });

  if (req.body.serverId) {
    // get all user guilds from the cache
    const doc = await prisma.user.findUnique({ where: { id: userIdQuery.user } });
    if (!doc) return res.status(401).json({ error: "User not found" });
    const accessToken = JSON.parse(doc.access || "{}").access_token;
    const guilds = await getGuilds(accessToken, false, userIdQuery);
    if (guilds.error) return res.status(guilds.status || 500).json(guilds);

    // This branch deliberately skips the `billing` filter above so a guild administrator who is not
    // the payer can still customise the bot serving their server — but that only holds while the bot
    // is actually bound to a guild they administer. An unbound row has no guild to authorise against,
    // so it is restricted to its owner; otherwise anyone could bind a subscription they do not own
    // (`n` is rendered on the dashboard card) to a guild of their choosing.
    if (premium.serverid) {
      if (premium.serverid !== req.body.serverId) return res.status(401).json({ error: "forbidden" });
    } else if (premium.billing !== userIdQuery.user && premium.billing2 !== userIdQuery.user) {
      console.warn(`[AUDIT] Ownership denied - User ${userIdQuery.user} attempted to bind unbound premium #${premium.n}`);
      return res.status(401).json({ error: "forbidden" });
    }

    const managedServer = guilds.find((guild: any) => guild.id === req.body.serverId);
    if (!managedServer || (managedServer.permissions & 8) !== 8) {
      // Audit log: Permission denied
      console.warn(`[AUDIT] Permission denied - User ${userIdQuery.user} attempted to access guild ${req.body.serverId} without administrator permission`);
      return res.status(401).json({ error: "Administrator is required" });
    }
  }

  // BYOT: the customer supplies their own bot token. Validate it against Discord, store it encrypted,
  // then let the customization below run against the bot we just linked.
  if (req.body.token) {
    // Defence in depth. Both paths above already establish ownership for an unbound row, but linking
    // a token decides which bot a paid subscription runs on — it is owner-only, never guild-admin.
    if (premium.billing !== userIdQuery.user && premium.billing2 !== userIdQuery.user) {
      return res.status(403).json({ error: "not_subscription_owner" });
    }

    if (!premium.end || new Date(premium.end) < new Date()) {
      return res.status(400).json({ error: "subscription_inactive" });
    }

    // Read-then-charge, and charge only for rejections that are the customer's to fix. Charging up
    // front also billed our own outages (a Discord 5xx, a timeout) against their budget, and the TTL
    // was a second command — if INCR landed and EXPIRE was rejected by the client's ~2s
    // commandTimeout, the key survived forever and the subscription could never link again.
    const attemptKey = `premium_token_attempts_${premium.n}`;
    if (Number(await redis.get(attemptKey)) >= TOKEN_ATTEMPT_LIMIT) {
      return res.status(429).json({ error: "token_attempts_exceeded" });
    }
    const chargeAttempt = async () => {
      // SET NX carries the TTL, so the key can never be created without one.
      await redis.set(attemptKey, "0", "EX", TOKEN_ATTEMPT_TTL_SECONDS, "NX");
      await redis.incr(attemptKey);
    };

    const parsed = PremiumBotTokenSchema.safeParse(req.body.token);
    if (!parsed.success) {
      await chargeAttempt();
      return res.status(400).json({ error: "invalid_token" });
    }
    const rawToken = parsed.data;

    // Only Discord telling us the credential is bad means the token is bad. A timeout, a 429 or a 5xx
    // says nothing about the token, and reporting those as invalid_token would send a customer off to
    // regenerate a perfectly good one.
    const unreachable = (status: number) => status === 0 || status === 429 || status >= 500;

    const me = await discordGet("/users/@me", rawToken);
    if (unreachable(me.status)) return res.status(503).json({ error: "discord_unreachable" });
    if (me.status !== 200 || !me.body?.id) {
      await chargeAttempt();
      return res.status(400).json({ error: "invalid_token" });
    }
    if (me.body.bot !== true) {
      await chargeAttempt();
      return res.status(400).json({ error: "not_a_bot_token" });
    }

    const app = await discordGet("/applications/@me", rawToken);
    if (unreachable(app.status)) return res.status(503).json({ error: "discord_unreachable" });
    if (app.status !== 200 || !app.body) {
      await chargeAttempt();
      return res.status(400).json({ error: "invalid_token" });
    }
    if (app.body.bot_require_code_grant === true) return res.status(400).json({ error: "code_grant_required" });

    const flags = Number(app.body.flags) || 0;
    if (!(flags & FLAG_GUILD_MEMBERS) || !(flags & FLAG_MESSAGE_CONTENT)) {
      return res.status(400).json({ error: "intents_missing" });
    }

    // Only a row with a live entitlement can claim a bot. Released rows deliberately keep `botid`
    // through the grace window, and matching those would 409 a customer who lapsed and re-purchased
    // against their own invisible dead row — with no self-service way out until the purge cron runs.
    // `botid` is UNIQUE, so ANY other row holding this id blocks the write — not just a live one.
    // Only a live subscription is a real conflict; a released row still carrying the id through its
    // grace window is released to a sentinel so the customer can re-link their own bot. Without this
    // the update failed as a raw Prisma unique violation (a 500), not a usable error.
    const clash = await prisma.premium.findFirst({
      where: { botid: me.body.id, n: { not: premium.n } }
    });
    if (clash) {
      const clashActive = clash.end && new Date(clash.end) > new Date();
      if (clashActive) return res.status(409).json({ error: "bot_already_linked" });

      await prisma.premium.update({
        where: { n: clash.n },
        data: { botid: newPendingBotid(), token: null }
      });
      await setTokenStatus(clash.n, "pending_token");
      logger.info(`Released bot ${me.body.id} from inactive premium #${clash.n} so #${premium.n} can link it`);
    }

    // Binding resolves before status, so token_status describes the row we are about to write.
    const nextServerId = premium.serverid ?? (typeof req.body.serverId === "string" ? req.body.serverId : null);

    premium = await prisma.premium.update({
      where: { n: premium.n },
      data: {
        token: encryptToken(rawToken),
        botid: me.body.id,
        name: me.body.username,
        discriminator: parseInt(me.body.discriminator) || 0,
        avatar: me.body.avatar ? `https://cdn.discordapp.com/avatars/${me.body.id}/${me.body.avatar}.png` : null,
        enabled_intents: flags,
        serverid: nextServerId,
      },
    });

    // token_status and grace_until have no columns; both live in Redis (see _utils/premiumState).
    await clearGrace(premium.n);
    await setTokenStatus(premium.n, nextServerId ? "active" : "awaiting_guild");

    await redis.del(attemptKey);
    logger.info(`Premium #${premium.n} linked to customer bot ${me.body.id} (${me.body.username}) by user ${userIdQuery.user}`);

    // Fires on rotation too: a running process still holds the previous token in memory.
    const subscriberCount = await redis.publish("restart_premium", signPublish(JSON.stringify({ botnumber: premium.n })));
    if (subscriberCount === 0) {
      logger.error(`[CRITICAL] restart_premium published but 0 subscribers for bot #${premium.n}`);
      await sendAlert({
        title: 'CRITICAL: No Bot Restart Handler',
        description: `Premium bot #${premium.n} was linked to a customer token but no handler received the restart signal. Manual start may be needed.`,
        color: AlertColors.ERROR,
        fields: [
          { name: 'Bot Number', value: String(premium.n), inline: true },
          { name: 'Bot ID', value: String(me.body.id), inline: true },
          { name: 'User', value: String(userIdQuery.user), inline: true }
        ]
      });
    }
  }

  const restObj: { username?: string; avatar?: string, banner?: string } = {};

  if (req.body.newAvatar) {
    if (!(req.body.newAvatar.startsWith("https://cdn.probot.io/") || req.body.newAvatar.startsWith("https://probot.media/")))
      return res.json({ error: "Avatar should uploaded in badbot cdn" });

    const limit = await redis.get(`premium_ratelimit_avatar_${premium.n}`);
    if (limit) {
      return res.json({ error: limit });
    }

    try {
      const theNewAvatar = await loadImage(req.body.newAvatar);
      const canvas = createCanvas(128, 128);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(theNewAvatar, 0, 0, 128, 128);
      restObj.avatar = canvas.toDataURL("image/png");
    } catch (err: any) {
      console.error(err);
      return res.json({ error: "305" });
    }
  }

  // bots banner
  if (req.body.banner) {
    if (!(req.body.banner.startsWith("https://cdn.probot.io/") || req.body.banner.startsWith("https://probot.media/"))) {
      return res.json({ error: "Avatar should uploaded in badbot cdn" });
    }

    try {
      const newBanner = await loadImage(req.body.banner);
      const canvas = createCanvas(128, 128); // TODO: adjust this for banners
      const ctx = canvas.getContext("2d");
      ctx.drawImage(newBanner, 0, 0, 128, 128);
      restObj.banner = canvas.toDataURL("image/png");
    } catch (err: any) {
      console.error(err);
      return res.status(305).json({ error: "305" })
    }
  }

  // An empty name means the customer never touched the field — on a card that has just been linked it
  // still holds the placeholder, and PATCHing it would rename their bot to "".
  if (req.body.name && req.body.name !== premium.name) {
    const limit = await redis.get(`premium_ratelimit_user_${premium.n}`);
    if (limit) {
      return res.json({ error: limit });
    }
    restObj.username = req.body.name;
  }

  if (Object.keys(restObj).length) {
    if (!premium.token) return res.status(400).json({ error: "bot_not_linked" });

    try {
      const updateData = await nfetch("https://discord.com/api/users/@me", {
        method: "PATCH",
        headers: {
          Authorization: `Bot ${decryptToken(premium.token)}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(restObj),
        agent: new https.Agent()
      }).then((result) => result.json());
      if (updateData.username && !Array.isArray(updateData.username)) {
        // Reassigned: the response below echoes this row back to the dashboard, which now applies the
        // echo over what it optimistically rendered. Left stale, a rename answered with the old name
        // and the card reverted the moment it succeeded.
        premium = await prisma.premium.update({ where: { n: premium.n }, data: { botid: updateData.id, discriminator: parseInt(updateData.discriminator), name: updateData.username, ...(req.body.newAvatar ? { avatar: req.body.newAvatar } : {}) } })
      } else {
        throw { error: updateData };
      }
    } catch (err: any) {
      // You are changing your username or Discord Tag too fast. Try again later.
      console.error(err);
      if (err.error) {
        if (err.error.username?.[0]?.includes("too fast")) {
          await redis.set(
            `premium_ratelimit_user_${premium.n}`,
            "You are changing your username or Discord Tag too fast. Try again later.",
            "EX",
            RATELIMIT_TTL_SECONDS
          );
        }

        if (err.error.avatar?.[0]?.includes("too fast")) {
          await redis.set(
            `premium_ratelimit_avatar_${premium.n}`,
            "You are changing your avatar too fast. Try again later.",
            "EX",
            RATELIMIT_TTL_SECONDS
          );
        }

        return res.status(429).json({
          error: err.error.username ? err.error.username[0] : err.error.avatar ? err.error.avatar[0] : "503",
        });
      }

      // Anything without a Discord-shaped `.error` — a decryptToken failure on a key mismatch, or a
      // node-fetch network error — must not fall through to the success response below. Nothing was
      // applied, so saying "success" would leave the dashboard showing a change that never happened.
      logger.error(`Premium #${premium.n} customization failed: ${err?.message || err}`);
      return res.status(502).json({ error: "customization_failed" });
    }
  }

  if (req.body.status) {
    req.body.status = { ...req.body.status, type: parseInt(req.body.status.type) };

    const jsonStatus = JSON.parse(premium.status || "{}");
    if (!premium.status || Object.keys(req.body.status).some((key) => req.body.status[key] !== jsonStatus[key])) {
      // The body carries the customer's bot token on a link request — it must never reach a pub/sub
      // channel that every bot process is subscribed to.
      const vipPayload = { ...req.body };
      delete vipPayload.token;
      redis.publish("vip", signPublish(JSON.stringify(vipPayload)));
    }
  }

  // Echo the linked bot back so the dashboard card can flip out of its "connect a bot" state without
  // a round trip. The token itself is never included.
  const linked = !isPendingBotid(premium.botid);
  return res.send({
    status: "success",
    botid: linked ? premium.botid : null,
    name: premium.name,
    avatar: premium.avatar,
    discriminator: premium.discriminator,
    serverid: premium.serverid,
    token_status: await getTokenStatus(premium.n, premium),
    has_token: linked,
  });
});

// Same text the popup showed before for the conditions that already existed; the ones added here
// describe a callback that never proved an authorization. A lost confirmation reads the same to the
// customer as a refused one — "try adding the bot again" is the correct instruction for both — so it
// is deliberately not a new string. The two are separated in the logs and in the alert below, which
// is where the difference is actionable.
const PRIME_INVITE_MESSAGES: Record<PrimeInviteFailure, string> = {
  missing_guild: "404",
  invalid_request: "500 | SERVER ERROR",
  tier2_linked: "There is linked Premium with this server, You should kick it first. try inviting the public bot",
  authorization_failed: "Discord did not confirm the invite. Please try adding the bot again.",
  discord_unavailable: "Discord did not confirm the invite. Please try adding the bot again.",
  guild_mismatch: "Discord did not confirm the invite. Please try adding the bot again.",
  subscription_not_found: "This prime can not be found."
};

/** `invalid_grant` is Discord's answer to a spent code AND to a redirect_uri this application never
 *  authorized with. The first is a customer's browser replaying the callback; the second is every
 *  invite in the environment failing. They are separated by whether the subscription is already
 *  bound (see resolvePrimeInvite), and the second is alerted on below. */
function classifyExchangeFailure(error: unknown): PrimeExchangeFailure {
  if (!(error instanceof DiscordRequestError)) return "unavailable"; // socket error, abort, bad JSON
  // `invalid_request` is a grant this service built wrong, not a code the customer got wrong — a bad
  // code is answered with invalid_grant. Both it and invalid_client are ours to fix, and neither
  // clears on a retry.
  if (error.oauthError === "invalid_client" || error.oauthError === "invalid_request") return "misconfigured";
  if (error.status === 401) return "misconfigured";
  if (error.oauthError === "invalid_grant" || error.status === 400) return "invalid_grant";
  return "unavailable"; // 429 past its budget, 5xx, anything else Discord answers
}

/**
 * Redeems the bot-authorization code. Discord returns the guild it added the bot to, which is the
 * only confirmation available here that the join actually happened.
 *
 * Goes through fetchWithRateLimit for the same reason the login callback does: a 429 is refused
 * before the code is read, so it is safe to retry and fatal not to — and this one call is now the
 * sole proof of an invite the customer has already paid for and Discord has already acted on.
 */
async function exchangePrimeCode(code: string, redirectUri: string): Promise<{ guildId?: string }> {
  const params = new URLSearchParams();
  params.append("grant_type", "authorization_code");
  params.append("code", code);
  params.append("redirect_uri", redirectUri);

  // Deliberately not DISCORD_TIMEOUT_MS. That 10s is a budget for one request, and this one can
  // legitimately sleep through a rate-limit bucket first — fetchWithRateLimit's exponential terms add
  // up to 15s before the fourth attempt is even sent. Aborting at 10s would cancel the retry that was
  // added here to stop losing invites, which is the whole point, so the budget covers the retries the
  // shared client is allowed to make. It stays bounded because a browser popup is blocked on it.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PRIME_EXCHANGE_TIMEOUT_MS);
  try {
    const body = await fetchWithRateLimit("https://discord.com/api/oauth2/token", {
      method: "POST",
      body: params,
      headers: {
        Authorization: `Basic ${primeCreds}`,
        "content-type": "application/x-www-form-urlencoded"
      },
      agent: new https.Agent(),
      signal: controller.signal as any
    });

    return { guildId: typeof body?.guild?.id === "string" ? body.guild.id : undefined };
  } catch (error: any) {
    const kind = classifyExchangeFailure(error);

    if (kind === "misconfigured") {
      // Nobody downstream can act on this and no customer caused it: the credentials or the
      // registered redirect_uri are wrong, and every Prime invite in this environment is failing.
      logger.error(`Prime invite: Discord rejected this application for ${redirectUri}: ${error?.message}`);
      await sendAlert({
        title: "Prime invite: Discord rejected the application credentials",
        description: "Every Prime Tier 1 invite in this environment is failing until this is fixed.",
        color: AlertColors.ERROR,
        fields: [
          { name: "redirect_uri sent", value: redirectUri },
          { name: "Discord said", value: error?.oauthError || error?.message || "unknown" }
        ]
      });
    }

    throw new PrimeExchangeError(kind, `token exchange failed for ${redirectUri}: ${error?.message}`);
  } finally {
    clearTimeout(timer);
  }
}

Router.set("invitePrime", async function (req, res) {
  const redirectUri = PRIME_REDIRECT_URI;

  const outcome = await resolvePrimeInvite(
    {
      // findUnique, not getGuildSettings: that helper creates the row it cannot find, and this runs
      // before the code is redeemed on a route with no session — an anonymous caller could insert a
      // guild row per request. Only `botnumber` is read here.
      getGuildSettings: (guildId) => prisma.guild.findUnique({ where: { id: guildId }, select: { botnumber: true } }),
      // Same rule as subscriptionGate: a released Premium row has `serverid: null, end: null`, so
      // only a row still bound here and not yet ended counts. n <= 2 are the public and Prime bots.
      hasLiveTier2: async (guildId) => {
        const live = await prisma.premium.findFirst({
          where: { serverid: guildId, n: { gt: 2 }, end: { gt: new Date() } },
          select: { n: true }
        });
        return live !== null;
      },
      exchangeCode: (code) => exchangePrimeCode(code, redirectUri),
      // Read-only, and matched on both columns at once: it can only ever confirm a binding some
      // earlier, authorized, run already wrote. `end` is carried over from claimSubscription so a
      // lapsed subscription is not re-confirmed as live.
      isBoundTo: async (subscriptionId, guildId) => {
        const bound = await prisma.prime.findFirst({
          where: { id: subscriptionId, guild: guildId, end: { gte: new Date() } },
          select: { id: true }
        });
        return bound !== null;
      },
      claimSubscription: async (subscriptionId, guildId) => {
        const update = await prisma.prime.updateMany({
          where: { id: subscriptionId, end: { gte: new Date() } },
          data: { guild: guildId }
        });
        return update.count;
      },
      markGuildPrime: async (guildId) => {
        // upsert, not update or updateMany: nothing before this point creates the row, and an
        // updateMany that matches nothing reports the invite as completed while the guild is never
        // marked Prime — the bot then reads botnumber 1 for the 7 days the cache key lives.
        await prisma.guild.upsert({
          where: { id: guildId },
          update: { botnumber: 2 },
          create: { id: guildId, botnumber: 2, deleted: null }
        });
        await redis.unlink(`guild_${guildId}`);
      },
      logger
    },
    req.query
  );

  if (!outcome.ok) {
    // The redirect_uri belongs in this line because Discord answers `invalid_grant` both to a code
    // that was already redeemed and to a URI this application never authorized with — and only the
    // second one makes every invite in the environment fail. Naming the exact string that was sent
    // is what turns "some customers report a failure" into a value an operator can compare.
    if (outcome.reason === "authorization_failed") {
      logger.error(`Prime invite refused for guild ${req.query.guild_id} using redirect_uri ${redirectUri}`);
    }
    return res.send(PRIME_INVITE_MESSAGES[outcome.reason]);
  }

  // With no opener there is nothing listening for the message and `window.close()` cannot close a
  // window this script did not open, so posting to `window` itself just leaves the customer on a
  // blank page on the API origin. Navigate instead, the way the login callback does.
  const dashboard = configs.env === "local" ? "http://localhost:8888" : configs.client.web_url;
  return res.send(`
    <script>
      if (!window.opener && window.parent === window) {
        window.location.href = '${dashboard}/premium/manage';
      } else {
        (window.opener || window.parent).postMessage('updatepremiums1778', '*');
        window.close();
      }
    </script>
  `);
});
