import { redis } from './../base/redis';
import fetch from 'node-fetch';
import configs from '../configs';
import { Logger } from '../base/logger';

const logger = Logger.get('Reddit');

export async function getRedditToken(): Promise<string> {
  const client_id = configs.reddit.client_id;
  const client_secret = configs.reddit.client_secret;
  const cacheKey = "token_reddit_" + client_id;

  let token = await redis.get(cacheKey);
  if (token) return token;

  const credentials = Buffer.from(`${client_id}:${client_secret}`).toString('base64');

  const response = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      grant_type: 'client_credentials'
    })
  });

  const data = await response.json();

  if (!data.access_token) {
    logger.error(`Reddit getToken error: ${JSON.stringify(data)}`);
    throw new Error("Failed to get Reddit token");
  }

  await redis.set(cacheKey, data.access_token, 'EX', data.expires_in || 3600);
  return data.access_token;
}

