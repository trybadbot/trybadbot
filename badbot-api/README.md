# BadBot API

**The backend of the BadBot ecosystem: REST endpoints, live updates, billing and notifications.**

[Ecosystem overview](../README.md) · [Credits API reference](docs/credits-api.md) · [BadBot Bot](../badbot-bot/README.md) · [BadBot Web](../badbot-web/README.md)

## Overview

`badbot-api` sits between the dashboard, the bot and the outside world. The dashboard reads and saves everything
through it. The bot asks it for rendered cards and receives its events. Payment providers and streaming platforms
call its webhooks.

## Responsibilities and features

- **Accounts:** Discord login, user profile, daily credits, streaks and transactions.
- **Server settings:** commands, modules, embeds, starboard, tickets, temporary channels and statistics.
- **Billing:** Stripe and PayPal subscriptions, invoices, coupons, refunds, memberships and Prime invites.
- **Notifications:** webhooks for Twitch, YouTube and Kick, and search endpoints for several platforms.
- **Images:** rank cards, profile cards and captchas, drawn with canvas.
- **Votes:** webhooks from bot lists.
- **Credits API:** a versioned API at `/credits/v1` that lets trusted partners change credit balances. See the
  [developer reference](docs/credits-api.md).
- **Live updates:** a Socket.IO server on the path `/ws` for the dashboard and the bot.

Server pages and live updates are limited to servers with an active Prime or Premium subscription
(`_utils/subscriptionGate.ts`).

## Technology

| Area | Used |
|---|---|
| Language and runtime | TypeScript on Node.js |
| HTTP and sockets | Express 4, Socket.IO 4 |
| Data | PostgreSQL through Prisma 4, Redis through ioredis, ClickHouse |
| Payments | Stripe SDK, PayPal REST API, Baremetrics |
| Images and storage | canvas, S3-compatible storage through `aws-sdk` |
| Monitoring | Sentry, `@ayanaware/logger` |

The process runs as a Node.js cluster with one worker per CPU core.

## Project structure

```text
badbot-api/
├── index.ts          Entry point: cluster, middleware, routes, sockets
├── configs.ts        Reads and checks every environment variable
├── routes/           Request handlers, grouped by topic
├── middlewares/      Admin, bot, premium, membership and Credits API checks
├── services/         PayPal, Stripe, Baremetrics and customer tracking
├── cron/             Scheduled jobs
├── base/             Prisma, Redis, ClickHouse and logger clients
├── _utils/           Shared helpers
├── validations/      Request validation
├── prisma/           Database schema
├── assets/           Fonts and images for the cards
├── docs/             Credits API reference and Postman collection
└── tests/            Automated tests
```

`index.ts` starts five of the scheduled jobs: payment failure checks, webhook monitoring, delivery retries, YouTube
subscription renewal and the PayPal to Baremetrics sync. `cron/redditcron.ts` and `cron/tiktok.ts` exist but nothing
imports them, so they do not run.

## Getting started

You need Node.js, git, PostgreSQL, Redis and ClickHouse.

```bash
npm ci
cp .env.example .env    # then fill in your own values
npm start               # generates the Prisma client, compiles, then starts
```

The server listens on port 8080 unless `PORT` says otherwise. `GET /ping` answers `204` when it is up.

## Environment variables

[`.env.example`](.env.example) lists every variable with a safe placeholder. The API stops at startup if one from its
"Required" sections is missing. The ones that most often need attention:

