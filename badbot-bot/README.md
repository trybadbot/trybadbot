# BadBot Bot

**The Discord bot at the center of the ecosystem, in its public, Prime and Premium forms.**

[Ecosystem overview](../README.md) · [Deployment guide](docs/deployment.md) · [BadBot API](../badbot-api/README.md) · [BadBot Imager](../badbot-imager/README.md)

## Overview

One code base runs every BadBot bot. The `name` environment variable decides which one a process becomes, by the number
it contains:

| Number | Bot | Runs as |
|---|---|---|
| 1 | Public bot, split into many shards | pm2 on several hosts |
| 2 | Prime, one bot shared by all Prime servers | Kubernetes |
| 3 and up | Premium bots, one per subscription, each with its own Discord token | One systemd unit each |

## Responsibilities and features

- **Moderation:** ban, kick, mute, timeout, warnings, locks, slow mode and message clearing.
- **Protection:** Discord AutoMod rules, anti-raid and server protection.
- **Community:** leveling, credits, daily rewards, reputation, profiles and voting.
- **Server tools:** welcome messages, tickets, auto-responder, reaction roles, color roles, starboard, temporary channels
  and voice counters.
- **Notifications:** posts the Twitch, YouTube, TikTok and Kick notifications that the API sends.
- **Subscriptions:** starts, links and stops Premium bots, and leaves servers whose plan has ended.
- **Sharding:** a separate process decides when each shard may connect, within Discord's daily limits.

## Technology

