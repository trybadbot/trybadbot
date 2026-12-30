# BadBot Support AR

**Tracks the activity of the Arabic support team and sends regular reports.**

[Ecosystem overview](../README.md) · [Testing guide](TESTING.md) · [Troubleshooting guide](TROUBLESHOOTING.md)

## Overview

The bot watches the support channels listed in `config.json`. It records how many messages each supporter sends and how
long they are active, then turns that into weekly and monthly reports.

## Responsibilities and features

- **Activity tracking:** stores support messages and active periods. After ten minutes without a message, it asks the
  supporter whether they are still there.
- **Reports:** a report for each supporter and a list of the most active ones. They are sent at 23:50 on the 7th, 14th,
  21st and 28th, and on the last day of the month.
- **Support panel:** buttons and forms that check a user's transfer time, a level's XP, or whether a bot is Premium.
- **Channel tools:** lock and unlock a channel, and automatic reactions in chosen channels.
- **Access control:** leaves any server that is not listed in `config.json`.

### Discord commands

Commands have **no prefix**: the first word of the message is the command.

| Command | Who | What it does |
|---|---|---|
| `setup` | Administrators | Posts the support panel |
| `staff` | Administrators | Lists the support staff |
| `active` | Administrators | Lists the supporters who are active now |
| `report @user [days]` | Administrators | Shows one supporter's report. Also answers to `تقرير` |
| `top [day, week or month]` | Administrators | Shows the most active supporters |
| `ping` | Administrators | Shows the bot's latency |
| `restart` | Administrators | Reconnects the bot to Discord |
| `lock`, `unlock` | Support staff | Locks or unlocks a channel |

## Technology

Node.js, discord.js 14, Knex with the PostgreSQL driver on CockroachDB, and node-cron.

## Project structure

```text
badbot-support-ar/
├── index.js       Entry point
├── config.json    Servers, channels, roles and panel texts
├── commands/      Commands for administrators and staff
├── components/    Buttons and forms
├── events/        Discord events
├── functions/     Panel checks and automatic reactions
├── schedulers/    Weekly and monthly reports
├── utils/         Activity tracking and report building
├── database/      Connection, models and migrations
└── scripts/       Setup script
```

## Getting started

You need Node.js, Yarn 1, a CockroachDB or PostgreSQL database, and a bot token.

```bash
yarn install --frozen-lockfile
cp .env.example .env    # then fill in your own values
yarn setup              # checks the settings and creates the tables
yarn start
```

Then put your own server, channel and role ids in `config.json`.

## Environment variables

| Variable | Example | Purpose |
|---|---|---|
| `TOKEN` | `your_discord_bot_token` | Bot token |
| `DATABASE_URL` | `postgresql://user:password@host:26257/database?sslmode=require` | Database connection. Required when `NODE_ENV` is `production` |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL` | `localhost`, `26257`, `root`, empty, `badbot_supports`, `false` | Used in development when `DATABASE_URL` is not set |
| `NODE_ENV` | `development` | `development` or `production` |
| `TOKEN_CLIENT` | empty | Authorization header for the panel's bot check. See [Security](#security) |

The default database name used to be `probot_supports`. If your database still has that name and you do not set
`DATABASE_URL`, set `DB_NAME=probot_supports`.

## Commands

| Command | What it does |
|---|---|
| `yarn start` | Starts the bot |
| `yarn setup` | Creates `.env` if it is missing, checks it, and runs the migrations |
| `yarn db:migrate` | Runs the migrations |
| `yarn db:rollback` | Undoes the last migration |
| `yarn knex migrate:status` | Shows which migrations have run, and proves the database is reachable |
| `yarn format` | Formats the code with Prettier |
| `yarn format:check` | Checks the formatting. The existing code does not pass yet |

## Integration with other services

None. This bot needs only Discord and its own database.

## Security

`functions/checkBot.js` sends `TOKEN_CLIENT` to Discord with headers that imitate a browser. If that value is the token of
a personal account, it breaks Discord's terms and puts the account at risk. Leave it empty unless you have reviewed this;
only the panel's bot check needs it.

In production the database connection does not verify the server's TLS certificate (`knexfile.js`).

## Testing

There are no automated tests. [TESTING.md](TESTING.md) describes the manual checks.

## Troubleshooting

| Symptom | What to check |
|---|---|
| `Database connection failed` | The connection values in `.env`. Try `yarn knex migrate:status` |
| The bot leaves a server right after joining | Add the server's id to `servers` in `config.json` |
| Commands get no answer | Send them without a prefix, and check that you have the required role |
| Reports are empty | The bot counts only what happens while it is running, in the channels listed in `config.json` |

[TROUBLESHOOTING.md](TROUBLESHOOTING.md) covers more cases.

## Deployment

The repository has no deployment workflow and no Dockerfile. Run `yarn start` under a process manager.

## License

See [License and attribution](../README.md#license-and-attribution).
