<div align="center">

# BadBot

**A multipurpose Discord bot, its web dashboard, and the support tools around it.**

[Projects](#projects) · [Architecture](#architecture) · [Getting started](#getting-started) · [Configuration](#configuration) · [Deployment](#deployment) · [Security](#security) · [Troubleshooting](#troubleshooting)

</div>

---

## Overview

BadBot adds moderation, protection, leveling, credits, tickets, welcome images, role menus, temporary
channels and stream notifications to Discord servers. Server admins configure it from a web dashboard.
Paid plans add a second bot (Prime), dedicated bots with their own name and avatar (Premium), and personal
memberships.

This folder holds the eight projects that make up the ecosystem. Each one is its own git repository, with
its own dependencies and its own README. They are expected to sit side by side, as they do here, so that the
links between the documents work.

## Projects

| Project | Responsibility | Main technologies |
|---|---|---|
| [**badbot-api**](badbot-api/README.md) | REST and Socket.IO backend: accounts, server settings, billing, notifications, profile and rank cards, Credits API | TypeScript, Express, Socket.IO, Prisma, Redis, ClickHouse |
| [**badbot-bot**](badbot-bot/README.md) | The Discord bot itself in its public, Prime and Premium forms, plus the sharder | TypeScript, JavaScript, Eris, Prisma, Redis, ClickHouse |
| [**badbot-imager**](badbot-imager/README.md) | Renders welcome images and color lists for the bot | Node.js, Express, canvas, Konva, sharp |
| [**badbot-web**](badbot-web/README.md) | Public website and admin dashboard in 37 languages | Next.js 13, React 18, Tailwind CSS, Socket.IO client |
| [**badbot-modmail**](badbot-modmail/README.md) | Relays direct messages between users and the support team | Node.js, Eris, Knex, SQLite, Express |
| [**badbot-support-ar**](badbot-support-ar/README.md) | Tracks Arabic support staff activity and sends reports | Node.js, discord.js, Knex, CockroachDB |
| [**badbot-support-faq**](badbot-support-faq/README.md) | Q&A menus, status updates and staff roles for the support server | Node.js, discord.js, MongoDB |
| [**badbot-servers-viewer**](badbot-servers-viewer/README.md) | Password-protected list of the servers that use the bot | SvelteKit, Drizzle ORM, PostgreSQL, Redis |

## Architecture

```mermaid
flowchart LR
    admins(["Server admins"])
    users(["Discord users"])
    discord{{"Discord"}}

    subgraph core["Core platform"]
        web["badbot-web"]
        api["badbot-api"]
        bot["badbot-bot"]
        imager["badbot-imager"]
    end

    subgraph support["Support tools"]
        modmail["badbot-modmail"]
        ar["badbot-support-ar"]
        faq["badbot-support-faq"]
    end

    viewer["badbot-servers-viewer"]

    pg[("PostgreSQL")]
    redis[("Redis")]
    ch[("ClickHouse")]
    sqlite[("SQLite")]
    crdb[("CockroachDB")]
    mongo[("MongoDB")]

    admins --> web
    users --> discord
    web -->|"REST and Socket.IO"| api
    bot -->|"REST and Socket.IO"| api
    api -->|"signed events"| redis
    redis -->|"signed events"| bot
    bot -->|"POST /welcomer, /colors"| imager

    api --> pg
    bot --> pg
    api --> ch
    bot --> ch
    viewer --> pg
    viewer --> redis

    bot <--> discord
    modmail <--> discord
    ar <--> discord
    faq <--> discord

    modmail --> sqlite
    ar --> crdb
    faq --> mongo
```

### How the services communicate

| From | To | How | What for |
|---|---|---|---|
| badbot-web | badbot-api | HTTPS, address in `NEXT_PUBLIC_API_URL` | Everything the dashboard reads and saves |
| badbot-web | badbot-api | Socket.IO, path `/ws` | Live server data while a dashboard page is open |
| badbot-bot | badbot-api | HTTP, address in `API_URL` | Rank and profile cards, captcha images, refunds. Cards and refunds send the `x-api-token` header |
| badbot-bot | badbot-api | Socket.IO, address in `SOCKET_HOST` | Joins the `bots-shards` room with `iam-a-bot`, then answers dashboard requests and receives stream notifications |
| badbot-api | badbot-bot | Redis pub/sub | Setting changes and actions such as `restart_premium`, `embed`, `reaction_roles`, `mod_actions` and `votes` |
| badbot-bot | badbot-imager | HTTP, address in `IMAGER_API` | Welcome images and color lists |
| badbot-servers-viewer | PostgreSQL | SQL, read only | Reads `servers_settings`, a table the API and the bot also use |

The API and the bot share the same PostgreSQL database and Redis. They share **no code**: a few files, such as
`internalSign.ts`, `premiumState.ts` and `tokenCrypto.ts` and their counterparts in `badbot-bot/base/`, are
kept identical in behaviour by hand. Change both sides together.

`badbot-modmail`, `badbot-support-ar` and `badbot-support-faq` do not call the other services. Each needs only
Discord and its own database.

## Getting started

### Prerequisites

| Requirement | Needed by |
|---|---|
| Node.js, a current LTS release | All projects. The viewer's Docker image uses Node 18, the web image Node 24 |
| npm, and Yarn 1 for `badbot-support-ar` | Installing dependencies |
| git | `badbot-api`, `badbot-bot` and `badbot-web` install packages from GitHub |
| PostgreSQL and Redis | `badbot-api`, `badbot-bot`, `badbot-servers-viewer` |
| ClickHouse | `badbot-api`, `badbot-bot` |
| CockroachDB, or PostgreSQL | `badbot-support-ar` |
| MongoDB | `badbot-support-faq` |
| A Discord application with a bot token | Each bot |

### Install a project

Every project installs on its own:

```bash
cd badbot-api
npm ci
cp .env.example .env    # then fill in your own values
```

Use `yarn install --frozen-lockfile` in `badbot-support-ar`. `badbot-imager` needs no environment file.
The project README lists the exact steps.

### Startup order

Start each layer once the one before it is up.

| Step | Start | Why |
|---|---|---|
| 1 | PostgreSQL, Redis, ClickHouse | The API and the bot connect to them at startup |
| 2 | `badbot-imager` | Depends on nothing, and the bot calls it |
| 3 | `badbot-api` | The bot opens a socket to it, and the dashboard needs it for every page |
| 4 | The sharder in `badbot-bot` | Decides when each shard of the public bot may connect. Not needed for Prime or Premium bots |
| 5 | `badbot-bot` | Needs steps 1 to 4 |
| 6 | `badbot-web` | Needs the API |
| Any time | `badbot-modmail`, `badbot-support-ar`, `badbot-support-faq`, `badbot-servers-viewer` | Independent. Start their databases first |

Default ports:

| Service | Port | Changed with |
|---|---|---|
| badbot-api | 8080 | `PORT` |
| badbot-web | 8888 | `PORT` |
| badbot-imager | 9988 | Fixed in `index.js` |
| badbot-modmail (logs and attachments) | 8890 | `port` in `config.json` |
| badbot-servers-viewer | 3000 | `PORT` |

## Configuration

Each project that reads environment variables has a sanitized `.env.example` with safe placeholder values, and
documents every variable in its README. Copy it to `.env`, which git ignores.

### Shared secrets

These values must match between the two services, or the connection fails without a clear error.

| badbot-api | badbot-bot | Purpose |
|---|---|---|
| `API_TOKEN` | `BOT_API_TOKEN` | Authenticates the bot's refund calls |
| `SOCKET_AUTH_SECRET` | `SOCKET_AUTH` | Authenticates the bot's socket, and signs events by default |
| `INTERNAL_SIGNING_SECRET` | `INTERNAL_SIGNING_SECRET` | Optional separate key for signing events. Set it on both sides at the same time |
| `PREMIUM_TOKEN_KEY` | `PREMIUM_TOKEN_KEY` | Encrypts the Premium bot tokens in PostgreSQL |
| `PRISMA_URL` | `BOT_PRISMA_URL` | The shared PostgreSQL database |

## Development

| Project | Run locally | Checks |
|---|---|---|
| badbot-api | `npm start` | `npm test` |
| badbot-bot | `npm start` | `npm test` |
| badbot-imager | `node index.js` | None |
| badbot-web | `npm start` | `npx next build` |
| badbot-modmail | `npm start` | `npm run lint` |
| badbot-support-ar | `yarn start` | `yarn format:check` |
| badbot-support-faq | `npm run start:dev` | None |
| badbot-servers-viewer | `npm run dev` | `npm run check` |

`npm start` in `badbot-web` runs the development server, not the production one.

## Deployment

Pushing to a deployment branch starts a GitHub Actions workflow. For most services it builds a Docker image,
pushes it to the GitHub Container Registry and updates the matching Kubernetes deployment.

| Project | Branch | Result |
|---|---|---|
| badbot-api | `master`, `staging` | Production and staging deployments |
| badbot-web | `main`, `staging-web` | Production and staging deployments |
| badbot-imager | `master` | Production and staging deployments |
| badbot-modmail, badbot-support-faq | `main` | One deployment each |
| badbot-bot | `public`, `premiums` | Rolling restart of the bot hosts over SSH |
| badbot-bot | `main`, started by hand | Prime and the public sharder, in Kubernetes |
| badbot-bot | `staging` | Staging deployment |
| badbot-support-ar, badbot-servers-viewer | None | No workflow in the repository |

The bot has the most involved rollout. Read its [deployment guide](badbot-bot/docs/deployment.md) first.

When a change touches both sides of the API and bot connection, deploy the two together.

### Names that have not moved

The code and the product text say BadBot. The names below belong to live services or stored data, so they still
say ProBot on purpose. Changing one of them in code alone would break something that works today.

| Still in use | Where it lives | What has to happen before it can change |
|---|---|---|
| `probot.io`, `probot.media` and their subdomains, the `hi@probot.io` address | DNS, CDN, storage bucket, mail | Register and serve the new domain, then update the code |
| Discord, X, Reddit, Top.gg and Crowdin links | Third-party accounts | Rename or recreate the accounts |
| `probot-membership-*`, `probot-bot-*` | Stripe and PayPal product identifiers, existing subscriptions | Migrate the products and every active subscription |
| `probot_access`, `probot_members`, `probot_mods`, `probot.stats` | Saved server settings, ClickHouse | Migrate the stored data |
| `probot-internal-bus/v1` | Signing context shared by the API and the bot | Deploy both services at the same moment |
| `probot-*` deployments, hosts and paths, `PROBOT_*` GitHub secrets | Kubernetes, servers, GitHub | Rename them in the infrastructure first |
| `probot-locale`, `probot-eris` | Packages on GitHub | Rename the repositories |

The translations come from `probot-locale`. The bot and the dashboard replace the brand name when they load
them, in `badbot-bot/assets/locale_bot/brand.js` and `badbot-web/scripts/brand.js`.

## Security

- **Never commit real credentials.** Keep them in `.env` or a secret manager. Only `.env.example` belongs in git.
- **Rotate anything that was ever committed.** Deleting a secret from the code leaves it in the git history.
- **Set `PREMIUM_TOKEN_KEY` everywhere.** There is no fallback key. Without it, the API and the bot refuse to encrypt or
  decrypt Premium bot tokens.
- **Set `INTERNAL_SIGNING_SECRET` on both services** so that someone who can watch the socket handshake cannot
  sign events.
- **Keep the internal services private.** `badbot-imager` has no authentication, and `badbot-servers-viewer` has a
  single shared password. Neither should be reachable from the internet.
- **Protect the modmail logs.** Without the login options, its web server shows support conversations to anyone who can
  reach it. See [badbot-modmail](badbot-modmail/README.md#security).
- **Use separate credentials for development.** Do not point a local copy at production databases.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `Missing required env var: …` at startup | The API or the bot is missing a value from `.env.example` |
| Dashboard changes save, but the bot does not react | `SOCKET_AUTH` and `SOCKET_AUTH_SECRET` differ, `INTERNAL_SIGNING_SECRET` is set on one side only, or the two servers' clocks are more than five minutes apart |
| The bot runs but stays offline | Its row in the `premium` table has no token or has expired. The public bot also waits for the sharder |
| `Missing gateway topology variables` | The sharder was started without the `GATEWAY_*` variables |
| The website answers `{"error":404}` on every page | The host name is not in the allow list in `badbot-web/server.js` |
| The browser reports a CORS error | The site's address is not in the `whitelist` in `badbot-api/index.ts` |
| The Credits API answers `503 credits_api_disabled` | `CREDITS_API_INTEGRATIONS` holds no valid integration |
| Welcome images are missing | `badbot-imager` is down, or `IMAGER_API` points to the wrong address |

Each project README has a troubleshooting section of its own.

## License and attribution

There is no license file for the ecosystem as a whole. The `license` field in a project's `package.json` does not
by itself settle ownership, so confirm the terms with the copyright holder before you distribute any of this code.

Third-party work that must keep its notices:

| Work | Used in | License |
|---|---|---|
| [Modmail for Discord](badbot-modmail/LICENSE.md), © 2017 Miikka Virtanen | `badbot-modmail` | MIT |
| [OpenMoji](badbot-web/public/images/emoji/LICENSE.md) | `badbot-web/public/images/emoji` | CC BY-SA 4.0 |
| [Bootstrap Icons](badbot-web/public/images/icons/LICENSE.md) | `badbot-web/public/images/icons` | MIT |
