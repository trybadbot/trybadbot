# BadBot Modmail

**Lets users contact the BadBot team by direct message, and lets the team answer from a private server.**

[Ecosystem overview](../README.md) · [Configuration reference](docs/configuration.md) · [License](LICENSE.md)

## Overview

A user sends the bot a direct message. The bot opens a channel, called a thread, in the team's inbox server and copies the
conversation both ways. Closed threads are kept as logs.

This project is based on Modmail for Discord by Miikka Virtanen and keeps its MIT license.

## Responsibilities and features

- Relays messages, edits and attachments between a user and the team.
- Asks for a language and a category when a thread opens, and sends it to the matching channel category.
- Named or anonymous replies, saved replies (snippets), staff notes and private threads.
- Close, suspend, move and block, with an optional delay for closing.
- Staff activity statistics and weekly and monthly reports.
- A small web server for thread logs and attachments, with optional Discord login.

## Technology

Node.js, a fork of Eris, Knex with SQLite by default, and Express.

## Project structure

```text
badbot-modmail/
├── src/
│   ├── index.js        Entry point: checks, migrations, start
│   ├── main.js         Message relay
│   ├── config.js       Default settings and validation
│   ├── modules/        Commands and the web server
│   ├── interactions/   Buttons and menus
│   └── data/           Database access
├── db/migrations/      Database migrations
├── docs/               Configuration reference
├── config2.json        Committed settings of the live bot
└── config.test.json    Settings for a test server
```

## Getting started

You need Node.js, a bot token, a main server and an inbox server. Turn on the message content, server members and presence
intents for the bot in the Discord developer portal.

```bash
npm ci
cp .env.example .env    # then set BOT_TOKEN
npm start
```

The bot creates its SQLite database and runs the migrations when it starts.

`config2.json` is loaded for every copy of the bot and holds the ids of the live servers. To use your own, create a
`config.json`, which git ignores. Its values win:

```json
{
  "token": "your_discord_bot_token",
  "mainGuildId": "000000000000000000",
  "inboxServerIds": ["000000000000000000"],
  "logChannelId": "000000000000000000"
}
```

## Environment variables

Each one is used only when the configuration files do not set the matching option.

| Variable | Example | Purpose |
|---|---|---|
| `BOT_TOKEN` | `your_discord_bot_token` | Bot token |
| `BOT_ID`, `BOT_SECRET` | empty | Discord application for the web log login |
| `BOT_MODE` | `local` | Turns missing required settings into warnings, for development only |
| `MAIN_GUILD_ID`, `MAIL_GUILD_ID`, `LOG_CHANNEL_ID` | empty | Server and channel ids used in local mode |
| `NODE_ENV` | `development` | `development` also turns on local mode |

All other options are in the [configuration reference](docs/configuration.md).

## Commands

| Command | What it does |
|---|---|
| `npm start` | Starts the bot |
| `npm run start:test` | Copies `config.test.json` to `config.json` if there is none, then starts the bot |
| `npm run lint` | Runs ESLint |
| `npm run db:migrate` | Runs the migrations by hand |

`npm run setup:test` and `npm run db:migrate:test` do not work: they need a `knexfile.test.js` that is not in the
repository.

Staff commands start with `!`, for example `!reply`, `!close`, `!move`, `!block` and `!logs`. Snippets start with `!!`.

## Integration with other services

None. This bot needs only Discord and its own database.

## Security

- **Turn on the web login before you expose the port.** Unless `dashAuthRoles` or `dashAuthUsers` is set, anyone who can
  reach the web server can list the closed threads (`/threads`) and everyone who has contacted the team (`/users`), and
  read the logs. Only private threads are held back.
- Put `token`, `clientSecret` and webhook tokens in `config.json`, never in `config2.json`, which is committed.

## Testing

There are no automated tests. `npm run lint` works, but the existing code already reports several hundred problems.

## Troubleshooting

| Symptom | What to check |
|---|---|
| `Missing required config.json value: …` | Set the option in `config.json`, or its environment variable |
| `Missing required configuration: 'inboxServerIds'` | Add at least one inbox server id |
| `Please run "npm install" again!` | A package is missing. Run `npm ci` |
| Attachment links do not open | Set `url` to an address people can reach, and open the port (8890 by default) |
| `nvm use` picks a very old Node.js | `.nvmrc` still says 8. The Docker image uses the current LTS release |

## Deployment

Nothing deploys automatically from this repository. `.github/workflows/docker.yaml` is kept for reference: it builds the Docker
image and updates a Kubernetes deployment, but GitHub ignores workflow files inside a project folder.

## License

MIT, © 2017 Miikka Virtanen. Keep [LICENSE.md](LICENSE.md) with every copy.
