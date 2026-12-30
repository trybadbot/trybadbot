import { redis } from "../base/redis";
import { Logger } from "../base/logger";

const logger = Logger.get('GuildRateLimiter');


async function checkRateLimit(bucketId: string): Promise<void> {
    const remaining = await redis.get(`bucket_remaining_${bucketId}`);
    
    if (remaining !== null && parseInt(remaining, 10) <= 0) {
        const resetAfter = await redis.get(`bucket_reset_${bucketId}`);
        const waitTime = resetAfter ? parseFloat(resetAfter) * 1000 : 2000;
        
        logger.warn(`Bucket ${bucketId} is empty. Waiting ${waitTime}ms...`);
        await new Promise(r => setTimeout(r, waitTime));
    }
}

export async function fetchWithRetry(url: string, options: any, userId: string, retries = 3) {
    const userBucketKey = `user_to_bucket_${userId}`;
    const bucketId = await redis.get(userBucketKey);

    if (bucketId) {
        await checkRateLimit(bucketId);
    }
    
    for (let i = 0; i < retries; i++) {
        const response = await fetch(url, options);

        const newBucketId = response.headers.get("x-ratelimit-bucket");
        if (newBucketId) {
            const remaining = response.headers.get("x-ratelimit-remaining");
            const resetAfter = response.headers.get("x-ratelimit-reset-after");

            redis.set(userBucketKey, newBucketId, "EX", 86400); 

            if (remaining && resetAfter) {
                const ttl = Math.ceil(parseFloat(resetAfter));
                await redis.set(`bucket_remaining_${newBucketId}`, remaining, "EX", ttl);
                await redis.set(`bucket_reset_${newBucketId}`, resetAfter, "EX", ttl);
            }
        }

        if (response.status === 429) {
            const retryAfter = response.headers.get("Retry-After");
            const waitTime = retryAfter ? parseFloat(retryAfter) * 1000 : 2000;
            logger.warn(`429 received. Waiting ${waitTime} ms before retry...`);
            await new Promise(r => setTimeout(r, waitTime));
            continue;
        }
        
        return response;
    }

    throw new Error("Rate limit exceeded, retries exhausted.");
}