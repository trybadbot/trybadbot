import { CaptureConsole as CaptureConsoleIntegration } from "@sentry/integrations";
import { init as Sentry } from "@sentry/node";
import bodyParser from "body-parser";
import cors from "cors";
import express, { Request, Response } from "express";
//import { influxPoints } from "./_utils/influxdb";
//import { Point } from "@influxdata/influxdb-client";
import fileUpload from "express-fileupload";
import helmet from "helmet";
import { Server, Socket } from "socket.io";
import { auth, guildCheck } from "./_utils/auth";
import { hasActiveSubscription, requireActiveSubscription, SUBSCRIPTION_REQUIRED } from "./_utils/subscriptionGate";
import { errorHandler, sendSafeError } from "./_utils/httpErrors";
import { getGuilds, isBotInGuild } from "./_utils/guilds";
import { convertToBase64, loadAllRoutes } from "./_utils/utils";
import logger, { request_logger } from "./base/logger";
import { redis } from "./base/redis";
import { signEmit, verifySocket } from "./_utils/internalSign";
// import rateLimit from "express-rate-limit";
import configs from "./configs";
import { safeEqual } from "./_utils/safeEqual";
import admin from "./middlewares/admin";
import botAuth from "./middlewares/bot";
import { isMembership } from "./middlewares/memberships";
import { isPremium } from "./middlewares/premium";
import stripeCustomerAuth from "./middlewares/stripe";
import BillingCoupons from "./routes/billing/coupons";
import DiscountsHandler from "./routes/billing/discounts";
import BillingHistory from "./routes/billing/history";
import inviteSubscirption from "./routes/billing/invite";
import BillingMembership from "./routes/billing/membership";
import BillingMethods from "./routes/billing/methods";
import BillingSubscriptions from "./routes/billing/subscriptions";
import CaptchaGenerate from "./routes/captcha";
import ProtectedTracks from "./routes/customer/protected_track";
import Samples from "./routes/customer/sample";
import Tracks from "./routes/customer/track";
import Guilds from "./routes/guilds";
import GuildCommands from "./routes/guilds/commands";
import GuildData from "./routes/guilds/data";
import GuildEmbeds from "./routes/guilds/embeds";
import GuildMethod from "./routes/guilds/method";
import GuildModules from "./routes/guilds/modules";
import NotificationsTwitch from "./routes/guilds/notifications_twitch";
import { NotificationsYoutube } from "./routes/guilds/notifications_youtube";
import GuildReset from "./routes/guilds/reset";
import GuildSearchForPremium from "./routes/guilds/search_premium";
import GuildSettings from "./routes/guilds/settings";
import { createStarboard, deleteStarboard, updateStarboard } from "./routes/guilds/starboard";
import GuildStats from "./routes/guilds/stats";
import TempChannelRoutes from "./routes/guilds/temp";
import "./cron/youtubeRenewal";
import "./cron/webhookMonitoring";
import "./cron/retryFailedDeliveries";
import "./cron/checkPaymentFailures";
import "./cron/paypalBaremetricsSync";
import TicketLogsRoutes from "./routes/guilds/ticket_logs";
import TicketPanelRoutes from "./routes/guilds/ticket_panels";
import TicketStatsRoutes from "./routes/guilds/ticket_stats";
import Logout from "./routes/logout";
import {
  MembershipBackground,
  MembershipUserBackgrounds,
  UpdateMembershipBackground
} from "./routes/membership/backgroud";
import TransferAccount from "./routes/membership/transfer";
import { getMembershipByType, getMemberships } from "./routes/memberships";
import PaypalAdmin from "./routes/paypal/admin";
import PaypalInvoices from "./routes/paypal/invoice";
import PaypalSubscriptions from "./routes/paypal/subscription";
import paypalWebhook from "./routes/paypal/webhook";
import TwitchSearch from "./routes/search_twitch";
import YoutubeSearch from "./routes/search_youtube";
import CouponHandler from "./routes/stripe/coupons";
import Invoices from "./routes/stripe/invoice";
import Payments from "./routes/stripe/payments";
import Plans from "./routes/stripe/plans";
import StripeRefunds from "./routes/stripe/refunds";
import StripeSessionHandler from "./routes/stripe/session_handler";
import StripeSubscriptions from "./routes/stripe/subscription";
import stripeWebhook from "./routes/stripe/webhook";
import UserRoute from "./routes/user";
import ClaimDaily from "./routes/user/claim_daily";
import { asyncRoute } from "./_utils/asyncRoute";
import Streaks from "./routes/user/streaks";
import UserTransactions from "./routes/user/transactions";
import CreditsApi, { creditsApiErrorHandler } from "./routes/credits";
import DiscordBotListVotes from "./routes/webhooks/discordbotlist";
import TwitchWebhook from "./routes/webhooks/twitch";

