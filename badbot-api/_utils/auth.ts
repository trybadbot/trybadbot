import { redis } from "../base/redis";
import { getGuilds, getGuildSettings } from "./guilds";
import { prisma } from "../base/prisma";
import { Logger } from "../base/logger";

const logger = Logger.get('Auth');

export async function auth(req: any, res: any, next: any) {
  if (!req.headers.authorization || typeof req.headers.authorization !== 'string') {
    return res.status(403).json({ 
      error: 403, 
      message: "This path requires login",
      success: false
    });
  }

  const authToken = req.headers.authorization.trim();
  
  // Strong token validation with regex pattern
  // Discord tokens: standard (3 segments) or MFA (mfa. prefix)
  const tokenPattern = /^[a-zA-Z0-9_\-\.]{20,512}$/;
  if (!tokenPattern.test(authToken)) {
    return res.status(403).json({ 
      error: 403, 
      message: "Invalid authorization token",
      success: false
    });
  }

  // Get client IP safely (trust proxy is set in index.ts)
  const clientIP = req.ip || req.connection?.remoteAddress || "unknown";
  
  // Rate limiting for failed auth attempts
  const rateKey = `auth_failed_${clientIP}`;
  const failedAttempts = await redis.get(rateKey);
  
  if (failedAttempts && parseInt(failedAttempts) > 5) {
    return res.status(429).json({
      error: 429,
      message: "Too many failed authentication attempts. Please try again later.",
      success: false
    });
  }

  try {
    res.locals.user_id = await redis.get(`token_${authToken}`);
    
    if (!res.locals.user_id) {
      const userIdQuery = await prisma.users_Tokens.findUnique({
        where: {
          id: authToken,
        },
      });
      
      if (userIdQuery && userIdQuery.user) {
        res.locals.user_id = userIdQuery.user;
        await redis.set(`token_${authToken}`, userIdQuery.user, "EX", 3600);
      }
    }

    if (!res.locals.user_id) {
      // Increment failed attempts counter
      await redis.incr(rateKey);
      await redis.expire(rateKey, 300); // 5 minutes window
      
      return res.status(401).json({
        error: 401, 
        message: "Authorization failed",
        success: false
      });
    }

    // Reset failed attempts on successful auth
    if (failedAttempts) {
      await redis.del(rateKey);
    }

    next();
  } catch (error: any) {	
    logger.warn(`Auth error: ${error.message || 'Unknown error'}`);
    return res.status(500).json({
      error: 500,
      message: "Internal server error",
      success: false
    });
  }
}

export async function guildCheck(req: any, res: any, next: any) {
  try {
    if (!req.params.guild_id || typeof req.params.guild_id !== 'string') {
      return res.status(400).json({
        error: 400,
        message: "Guild ID is required",
        success: false
      });
    }

    const guildId = req.params.guild_id.trim();
    if (guildId.length === 0 || guildId.length > 100) {
      return res.status(400).json({
        error: 400,
        message: "Invalid guild ID format",
        success: false
      });
    }

    if (!res.locals.user_id) {
      return res.status(401).json({
        error: 401,
        message: "Authentication required",
        success: false
      });
    }

    const guilds = await getGuilds(req.headers.authorization, false, { user: res.locals.user_id });
    
    if (guilds.error) {
      const statusCode = guilds.status || 403;
      return res.status(statusCode).json({
        error: statusCode,
        message: "Access denied",
        success: false
      });
    }

    if (!Array.isArray(guilds)) {
      return res.status(500).json({
        error: 500,
        message: "Internal server error",
        success: false
      });
    }

    const guild = guilds.find((g: any) => g.id === guildId);
    
    if (!guild) {
      return res.status(403).json({
        error: 403,
        message: "You are not in this guild",
        success: false
      });
    }

    if ((guild.permissions & 8) !== 8) {
      // Audit log: Permission denied
      logger.warn(`Permission denied - User ${res.locals.user_id} attempted to access guild ${guildId} without administrator permission`);
      return res.status(403).json({
        error: 403,
        message: "Administrator permission required",
        success: false
      });
    }

    res.locals.serverSettings = await getGuildSettings(guildId);
    res.locals.guild = guild;

    if (res.locals.serverSettings.botnumber > 1 && typeof res.locals.serverSettings.modules.anti_raid === "undefined") {
      res.locals.serverSettings.modules.anti_raid = false;
    }

    if (
      res.locals.serverSettings.botnumber > 1 &&
      res.locals.serverSettings.protection &&
      res.locals.serverSettings.protection.probot_access === "members" &&
      !(
        guild.owner ||
        (res.locals.serverSettings.protection.probot_members && 
         res.locals.serverSettings.protection.probot_members.includes(res.locals.user_id))
      )
    ) {
      return res.status(403).json({
        error: 403,
        message: "Access restricted. Contact the owner to allow you",
        strings: ["contact_owner_allow"],
        success: false
      });
    }

    next();
  } catch (error: any) {
    logger.warn(`GuildCheck error: ${error.message || 'Unknown error'}`);
    return res.status(500).json({
      error: 500,
      message: "Internal server error",
      success: false
    });
  }
}
