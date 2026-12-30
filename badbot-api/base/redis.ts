import Redis from "ioredis";
import configs from "../configs";
import { REDIS_COMMAND_TIMEOUT_MS, REDIS_CONNECT_TIMEOUT_MS } from "./redis_timeouts";

// Without commandTimeout a disconnected client queues commands forever instead of failing —
// see base/redis_timeouts.ts.
export const redis = new Redis({
  ...configs.database.redis,
  commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
  connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
});