import YoutubeWebhook from "./routes/webhooks/youtube";

export const app = express();

let { createServer } = require("http");

let server = createServer(app);

export const levels = [
  0, 70, 277, 625, 1111, 1736, 2500, 3402, 4444, 5625, 6944, 8402, 10000, 11756, 13631, 15625, 17777, 20069, 22500,
  25069, 27777, 30625, 33611, 36736, 40000, 42500, 46944, 50625, 54444, 58402, 62500, 66736, 71111, 75625, 80277, 85069,
  90000, 95069, 100277, 105625, 111111, 116736, 122500, 128402, 134444, 140625, 146941, 153402, 160000, 166736, 172000,
  177000, 180000, 190000, 202500, 210069, 217777, 225625, 233611, 250000, 258402, 262560, 275625, 284444, 300000,
  310069, 333300, 348265, 369999, 380060, 399999, 412345, 438723, 455889, 472651, 491050, 500500, 520784, 533483,
  554552, 578264, 589774, 610221, 629442, 640239, 678875, 691239, 711111, 728012, 742379, 759999, 770869, 794583,
  809541, 821668, 843354, 860666, 888888, 900000, 930000, 950000
];

export const Router = new Map<Routes, (request: Request, response: Response) => unknown>();
export const creds = convertToBase64(`${configs.client.id}:${configs.client.secret}`);

// Without this a stray rejection kills a cluster worker, silently dropping every in-flight request
// on it (callers just hang). Handlers get their own catch in handleRouting; this is the backstop.
process.on("unhandledRejection", (reason: any) => {
  logger.error(`unhandledRejection: ${reason?.stack || reason?.message || reason}`);
});

// io
const cluster = require("cluster");
const numCPUs = require("os").cpus().length;

const { createAdapter, setupPrimary } = require("@socket.io/cluster-adapter");