| Variable | Example | Purpose |
|---|---|---|
| `ENV` | `local` | `production` for the live service. `local` sends logins back to `http://localhost:8888` |
| `PRISMA_URL` | `postgresql://user:password@localhost:5432/badbot` | PostgreSQL connection |
| `REDIS_HOST`, `REDIS_PASSWORD` | `localhost`, `change-me` | Main Redis, also used for events to the bot |
| `REDIS_CACHE_HOST`, `REDIS_CACHE_PASSWORD` | `localhost`, `change-me` | Cache Redis |
| `CLICKHOUSE_HOST`, `CLICKHOUSE_USERNAME`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE` | `localhost`, `default`, `change-me`, `default` | Statistics |
| `CLIENT_ID`, `CLIENT_SECRET` | `000000000000000000`, `change-me` | Discord application for logins |
| `API_TOKEN` | `change-me` | Must equal `BOT_API_TOKEN` on the bot |
| `SOCKET_AUTH_SECRET` | `change-me` | Must equal `SOCKET_AUTH` on the bot |
| `PREMIUM_TOKEN_KEY` | `change-me` | Encrypts Premium bot tokens. The API starts without it, but refuses to encrypt or decrypt a token |
| `INTERNAL_SIGNING_SECRET` | unset | Optional signing key for events. Set it on the bot at the same time |
| `CREDITS_API_INTEGRATIONS` | unset | Turns on the Credits API |

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Generates the Prisma client and compiles to `dist/` |
| `npm start` | Builds, then starts the server |
| `npm test` | Compiles and runs the tests |
| `npm run staging` | Compiles and starts a pm2 process named `api-staging` |
| `npm run production` | Compiles and restarts the `probot-api` systemd unit on the host |

## Integration with other services

| Service | Connection |
|---|---|
| [badbot-web](../badbot-web/README.md) | Calls the REST endpoints and joins a server's room over Socket.IO |
| [badbot-bot](../badbot-bot/README.md) | Calls the API with the `x-api-token` header, joins the `bots-shards` room, and listens on Redis pub/sub |
| [badbot-servers-viewer](../badbot-servers-viewer/README.md) | Reads the `servers_settings` table directly |

Events to and from the bot are signed (`_utils/internalSign.ts`). A message that is unsigned, altered or more than five
minutes old is rejected. The files `internalSign`, `premiumState`, `premiumLifecycle`, `releasedGuild` and `tokenCrypto`
have counterparts in `badbot-bot/base/` and must behave the same.

### Stream notifications

1. An admin adds a streamer in the dashboard. The API subscribes to that streamer's events with the platform and stores
   the subscription.
2. The platform calls the matching webhook, for example `/webhooks/twitch`. The API verifies the signature.
3. The API finds the servers that follow the streamer and sends a socket event to the bot, which posts the message.
4. When the last server removes a Twitch streamer, the API unsubscribes from Twitch.

The Twitch and Reddit callback addresses are written in the code
(`routes/guilds/notifications_twitch.ts`, `cron/redditcron.ts`) and point to the production domain.

## Testing

```bash
npm test
```

The tests run offline, but they load `configs.ts`, so every required variable must be set. Placeholder values are enough.

`tests/creditsApiConcurrency.test.ts` is not part of `npm test`. It needs a real PostgreSQL and Redis: use throwaway
instances only, and follow the [Credits API reference](docs/credits-api.md).

## Troubleshooting

| Symptom | What to check |
|---|---|
| `Missing required env var: …` | Add the variable to `.env` |
| The bot's refund calls answer `401` or `429` | `API_TOKEN` and `BOT_API_TOKEN` must be equal. `429` means too many calls from one address within a minute |
| Settings save but the bot does not react | Compare the signing secrets and the clocks of both servers |
| The browser reports a CORS error | Add the site's address to `whitelist` in `index.ts` |
| `503 credits_api_disabled` | `CREDITS_API_INTEGRATIONS` is empty or invalid. The startup log says which |

## Deployment

Nothing deploys automatically from this repository. In its original repository, a push to `master` or `staging` built the Docker image and updated the production or staging Kubernetes deployment
(`.github/workflows/docker.yaml`). The deployment is still named `probot-api`, see
[Names that have not moved](../README.md#names-that-have-not-moved).

## License

See [License and attribution](../README.md#license-and-attribution).
