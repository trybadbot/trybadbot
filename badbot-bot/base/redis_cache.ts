import { Cluster, Redis } from "ioredis";
import Logger from "@ayanaware/logger";
import config from "./config";

const logger = Logger.get();

let client: Redis | Cluster;

if (config.redis_cache.cluster === true) {
  const clusterNodes = [
    { host: config.redis_cache.host, port: 7001 },
    { host: config.redis_cache.host, port: 7002 },
    { host: config.redis_cache.host, port: 7003 },
    { host: config.redis_cache.host, port: 7004 },
  ];

  client = new Cluster(clusterNodes, {
    redisOptions: {
      password: config.redis_cache.password,
    },
  });
} else {
  client = new Redis({
    host: config.redis_cache.host,
    port: config.redis_cache.port,
    password: config.redis_cache.password,
  });
}

const redis = client;
const pub = client;

redis.on("error", (err) => {
  logger.error(`Redis error: ${err}`);
});

export { redis, pub };
