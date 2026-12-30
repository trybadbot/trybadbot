import "dotenv/config";

const required = (name: string) => {
  const val = process.env[name];
  if (!val) throw new Error(`Missing required env var: ${name}`);
  return val;
};

const optional = (name: string, defaultValue: string) => process.env[name] ?? defaultValue;
const INSECURE_FALLBACK_TOKEN_KEY = "****"; // Removed to protect BadBot's feelings. ❤️

const config = {
  api_token: required("API_TOKEN"),
  env: required("ENV"),
  ip: process.env.IP || "0.0.0.0",
  port: Number(process.env.PORT) || 8080,
  captchaSecret: required("CAPTCHA_SECRET"),
  prismaUrl: required("PRISMA_URL"),
  prisma: {
    connectionLimit: process.env.PRISMA_CONNECTION_LIMIT,
    poolTimeout: process.env.PRISMA_POOL_TIMEOUT,
  },
  baremetrics: {
    apiKey: required("BAREMETRICS_API_KEY"),
    baseUrl: process.env.BAREMETRICS_BASE_URL || "https://api.baremetrics.com/v1"
  },
  stripe: {
    secret_key: required("STRIPE_SECRET_KEY"),
    signing_secret: required("STRIPE_SIGNING_SECRET"),
    authorized_domain: required("STRIPE_AUTHORIZED_DOMAIN"),
  },
  client: {
    id: required("CLIENT_ID"),
    secret: required("CLIENT_SECRET"),
    web_url: required("CLIENT_WEB_URL"),
    redirect_uri_auth: required("CLIENT_REDIRECT_URI_AUTH"),
    redirect_uri_authBack: required("CLIENT_REDIRECT_URI_AUTHBACK"),
  },
  premium: {
    id: required("PREMIUM_ID"),
    secret: required("PREMIUM_SECRET"),
    redirect_uri_invite: process.env.PREMIUM_REDIRECT_URI_INVITE,
    tokenKey: optional("PREMIUM_TOKEN_KEY", INSECURE_FALLBACK_TOKEN_KEY),
  },
  database: {
    clickhouse: {
      host: required("CLICKHOUSE_HOST"),
      username: required("CLICKHOUSE_USERNAME"),
      password: required("CLICKHOUSE_PASSWORD"),
      port: Number(process.env.CLICKHOUSE_PORT) || 8123,
      database: required("CLICKHOUSE_DATABASE"),
    },
    redis: {
      host: required("REDIS_HOST"),
      port: Number(process.env.REDIS_PORT) || 6379,
      password: required("REDIS_PASSWORD"),
      family: Number(process.env.REDIS_FAMILY) || 4,
      db: Number(process.env.REDIS_DB) || 0,
    },
    redis_cache: {
      host: required("REDIS_CACHE_HOST"),
      port: Number(process.env.REDIS_CACHE_PORT) || 6379,
      password: required("REDIS_CACHE_PASSWORD"),
      name: process.env.REDIS_CACHE_NAME || "main",
      family: Number(process.env.REDIS_CACHE_FAMILY) || 4,
      db: Number(process.env.REDIS_CACHE_DB) || 0,
    }
  },
  telegram: required("TELEGRAM_TOKEN"),
  aws: {
    accessKeyId: required("AWS_ACCESS_KEY_ID"),
    secretAccessKey: required("AWS_SECRET_ACCESS_KEY"),
    region: required("AWS_REGION"),
    endpoint: required("AWS_ENDPOINT"),
  },
  "socket-auth": required("SOCKET_AUTH_SECRET"),
  twitch: {
    client_id: required("TWITCH_CLIENT_ID"),
    client_secret: required("TWITCH_CLIENT_SECRET"),
    webhook_secret: required("TWITCH_WEBHOOK_SECRET"),
  },
  pubsubhub: {
    apiKey: required("PUBSUBHUB_API_KEY"),
    host: required("PUBSUBHUB_HOST"),
    secret: required("PUBSUBHUB_SECRET"),
    verifyToken: required("PUBSUBHUB_VERIFY_TOKEN"),
  },
  youtube: {
    apiKey: required("YOUTUBE_API_KEY")
  },
  tiktok: {
    client_id: required("TIKTOK_CLIENT_ID"),
    client_secret: required("TIKTOK_CLIENT_SECRET"),
    api_key: required("TIKTOK_API_KEY")
  },
  reddit: {
    client_id: required("REDDIT_CLIENT_ID"),
    client_secret: required("REDDIT_CLIENT_SECRET")
  },
  kick: {
    client_id: required("KICK_CLIENT_ID"),
    client_secret: required("KICK_CLIENT_SECRET"),
    webhook_secret: required("KICK_WEBHOOK_SECRET")
  },
  sendgrid: {
    token: required("SENDGRID_TOKEN"),
    email: required("SENDGRID_EMAIL")
  },
  admin: required("ADMIN_TOKEN"),
  pixel_url: required("PIXEL_URL"),
  upgrade_bot_payment_url: required("UPGRADE_BOT_PAYMENT_URL"),
  upgrade_membership_payment_url: required("UPGRADE_MEMBERSHIP_PAYMENT_URL"),
  paypal: {
    webhook_id: required("PAYPAL_WEBHOOK_ID"),
    return_url: required("PAYPAL_RETURN_URL"),
    cancel_url: required("PAYPAL_CANCEL_URL"),
    redis_token_key: required("PAYPAL_REDIS_TOKEN_KEY"),
    redis_sync_token_key: optional("PAYPAL_REDIS_SYNC_TOKEN_KEY", "paypal:sync_token"),
    redis_paypal_products_key: required("PAYPAL_REDIS_PRODUCTS_KEY"),
    redis_paypal_plans_key: required("PAYPAL_REDIS_PLANS_KEY"),
    base: required("PAYPAL_BASE_URL"),
    client_id: required("PAYPAL_CLIENT_ID"),
    client_secret: required("PAYPAL_CLIENT_SECRET"),
    merchant_email: required("PAYPAL_MERCHANT_EMAIL"),
    invoicer_url: required("PAYPAL_INVOICER_URL"),
    invoicer_logo: required("PAYPAL_INVOICER_LOGO"),
  },
  vote_webhook_token: required("VOTE_WEBHOOK_TOKEN"),
  // Optional so the service still boots if unset; the webhook fails closed when absent.
  discordbotlist_token: process.env.DISCORDBOTLIST_TOKEN,
  discord_alert_webhook: process.env.DISCORD_ALERT_WEBHOOK,
  // Optional: the Credits API answers 503 until CREDITS_API_INTEGRATIONS holds a valid integration.
  // Parsed and validated in _utils/creditsApiConfig.ts.
  creditsApi: {
    integrations: process.env.CREDITS_API_INTEGRATIONS,
    rateLimitPerUser: process.env.CREDITS_API_RATE_LIMIT_PER_USER,
    rateLimitPerKey: process.env.CREDITS_API_RATE_LIMIT_PER_KEY,
  },
  logLevel: process.env.LOG_LEVEL || "info",
  paypal_baremetrics_sync_cron: process.env.PAYPAL_BAREMETRICS_SYNC_CRON || "0 2 * * *",
  paypal_baremetrics_sync_with_cache: JSON.parse(process.env?.PAYPAL_BAREMETRICS_SYNC_WITH_CACHE ?? "false")
};

export default config;