export const io = new Server(server, {
  path: "/ws",
  transports: ["websocket"],
  maxHttpBufferSize: 3e6,
  pingTimeout: 50000,
  cors: {
    origin: "*"
  },
  allowEIO3: true
});
if (cluster.isMaster) {
  logger.info(`Master ${process.pid} is running`);

  // setup connections between the workers
  setupPrimary();

  // needed for packets containing buffers (you can ignore it if you only send plaintext objects)
  // Node.js < 16.0.0
  // cluster.setupMaster({
  //   serialization: "advanced",
  // });
  // Node.js > 16.0.0
  // cluster.setupPrimary({
  //   serialization: "advanced",
  // });

  for (let i = 0; i < numCPUs; i++) {
    cluster.fork();
  }

  //  blacklistBadActors();

  cluster.on("exit", (worker: any) => {
    logger.warn(`Worker ${worker.process.pid} died`);
    cluster.fork();
  });
} else {
  logger.info(`Worker ${process.pid} started`);

  // use the cluster adapter
  io.adapter(createAdapter());

  io.on("connection", (socket: Socket) => {
    // console.log(`[${process.pid}] socket.io connection success`);
    socket.on("message", (message: any) => {
      // Unauthenticated handler: bound the key and drop the verbose log so it can't be abused as a
      // Redis-write / log-spam primitive by anonymous sockets.
      const sid = message?.sid;
      if (typeof sid === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(sid)) {
        redis.set(`track_pattern_${sid}`, 1, "EX", 10800);
      }
    });

    socket.on("join", async (msg: any) => {
      const guilds = await getGuilds(msg.authorization);
      const guildRoom = `guild_${msg.guild}`;
      const guildIsInKey = `guild_${msg.guild}_is_in`;

      if (guilds.error) {
        socket.emit(guildIsInKey, { id: msg.guild, in: false });
        return;
      }

      const guild = guilds.find((g: { id: string }) => g.id === msg.guild);
      if (!guild) {
        socket.emit(guildIsInKey, { id: msg.guild, in: false });
        return;
      }

      if ((guild.permissions & 8) !== 8) {
        socket.emit(guildIsInKey, { ...guild, in: false });
        return;
      }

      // Legacy dashboard: only guilds with an active Prime/Premium subscription get their settings.
      // Checked before joining the room, so a free guild never receives `guild_data` from the bot.
      let subscribed: boolean;
      try {
        subscribed = await hasActiveSubscription(msg.guild);
      } catch (error: any) {
        logger.error(`Socket join: subscription check failed for guild ${msg.guild}: ${error?.message}`);
        socket.emit(guildIsInKey, { ...guild, in: false, error: "Internal server error" });
        return;
      }
      if (!subscribed) {
        socket.emit(guildIsInKey, { ...guild, in: false, locked: SUBSCRIPTION_REQUIRED });
        return;
      }

      socket.join(guildRoom);

      const isBotIn = await isBotInGuild(msg.guild);

      socket.emit(guildIsInKey, { ...guild, in: isBotIn });
      io.to("bots-shards").emit("daily_stats", signEmit(msg.guild));
      io.to("bots-shards").emit("guild_data", signEmit(msg.guild));

      // console.log(socket.rooms);
    });
    socket.on("iam-a-bot", (msg: any) => {
      // console.log("bot connected", msg);
      if (safeEqual(msg, configs["socket-auth"])) {
        socket.join("bots-shards");
      }
    });

    socket.on("bot-msg", (raw: any) => {
      // Only a socket that authenticated as a bot (joined "bots-shards" via `iam-a-bot`) may relay
      // events, and it may only target guild dashboard rooms — never "bots-shards" or arbitrary rooms.
      if (!socket.rooms.has("bots-shards")) return;
      const v = verifySocket(raw);
      if (!v.accept) return;
      const msg = v.payload;
      if (!safeEqual(msg?.auth, configs["socket-auth"])) return;
      if (typeof msg.channel !== "string" || !/^guild_\d+$/.test(msg.channel)) return;
      if (typeof msg.type !== "string") return;
      //console.log("[BOT] event ", msg.type, " channel ", msg.channel, " msg ",msg.msg)
      io.to(msg.channel).emit(msg.type, { id: msg.channel.replace(/\D/g, ""), ...(msg.msg ? msg.msg : {}) });
    });
  });

  io.engine.on("connection_error", (err: any) => {
    logger.error(`WEBSOCKET CONNECTION ERROR: ${err.message} (code: ${err.code})`);
  });

  io.of("/").adapter.on("create-room", (room: any) => {
    if (room.startsWith("guild_")) io.to("bots-shards").emit("guild_listen", signEmit(room.replace("guild_", "")));
  });
  io.of("/").adapter.on("delete-room", (room: any) => {
    if (room.startsWith("guild_")) io.to("bots-shards").emit("guild_unlisten", signEmit(room.replace("guild_", "")));
  });

  server.listen(configs.port, configs.ip, () => {
    logger.info("Validating critical configurations...");
    if (!configs.discord_alert_webhook) {
      logger.error("CRITICAL: discord_alert_webhook not configured!");
    }
    logger.info("API server ready");
  });
}
// end io

loadAllRoutes().then(() => logger.info(`Route registry ready: ${Router.size} routes`));

// Creates the express app
app.set("trust proxy", 1);

// const limiter = rateLimit({
//   windowMs: 15 * 1000,
//   max: 100,
//   skip: (req: any, _res: any) =>
//     [
//       "51.255.92.83",
//       "51.210.116.2",
//       "51.210.220.53",
//       "159.203.105.187",
//       "66.29.130.185",
//       "144.172.124.162",
//       "144.172.124.163",
//       "144.172.124.164",
//       "144.172.124.165",
//       "144.172.124.166",
//       "144.172.124.167",
//       "144.172.124.168",
//       "144.172.124.169",
//       "144.172.124.170",
//       "144.172.124.171",
//       "51.222.152.35",
//       "15.235.114.98",
//     ].includes(req.headers["x-forwarded-for"] || req.connection.remoteAddress),
// });
// app.use(limiter);

// First middleware in the chain: stamps arrival so a handler can report how long it waited behind
// body parsing / a saturated worker, and carries the caller's request id so a bot-side log line and
// an API-side one describe the same request.
app.use((req: Request, _res: Response, next) => {
  (req as any).startedAt = Date.now();
  next();
});

