import { Router } from "..";
import { redis } from "../base/redis";
import { signPublish } from "../_utils/internalSign";
import IPCIDR from "ip-cidr";
import configs from "../configs";
import { Logger } from "../base/logger";

const logger = Logger.get('Votes');

Router.set("votes", async function (req, res) {
  const clientIp = req.socket?.remoteAddress || "";

  const allowedCidrs = [
    "159.203.105.187", 
    "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
    "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
    "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
    "104.24.0.0/14", "172.64.0.0/13"
  ];

  const cidrRanges = allowedCidrs.map(cidr => cidr.includes("/") ? new IPCIDR(cidr) : cidr);
  const isAllowedIp = cidrRanges.some(range =>
    typeof range === "string" ? clientIp === range : range.contains(clientIp)
  );

  if (!isAllowedIp) {
    logger.warn(`🚫 Blocked vote webhook from unknown IP: ${clientIp}`);
    return res.status(403).json({ success: false, error: 403, msg: "Access denied – Invalid source IP." });
  }

  const token = req.headers.authorization;
  const expectedToken = configs.vote_webhook_token;
  if (!token || token !== expectedToken) {
    logger.info(`🚫 Blocked vote webhook with invalid token from IP: ${clientIp}`);
    return res.status(401).json({ success: false, error: 401, msg: "Barline says hi – Invalid or missing token." });
  }

  if (!req.body || typeof req.body.user !== "string") {
    return res.status(400).json({ success: false, error: 400, msg: "Invalid vote payload – Missing or malformed user ID." });
  }

  const userId = req.body.user;
  if (!/^\d{17,20}$/.test(userId)) {
    return res.status(400).json({ success: false, error: 400, msg: "Invalid vote payload – User ID format incorrect." });
  }

  const prefix4 = userId.slice(0, 4);
  const prefix3 = userId.slice(0, 3);
  const prefix2 = userId.slice(0, 2);

  const blockedPrefixes = ["9911", "1118", "1004", "1005", "9913"];
  if (blockedPrefixes.includes(prefix4)) {
    return res.status(429).json({
      success: false,
      error: 429,
      msg: "Please try again later."
    });
  }

  // --- Dynamic Redis-based blocking ---
  const keys = [
    { key: `blocked:prefix4:${prefix4}`, ttl: 60 * 60, label: prefix4 },
    { key: `blocked:prefix3:${prefix3}`, ttl: 60 * 60, label: prefix3 },
    { key: `blocked:prefix2:${prefix2}`, ttl: 60 * 60, label: prefix2 }
  ];

  for (const { key } of keys) {
    if (await redis.get(key)) {
      return res.status(429).json({
        success: false,
        error: 429,
        msg: "Please try again later."
      });
    }
  }

  const prefix4CountKey = `count:prefix4:${prefix4}`;
  const prefix4Count = await redis.incr(prefix4CountKey);
  if (prefix4Count === 1) await redis.expire(prefix4CountKey, 20 * 60);
  if (prefix4Count >= 3) {
    await redis.set(`blocked:prefix4:${prefix4}`, "1", "EX", 60 * 60);
    await redis.del(prefix4CountKey);
    logger.info(`Prefix4 ${prefix4} blocked for 1 hour.`);
    return res.status(429).json({ success: false, error: 429, msg: "Please try again later." });
  }

  const prefix3CountKey = `count:prefix3:${prefix3}`;
  const prefix3Count = await redis.incr(prefix3CountKey);
  if (prefix3Count === 1) await redis.expire(prefix3CountKey, 60 * 20);
  if (prefix3Count >= 5) {
    await redis.set(`blocked:prefix3:${prefix3}`, "1", "EX", 60 * 30);
    await redis.del(prefix3CountKey);
    logger.info(`Prefix3 ${prefix3} blocked for 30 minutes.`);
    return res.status(429).json({ success: false, error: 429, msg: "Please try again later." });
  }

  const prefix2CountKey = `count:prefix2:${prefix2}`;
  const prefix2Count = await redis.incr(prefix2CountKey);
  if (prefix2Count === 1) await redis.expire(prefix2CountKey, 60 * 5);
  if (prefix2Count >= 3) {
    await redis.set(`blocked:prefix2:${prefix2}`, "1", "EX", 60 * 20);
    await redis.del(prefix2CountKey);
    logger.info(`Prefix2 ${prefix2} blocked for 20 minutes.`);
    return res.status(429).json({ success: false, error: 429, msg: "Please try again later." });
  }

  const voteKey = `vote:user:${userId}`;
  const voteTTL = 60 * 60;
  const wasSet = await redis.set(voteKey, "1", "EX", voteTTL, "NX");
  if (!wasSet) {
    return res.status(429).json({ success: false, error: 429, msg: "Please try again later." });
  }

  logger.info(`Accepted vote from ${userId} at ${new Date().toISOString()}`);
  logger.info(`🧠 User-Agent: ${req.headers["user-agent"]}`);
  logger.info(`🔔 Webhook IP: ${clientIp}`);

  redis.publish("votes", signPublish(JSON.stringify(req.body)));
  return res.send("hello top.gg");
});