| Area | Used |
|---|---|
| Language and runtime | TypeScript and JavaScript on Node.js |
| Discord | A fork of [Eris](https://github.com/abalabahaha/eris) (`github:dynogg/probot-eris`) |
| Data | PostgreSQL through Prisma 4, Redis through ioredis, BullMQ, ClickHouse |
| Communication | Socket.IO client, Redis pub/sub, HTTP |
| Translations | The `probot-locale` package |

## Project structure

```text
badbot-bot/
├── index.ts             Entry point of a bot process
├── startShards.js       Entry point of the sharder
├── start.ts             Starts or stops the systemd unit of a Premium bot
├── restartPremiums.ts   Restarts every active Premium bot
├── base/                Discord client, config, databases, sockets, sharding and token encryption
├── handlers/
│   ├── events/          Discord and Redis events
│   ├── mod/             Moderation commands
│   ├── modules/         Welcome, tickets, AutoMod, reaction roles and more
│   ├── utility/         General commands
│   ├── leveling/        Rank and XP commands
│   └── cron/            Scheduled jobs
├── services/            Database services
├── assets/              Shared helpers, slash command definitions, translations
├── bin/                 Start scripts used on the hosts
├── scripts/             One-off maintenance scripts
├── prisma/              Database schema
├── docs/                Deployment guide
└── tests/               Automated tests
```

## Getting started

You need Node.js, git, PostgreSQL, Redis and ClickHouse, plus a running [badbot-api](../badbot-api/README.md) and
[badbot-imager](../badbot-imager/README.md).

```bash
npm ci
cp .env.example .env    # then fill in your own values
npm start               # generates the Prisma client, compiles, then starts
```

**The bot token is not an environment variable.** The process reads it from its own row in the `premium` table: column
`n` must equal the number in `name`, and `end` must be in the future. Premium bot tokens (3 and
up) are stored encrypted with `PREMIUM_TOKEN_KEY`. The tokens of bots 1 and 2 are stored as plain text.

Installing also downloads the latest translations from GitHub, so it needs network access.

## Environment variables

[`.env.example`](.env.example) has a safe placeholder for each of these.

| Variable | Example | Purpose |
|---|---|---|
| `name` | `premium3` | Which bot to run. Only the number counts |
| `API_URL`, `SOCKET_HOST` | `http://localhost:8080` | Address of badbot-api for HTTP and for Socket.IO |
| `IMAGER_API` | `http://localhost:9988` | Address of badbot-imager |
| `BOT_API_TOKEN` | `change-me` | Must equal `API_TOKEN` on the API |
| `SOCKET_AUTH` | `change-me` | Must equal `SOCKET_AUTH_SECRET` on the API |
| `PREMIUM_TOKEN_KEY` | `change-me` | Decrypts bot tokens. Must equal the API's value. Premium bots cannot start without it |
| `INTERNAL_SIGNING_SECRET` | unset | Optional signing key for events. Set it on the API at the same time |
| `BOT_PRISMA_URL` | `postgresql://user:password@localhost:5432/badbot` | The database shared with the API |
| `REDIS_HOST`, `REDIS_PASSWORD`, `REDIS_PORT` | `localhost`, empty, `6379` | Main Redis |
| `REDIS_CACHE_HOST`, `REDIS_CACHE_PASSWORD`, `REDIS_CACHE_CLUSTER` | `localhost`, empty, `false` | Cache Redis |
| `CLICKHOUSE_HOST`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE` | `localhost`, `default`, empty, `default` | Statistics |
| `HTTP_PROXY` | `http://localhost:8081` | Service that fetches user-supplied images. It is called with `?url=`, it is not a system proxy |
| `REST_PROXY_HOST`, `REST_PROXY_PORT`, `REST_PROXY_SSL` | `localhost`, `443`, `false` | Proxy for Discord's REST API |
| `PREMIUM_SUPERVISOR` | `none` | `systemd` (the default) lets the bot create and remove systemd units. Use `none` anywhere else |
| `BOT_STAGING` | `true` | Marks a staging bot |
| `LOG_LEVEL` | `INFO` | Log detail |

### Sharding

The sharder and the public bot need these four. The first must equal the other three multiplied together.

| Variable | Example |
|---|---|
| `GATEWAY_MAX_SHARDS` | `1` |
| `GATEWAY_SERVER_COUNT` | `1` |
| `GATEWAY_CLUSTERS_PER_SERVER` | `1` |
| `GATEWAY_SHARDS_PER_CLUSTER` | `1` |

Optional tuning: `GATEWAY_MAX_CONCURRENCY`, `GATEWAY_START_WINDOW`, `GATEWAY_START_LEASE_SECONDS`,
`GATEWAY_IDENTIFY_RESERVE` and `GATEWAY_IDENTIFY_LIMIT_24H`. The comments in `startShards.js` explain each one.

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Generates the Prisma client and compiles to `dist/` |
| `npm start` | Builds, then starts the bot |
| `npm run dev` | Checks types and keeps watching for changes |
| `npm run generate` | Generates the Prisma client |
| `npm test` | Compiles and runs the tests |
| `node dist/startShards.js` | Starts the sharder, after a build |

`bin/startBadbot.sh` and `bin/pm2_pacing.sh` start the public bot in batches on its hosts. They read `BADBOT_INSTANCES`,
`BADBOT_RESTART_CONCURRENCY`, `BADBOT_START_TIMEOUT` and `BADBOT_START_SETTLE`, and still accept the older `PROBOT_`
names.

## Integration with other services

| Service | Connection |
|---|---|
| [badbot-api](../badbot-api/README.md) | HTTP for rank and profile cards, captchas and refunds. Socket.IO for dashboard requests and notifications. Redis pub/sub for setting changes |
| [badbot-imager](../badbot-imager/README.md) | `POST /welcomer` for welcome images, `POST /colors` for color lists |

The bot and the API use the same database, so `prisma/schema.prisma` has to stay compatible in both projects. Files in
`base/` such as `internalSign.ts`, `premium_state.ts` and `token_crypto.ts` mirror files in `badbot-api/_utils/`.

## Testing

```bash
npm test
```

The tests run offline. `tests/released_guild.test.ts` is not part of `npm test`. Run it on its own:

```bash
node dist/tests/released_guild.test.js
```

## Troubleshooting

| Symptom | What to check |
|---|---|
| `Invalid bot number. Exiting...` | `name` is missing or has no number in it |
| `Missing required env var: …` | Add the variable to `.env`. An empty value is accepted for passwords |
| `Not in SQL ... Running issue..` | The `premium` table has no row whose `n` matches `name` |
| `No token linked for premium#…` | The row exists but has no token. The bot waits until one is linked in the dashboard |
| `Missing gateway topology variables` or `Gateway topology mismatch` | Check the four `GATEWAY_*` values above |
| The public bot starts, but its shards never connect | The sharder is not running |
| Dashboard changes have no effect | Compare the shared secrets with the API, and the clocks of both servers |

To replace a leaked or reset bot token, follow the [deployment guide](docs/deployment.md).

## Deployment

The four kinds of bot deploy in different ways. See the [deployment guide](docs/deployment.md).

## License

See [License and attribution](../README.md#license-and-attribution).
