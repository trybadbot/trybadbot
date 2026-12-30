# BadBot Web

**The public website and the dashboard where server admins configure BadBot.**

[Ecosystem overview](../README.md) · [BadBot API](../badbot-api/README.md) · [BadBot Bot](../badbot-bot/README.md)

## Overview

This project serves two audiences: visitors, who see the landing page, commands, prices and legal pages, and server
admins, who log in with Discord to change settings. All data comes from the API. The website has no database of its own.

## Responsibilities and features

- **Server settings:** welcome messages, moderation, AutoMod, leveling, logs, colors, tickets, starboard, reaction roles,
  temporary channels, embeds and stream notifications.
- **Accounts:** daily credits, transactions, badges, backgrounds and profile.
- **Payments:** Premium, Prime and memberships through Stripe and PayPal.
- **Languages:** 37, including right-to-left ones.

## Technology

| Area | Used |
|---|---|
| Framework | Next.js 13 (pages directory) with React 18 |
| Server | A small Express server in `server.js` |
| Styling | Tailwind CSS with the `tw-` prefix, plus the existing style sheets |
| Live data | Socket.IO client |
| Translations | The `probot-locale` package |
| Monitoring | Sentry |

## Project structure

```text
badbot-web/
├── server.js          Express server: allowed host names and rate limit
├── next.config.js     Languages, image hosts and redirects
├── pages/             One file per page. Server settings are in pages/server/[guild_id]/
├── components/        Interface components
├── scripts/           API calls, translations and helpers
├── styles/            Style sheets
├── public/            Images, icons, manifest and robots.txt
├── types/             Shared TypeScript types
└── sitemap-maker.js   Generates the sitemap
```

## Getting started

You need Node.js, git and a running [badbot-api](../badbot-api/README.md).

```bash
npm ci
cp .env.example .env    # then fill in your own values
npm start               # development server on http://localhost:8888
```

The API accepts browser requests from `http://localhost:8888`, so keep that port in development. Installing also downloads
the latest translations from GitHub.

## Environment variables

| Variable | Example | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:8080` | Address of badbot-api, for REST and Socket.IO |
| `NEXT_PUBLIC_BOT_ID` | `000000000000000000` | Discord application id used in invite links |
| `NEXT_PUBLIC_PAYPAL_CLIENT_ID` | `your_paypal_client_id` | PayPal client id |
| `NEXT_PUBLIC_STRIPE_PUBLIC_KEY` | `pk_test_your_publishable_key` | Stripe publishable key |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | empty | Error reporting, optional |
| `SENTRY_AUTH_TOKEN` | empty | Uploads source maps during a production build. It replaces the placeholder in `sentry.properties` |
| `PORT`, `IP` | `8888`, `127.0.0.1` | Where `server.js` listens |

Next.js writes `NEXT_PUBLIC_` values into the browser code **when it builds**. Rebuild after changing one, and never put a
secret in one.

`.env.production` and `.env.staging` are committed on purpose. They hold public values, and the deployment workflow copies
one of them to `.env` before building.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Starts the development server |
| `npm run build` | Builds for production |
| `npm run build:production`, `npm run build:staging` | Builds with the values in `.env` |
| `npm run prod` | Runs the production build |

`npm run build:beta` does not work: it calls `env-env-cmd`, which does not exist.

## Integration with other services

| Service | Connection |
|---|---|
| [badbot-api](../badbot-api/README.md) | REST for every page, and Socket.IO on the path `/ws` for live server data |
| [badbot-bot](../badbot-bot/README.md) | No direct link. The API passes changes on to the bot |

### Brand name in translations

The translation package still contains the previous brand name. `scripts/brand.js` replaces it when the texts load, and
leaves web addresses and the legal documents unchanged. `badbot-bot/assets/locale_bot/brand.js` does the same for the bot,
so change both together.

## Testing

There are no automated tests. Run `npm run build` before you merge.

## Troubleshooting

| Symptom | What to check |
|---|---|
| Every page answers `{"error":404}` | The host name is not in the list in `server.js` |
| CORS errors in the browser | The site's address is not in `whitelist` in `badbot-api/index.ts` |
| `Too many requests from this IP` | In production, `server.js` allows 100 requests per address every ten minutes |
| A changed `NEXT_PUBLIC_` value has no effect | Build again |
| `env-cmd` cannot find `.env` | Create `.env` before `build:production` or `build:staging` |

## Deployment

Nothing deploys automatically from this repository. In its original repository, a push to `main` or `staging-web` built the Docker image and updated the production or staging Kubernetes deployment
(`.github/workflows/docker.yaml`). `pm2.config.js` describes the older setup on a virtual machine.

## License and attribution

- Emoji images: [OpenMoji](public/images/emoji/LICENSE.md), CC BY-SA 4.0.
- Icons: [Bootstrap Icons](public/images/icons/LICENSE.md), MIT.
- Everything else: see [License and attribution](../README.md#license-and-attribution).