app.use(
  helmet({
    contentSecurityPolicy: false,
    frameguard: false,
    crossOriginOpenerPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: false
  })
);
app.use(
  fileUpload({
    limits: { fileSize: 3 * 1024 * 1024 },
    debug: false
  })
);
// Turns Sentry on for wany errors
Sentry({
  dsn: "https://57b69bfa681242fe84d7b44d7986ad12@o255533.ingest.sentry.io/1446983",
  release: `api@3.2.1`,
  integrations: [
    new CaptureConsoleIntegration({
      levels: ["error"]
    })
  ]
});

// Middlewares we want express to use
app.use((req, res, next) => {
  if (req.originalUrl === "/stripe/webhook") {
    return next();
  }

  bodyParser.json({
    limit: "1mb",
    verify: (req: Request, _res, buf) => {
      req.rawBody = buf;
    }
  })(req, res, next);
}); // support json encoded bodies

app.use(bodyParser.urlencoded({ extended: true, limit: "1mb" })); // support encoded bodies

var whitelist = [
  "https://api.probot.io",
  "https://probot.io",
  "https://beta.probot.io",
  "https://staging.probot.io",
  "https://legacy.probot.io",
  "http://localhost",
  "http://localhost:8888"
];

app.use(
  cors({
    origin: function(origin, callback) {
      if (whitelist.indexOf(origin || "https://probot.io") !== -1) {
        callback(null, true);
      } else {
        logger.warn(`Not allowed by CORS: ${origin}`);
        callback(null, false);
      }
    },
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization", "baggage", "sentry-trace"]
  })
);

app.disable("x-powered-by");

// Express renders `err.stack` into the response body whenever app env is not "production", and app
// env defaults to NODE_ENV — which a container inherits as unset unless someone remembers to set it.
// Pinned here rather than left to the environment: errorHandler below is the real guard, and this
// closes the one case it cannot reach, where the response has already begun.
app.set("env", "production");

app.use((req: Request, _res: Response, next) => {
  request_logger("info", req, "request");
  next();
});

function handleRouting(route: Routes, req: Request, res: Response) {
  //influxPoints.push(new Point("api_route_used").tag("route", route));

  const handler = Router.get(route);
  // A missing entry used to be an optional-chained no-op: the request hung until the caller gave up,
  // with nothing logged. Routes register via async import(), so this also covers "not loaded yet".
  if (!handler) {
    logger.error(`Route "${route}" is not registered (module failed to import or is still loading)`);
    res.status(503).json({ error: "Route unavailable" });
    return;
  }

  // Express does not await these handlers, so an internal rejection is an unhandled rejection that
  // kills the worker mid-request instead of answering the caller.
  Promise.resolve(handler(req, res)).catch((err: any) => {
    sendSafeError(res, `route:${route}`, err, { method: req.method, path: req.path });
  });
}

// testing purpose
app.get("/dramex_test", auth, (request, response) => handleRouting("test", request, response));
app.get("/ping", (_req, res) => res.sendStatus(204));

// Guilds
app.get("/guilds", auth, Guilds);
app.get("/guilds/:guild_id", auth, guildCheck, requireActiveSubscription, GuildData);
app.get("/guild/:guild_id/data", auth, guildCheck, requireActiveSubscription, GuildData); // [deprecated] used by lyra
app.get("/guilds/:guild_id/stats", auth, guildCheck, requireActiveSubscription, GuildStats);
//app.get("/guilds/:guild_id/stats", (_req, res) => res.sendStatus(204));
app.get("/guilds/:guild_id/embeds", auth, guildCheck, requireActiveSubscription, GuildEmbeds);

app.get("/guilds/:guild_id/subscriptions", auth, guildCheck, GuildSearchForPremium);
app.put("/guilds/:guild_id/commands/:command", auth, guildCheck, requireActiveSubscription, GuildCommands);
app.put("/guilds/:guild_id/modules/:module", auth, guildCheck, requireActiveSubscription, GuildModules);
app.put("/guilds/:guild_id/settings", auth, guildCheck, requireActiveSubscription, GuildSettings);
app.put("/guilds/:guild_id/notifications_twitch", auth, guildCheck, requireActiveSubscription, NotificationsTwitch);
app.put("/guilds/:guild_id/notifications_youtube", auth, guildCheck, requireActiveSubscription, NotificationsYoutube);
app.put("/guilds/:guild_id/:method", auth, guildCheck, requireActiveSubscription, GuildMethod);
app.delete("/guilds/:guild_id", auth, guildCheck, requireActiveSubscription, GuildReset);

