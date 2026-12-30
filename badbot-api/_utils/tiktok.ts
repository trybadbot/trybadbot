import { redis } from './../base/redis';
import fetch from 'node-fetch';
import configs from '../configs';
import { Logger } from '../base/logger';

const logger = Logger.get('Tiktok');

export async function getTikTokToken(): Promise<string> {
  const client_id = configs.tiktok.client_id;
  const client_secret = configs.tiktok.client_secret;
  const cacheKey = "token_tiktok_" + client_id;

  let token = await redis.get(cacheKey);
  if (token) return token;

  const response = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      client_id,
      client_secret,
      grant_type: "client_credentials"
    })
  });

  const data = await response.json();

  if (!data.access_token) {
    logger.error(`TikTok getToken error: ${JSON.stringify(data)}`);
    throw new Error("Failed to get TikTok token");
  }

  // Cache the token
  await redis.set(cacheKey, data.access_token, "EX", data.expires_in || 3600);
  return data.access_token;
}