import crypto from "crypto";
import { redis } from "../base/redis";
import configs from "../configs";

export default async function botAuth(req: any, res: any, next: any) {
  const token = req.headers["x-api-token"];
  if (!token || typeof token !== "string") {
    return res.status(403).json({ error: 403, message: "This path requires login" });
  }

  // Get client IP safely (trust proxy is set in index.ts)
  const clientIP = req.ip || req.socket?.remoteAddress || req.connection?.remoteAddress || "unknown";

  const rateKey = `bot_auth_rate_${clientIP}`;
  const attempts = await redis.get(rateKey);

  if (attempts && parseInt(attempts) > 10) {
    return res.status(429).json({ error: 429, message: "Too many requests" });
  }

  await redis.incr(rateKey);
  await redis.expire(rateKey, 60);

  const tokenBuf = Buffer.from(token.trim());
  const expectedBuf = Buffer.from(configs.api_token);

  const isValid =
    tokenBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(tokenBuf, expectedBuf);

  if (isValid && ["POST", "GET", "PATCH"].includes(req.method)) {
    return next();
  }

  return res.status(401).json({ error: 401, message: "Authorization failed" });
}
