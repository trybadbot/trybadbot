/**
 * ioredis ships with no command timeout and `enableOfflineQueue: true`. Together that means a
 * command issued while the client is disconnected is pushed onto an offline queue and **never
 * settles** until a connection returns — it does not reject, it hangs. On a request path that turns
 * a degraded Redis into an infinite wait rather than a fast, catchable failure.
 *
 * `commandTimeout` is applied in `sendCommand` before the writability check, so it also covers
 * commands that land in a standalone client's offline queue. It does NOT cover Cluster's own
 * offline queue (drained only once the cluster reports ready), which is why callers on a request
 * path must still bound these calls themselves — see `withTimeout` usage in the card routes.
 */
export const REDIS_COMMAND_TIMEOUT_MS = 2000;
export const REDIS_CONNECT_TIMEOUT_MS = 5000;
