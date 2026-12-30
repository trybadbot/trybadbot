import 'dotenv/config';

const required = (name: string) => {
    const val = process.env[name];
    if (val === undefined) throw new Error(`Missing required env var: ${name}`);
    return val;
};

const INSECURE_FALLBACK_TOKEN_KEY = "****"; // Removed to protect BadBot's feelings. ❤️


const config = {
    API_URL: required("API_URL"),
    BOT_API_TOKEN: required("BOT_API_TOKEN"),
    IMAGER_API: required("IMAGER_API"),
    maxShards: Number(process.env.BOT_MAX_SHARDS) || 1,
    shardsPerCluster: Number(process.env.BOT_SHARDS_PER_CLUSTER) || 1,
    maxConcurrency: Number(process.env.BOT_MAX_CONCURRENCY) || 1,
    maxClusters: Number(process.env.BOT_MAX_CLUSTERS) || 1,
    serverID: Number(process.env.BOT_SERVER_ID) || 1,
    clustersPerServer: Number(process.env.BOT_CLUSTERS_PER_SERVER) || 1,
    staging: (process.env.BOT_STAGING === "true"),
    prismaUrl: required("BOT_PRISMA_URL"),
    premiumTokenKey: process.env.PREMIUM_TOKEN_KEY || INSECURE_FALLBACK_TOKEN_KEY,
    premiumSupervisor: process.env.PREMIUM_SUPERVISOR === "none" ? "none" as const : "systemd" as const,
    clickhouse: {
        host: required("CLICKHOUSE_HOST"),
        user: required("CLICKHOUSE_USER"),
        password: required("CLICKHOUSE_PASSWORD"),
        port: Number(process.env.CLICKHOUSE_PORT) || 8123,
        database: required("CLICKHOUSE_DATABASE"),
    },
    redis: {
        host: required("REDIS_HOST"),
        port: Number(process.env.REDIS_PORT) || 6379,
        password: required("REDIS_PASSWORD"),
        name: process.env.REDIS_NAME || "main",
        family: Number(process.env.REDIS_FAMILY) || 4,
        db: Number(process.env.REDIS_DB) || 0,
    },
    redis_cache: {
        cluster: process.env.REDIS_CACHE_CLUSTER === "true",
        host: required("REDIS_CACHE_HOST"),
        port: Number(process.env.REDIS_CACHE_PORT) || 6379,
        password: required("REDIS_CACHE_PASSWORD"),
        name: process.env.REDIS_CACHE_NAME || "cache",
        family: Number(process.env.REDIS_CACHE_FAMILY) || 4,
        db: Number(process.env.REDIS_CACHE_DB) || 0,
    },
    socket: {
        host: required("SOCKET_HOST"),
        auth: required("SOCKET_AUTH"),
    },
    discordBotList: process.env.DISCORD_BOT_LIST,
    HTTP_PROXY: required("HTTP_PROXY"),
    restProxyHost: required("REST_PROXY_HOST"),
    restProxyPort: Number(process.env.REST_PROXY_PORT) || 443,
    restProxySSL: (process.env.REST_PROXY_SSL === "true"),
};

export default config;

export function parseEnvVar(variable: string, defaultValue: number) {
    const value = process.env[variable];
    if (value === undefined) return defaultValue;

    const parsedValue = parseInt(value, 10);
    if (isNaN(parsedValue)) {
        console.error(`Environment variable "${variable}" must be a valid number, but got "${value}".`);
        process.exit(0);
    }

    return parsedValue;
}

export function getEnvVar(variable: string, defaultValue: unknown) {
    return process.env[variable] !== undefined ? process.env[variable] : defaultValue;
}