// user
app.get("/user", auth, UserRoute);
app.get("/user/transactions", auth, UserTransactions);
app.get("/user/streaks", auth, Streaks);
app.post("/claim_daily", auth, asyncRoute(ClaimDaily));
//app.post("/claim_daily", auth, (_req: Request, res: Response) => res.status(500).json({ error: true }));

// Credits API: authenticated by its own API key alone, never `auth`. Mounted ahead of the
// catch-all routes below, with its own error handler so every failure keeps the API's error shape.
app.use("/credits/v1", CreditsApi, creditsApiErrorHandler);
// Membership
app.post("/membership/background", auth, isMembership, async (_req, _res, next) => {
  next();
}, MembershipBackground);

app.get("/membership/background", auth, isMembership, MembershipUserBackgrounds);
app.patch("/membership/background", auth, isMembership, UpdateMembershipBackground);
app.use("/membership", auth, isMembership, TransferAccount);
app.use("/membership/subscription", auth, isMembership, BillingMembership);

// starboard
app.post("/guilds/:guild_id/starboard", auth, guildCheck, requireActiveSubscription, createStarboard);
app.put("/guilds/:guild_id/starboard/:id", auth, guildCheck, requireActiveSubscription, updateStarboard);
app.delete("/guilds/:guild_id/starboard/:id", auth, guildCheck, requireActiveSubscription, deleteStarboard);

// tickets (Premium Tier 2 only - check is done inside routes via res.locals.serverSettings.botnumber)
app.use("/guilds/:guild_id/ticket-panels", auth, guildCheck, requireActiveSubscription, isPremium(1), TicketPanelRoutes);
app.use("/guilds/:guild_id/ticket-stats", auth, guildCheck, requireActiveSubscription, isPremium(1), TicketStatsRoutes);
app.use("/guilds/:guild_id/ticket-logs", auth, guildCheck, requireActiveSubscription, isPremium(1), TicketLogsRoutes);

// TempVoice (Premium Tier 1 - Prime feature)
app.use("/guilds/:guild_id/temp", auth, guildCheck, requireActiveSubscription, isPremium(1), TempChannelRoutes);

// Checkout & Braintree Folder
app.use("/billing/methods", auth, BillingMethods);
app.get("/billing/history", auth, BillingHistory);
app.use("/billing/subscriptions", auth, BillingSubscriptions);
app.get("/billing/coupons/:id", auth, BillingCoupons);
app.use("/billing/invite", auth, inviteSubscirption);

// Discounts
app.use("/discounts", auth, DiscountsHandler);

// Stripe
app.use("/stripe/coupons", auth, stripeCustomerAuth, CouponHandler);
app.use("/stripe/plans", Plans);
app.use("/stripe/session_handler", auth, stripeCustomerAuth, StripeSessionHandler);
app.use("/stripe/payment", auth, stripeCustomerAuth, Payments);
app.post("/stripe/webhook", express.raw({ type: "application/json" }), (req, _res, next) => {
  logger.info(`/stripe/webhook hit. Body length: ${req.body?.length || 0}`);
  next();
}, stripeWebhook);
app.use("/stripe/invoice", auth, stripeCustomerAuth, Invoices);
app.use("/stripe/subscription", auth, stripeCustomerAuth, StripeSubscriptions);
app.use("/stripe/refund", botAuth, StripeRefunds);


// Paypal
app.use("/paypal/subscription", auth, PaypalSubscriptions);
app.use("/paypal/invoice", auth, PaypalInvoices);
app.post("/paypal/webhook", express.raw({ type: "application/json" }), (req, _res, next) => {
  logger.info(`/paypal/webhook hit. Body length: ${req.body?.length || 0}`);
  next();
}, paypalWebhook);
app.use("/paypal/admin", admin, PaypalAdmin);

// Customer
app.use("/customer/track", Tracks);
app.use("/customer/steps", auth, ProtectedTracks);
app.use("/customer/sample", admin, Samples);

