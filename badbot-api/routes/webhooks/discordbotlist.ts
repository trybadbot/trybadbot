import { Request, Response } from "express";
import { redis } from "../../base/redis";
import { signPublish } from "../../_utils/internalSign";
import configs from "../../configs";
import { safeEqual } from "../../_utils/safeEqual";
import { Logger } from "../../base/logger";

const logger = Logger.get("DiscordBotListVotes");

export default async function DiscordBotListVotes(req: Request, res: Response) {
  const token = configs.discordbotlist_token;

  // Fail closed if the secret isn't provisioned rather than falling back to a committed one.
  if (!token) {
    logger.error("DISCORDBOTLIST_TOKEN not configured; rejecting vote webhook");
    return res.status(503).json({ success: false, error: 503 });
  }

  if (!safeEqual(req.headers.authorization as string, token)) {
    return res.status(401).json({ success: false, error: 401 });
  }

  // DiscordBotList sends the voter's user id in `id`; the bot's handler reads `msg.id`.
  const userId = (req.body && (req.body.id ?? req.body.user)) as unknown;
  if (typeof userId !== "string" || !/^\d{5,25}$/.test(userId)) {
    return res.status(400).json({ success: false, error: "invalid user id" });
  }

  // Publish a minimal, validated payload — never forward the raw untrusted body. Awaited so a Redis
  // failure surfaces as a 5xx (DiscordBotList will retry) instead of an unhandled rejection + a
  // misleading "ok" for a vote that was never forwarded.
  try {
    await redis.publish("votes_discordbotlist", signPublish(JSON.stringify({ id: userId })));
  } catch (err) {
    logger.error(`Failed to publish DiscordBotList vote for ${userId}: ${err}`);
    return res.status(500).json({ success: false, error: 500 });
  }
  return res.send("ok");
}
