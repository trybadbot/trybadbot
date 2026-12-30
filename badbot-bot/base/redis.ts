import Redis from "ioredis";
import config from './config';
import Logger from '@ayanaware/logger';
const redisInfo = config.redis;
const redis = new Redis(redisInfo);

const pub = new Redis(redisInfo);

export { redis ,redisInfo, pub };


const logger = Logger.get();
redis.on("error", function (err: any) {
	logger.error(`Redis error: ${err}`);
});