// webhooks
app.post("/webhooks/twitch", TwitchWebhook);
app.use("/webhooks/youtube", bodyParser.raw({ type: "application/atom+xml" }));
app.get("/webhooks/youtube", YoutubeWebhook);
app.post("/webhooks/youtube", YoutubeWebhook);
// GET methods routing
app.get("/captcha", CaptchaGenerate);
app.get("/logout", auth, Logout);
app.get("/memberships", getMemberships);
app.get("/back", (request, response) => handleRouting("back", request, response));
app.get("/invite/prime", (request, response) => handleRouting("invitePrime", request, response));
app.get("/stats", (request, response) => handleRouting("getStats", request, response));
app.get("/top_credits", (request, response) => handleRouting("topCredits", request, response));
app.get("/top_xp", (request, response) => handleRouting("topXP", request, response));
app.get("/top_reputation", (request, response) => handleRouting("topReputation", request, response));
app.get("/authback", (request, response) => handleRouting("authenticate", request, response));
app.get("/auth", (request, response) => handleRouting("authenticate", request, response));
app.get("/profile/:id", (request, response) => handleRouting("profile", request, response));
app.get("/rank/:guild_id/:user_id", (request, response) => handleRouting("rank", request, response));
app.get("/actions", (request, response) => handleRouting("actions", request, response));
app.get("/search_users", (request, response) => handleRouting("searchUsers", request, response));
app.get("/alerts", (request, response) => handleRouting("alerts", request, response));
app.get("/search_twitch", auth, TwitchSearch);
app.get("/search_youtube", auth, YoutubeSearch);
app.get("/user_xp/:guild_id/:user_id", (request, response) => handleRouting("userXP", request, response));
// if no get
app.get("/:guild_id/:method", (request, response) => handleRouting("getGuildMethod", request, response));
app.get("/:method", (request, response) => handleRouting("getMethod", request, response));

// POST method routing
app.post("/rank/:guild_id/:user_id", (request, response) => handleRouting("rank", request, response));
app.post("/memberships/:type", getMembershipByType);
app.post("/edit_premium", auth, (request, response) => handleRouting("editPremium", request, response));
app.post("/votes", (request, response) => handleRouting("votes", request, response));
app.post("/webhooks/discordbotlist", DiscordBotListVotes);
app.post("/reload", (request, response) => handleRouting("reload", request, response));
app.post("/upload", (request, response) => handleRouting("upload", request, response));
app.post("/set_xp/:guild_id/:user_id", (request, response) => handleRouting("setUserXP", request, response));
app.post("/alerts", (request, response) => handleRouting("createAlert", request, response));

app.post("/:method", (request, response) => handleRouting("postMethod", request, response));

/// PUT methods routing
app.put("/actions", (request, response) => handleRouting("editAction", request, response));
app.put("/alerts", (request, response) => handleRouting("editAlert", request, response));
app.put("/", (request, response) => handleRouting("updateSettings", request, response));

// DELETE methods routing
app.delete("/reset/:guild_id", (request, response) => handleRouting("reset", request, response));
app.delete("/actions", (request, response) => handleRouting("deleteActions", request, response));
app.delete("/alerts", (request, response) => handleRouting("deleteAlert", request, response));

app.get("/ws", (_req: any, res: any) => {
  res.json({ message: "¯_( ° ͜ʖ ° )_/¯" });
});
app.all("*", (_req: Request, res: Response) => {
  res.status(404).json({ error: `The requested resource was not found on this server ${_req.path}` });
});

// Last middleware in the stack: anything that reaches Express as an error stops here rather than at
// finalhandler. Registered after every route, or it never runs.
app.use(errorHandler);
// Start the api server

type Routes =
  | "authenticate"
  | "back"
  | "getMemberships"
  | "getMembershipByType"
  | "getMethod"
  | "getGuildMethod"
  | "postMethod"
  | "editPremium"
  | "invitePrime"
  | "updateSettings"
  | "getStats"
  | "topCredits"
  | "topXP"
  | "topReputation"
  | "getUser"
  | "votes"
  | "reload"
  | "reset"
  | "profile"
  | "rank"
  | "actions"
  | "deleteActions"
  | "editAction"
  | "searchUsers"
  | "claimDaily"
  | "upload"
  | "userXP"
  | "setUserXP"
  | "guild_data"
  | "test"
  | "alerts"
  | "createAlert"
  | "deleteAlert"
  | "editAlert";