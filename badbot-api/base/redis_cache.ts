import { Cluster, Redis } from "ioredis";
import configs from "../configs";
import { REDIS_COMMAND_TIMEOUT_MS, REDIS_CONNECT_TIMEOUT_MS } from "./redis_timeouts";

let client: Cluster | Redis;

if (configs.env === 'production') {
  const clusterNodes = [
    { host: configs.database.redis_cache.host, port: 7001 },
    { host: configs.database.redis_cache.host, port: 7002 },
    { host: configs.database.redis_cache.host, port: 7003 },
  ];

  client = new Cluster(clusterNodes, {
    // This is a cache, not a source of truth: when the cluster is not ready, callers must get an
    // immediate error so they can fall through to Postgres. The default (true) parks commands on
    // Cluster's own offline queue, which commandTimeout does not cover and which only drains once
    // the cluster reports ready — i.e. it hangs the caller indefinitely.
    enableOfflineQueue: false,
    redisOptions: {
      password: configs.database.redis_cache.password,
      commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
      connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
    },
  });
} else {
  client = new Redis({ ...configs.database.redis, commandTimeout: REDIS_COMMAND_TIMEOUT_MS, connectTimeout: REDIS_CONNECT_TIMEOUT_MS });
}

export const redis_cache = client;
