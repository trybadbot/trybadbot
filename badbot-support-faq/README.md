# BadBot Support FAQ

**Answers common questions, posts status updates and manages staff roles on the BadBot support server.**

[Ecosystem overview](../README.md) · [Writing Q&A content](docs/qa-content.md)

## Overview

Users pick a topic from a menu and then a question, and the bot answers in a message only they can see. The questions and
answers are JSON files, so they can be changed without touching the code.

## Responsibilities and features

- **Q&A menus:** 25 topics, defined in `config/menu.json` and `config/qa/`.
- **Status updates:** a form that posts to the status channel, where updates can be added later.
- **Staff records:** promotion and demotion with roles and languages, stored in MongoDB.
- **Online role:** gives a role to on-duty staff while they are online on Discord.
- **Support threads:** greets each new thread and adds a button to mark it as resolved.
- **Feedback channels:** adds reactions, and removes messages that are not in English with a private explanation.

### Discord commands

Commands start with `$`.

| Command | Who | What it does |
|---|---|---|
| `$qa` | Management | Posts the Q&A menu |
| `$setup-status` | Management | Posts the status update panel |
| `$promote`, `$demote` | Management | Changes a staff member's roles |
| `$staff-list`, `$staff-view` | Management | Shows staff records |
| `$ping` | Everyone | Shows the bot's latency |

## Technology

Node.js, discord.js 14 and MongoDB through Mongoose.

## Project structure

```text
badbot-support-faq/
├── index.js       Entry point: loads events and commands
├── client.js      Discord client
├── commands/      Text commands
├── components/    Buttons, menus and forms
├── events/        Discord events
├── config/        Server ids, status settings, menu and Q&A content
├── database/      MongoDB connection
├── schemas/       Staff record
├── utils/         Q&A helpers
└── docs/          Content guide
```

## Getting started

You need Node.js, MongoDB and a bot token. Turn on the message content, server members and presence intents in the
Discord developer portal.

```bash
npm ci
cp .env.example .env    # then fill in your own values
npm start
```

Then put your own server, channel and role ids in `config/config.json` and `config/status.json`.

## Environment variables

| Variable | Example | Purpose |
|---|---|---|
| `TOKEN` | `your_discord_bot_token` | Bot token |
| `MONGO_URI` | `mongodb://localhost:27017/badbot_support_faq` | MongoDB connection, used for staff records |

## Commands

| Command | What it does |
|---|---|
| `npm start` | Starts the bot |
| `npm run start:dev` | Starts the bot and restarts it when a file changes. Files in `config/` are ignored |

## Editing the content

[Writing Q&A content](docs/qa-content.md) explains the file format, with examples.

## Integration with other services

None. This bot needs only Discord and its own database.

## Testing

There are no automated tests. After editing content, start the bot and open the changed topic.

## Troubleshooting

| Symptom | What to check |
|---|---|
| `MONGO_URI is not defined in .env` | The bot still starts, but staff commands and the online role do not work |
| A command gets no answer | Commands start with `$`, and all but `$ping` need a management role |
| A changed answer does not appear | Restart the bot |
| The online role is not given | Turn on the presence intent, and place the bot's role above the online role |

## Deployment

Nothing deploys automatically from this repository. In its original repository, a push to `main` built the Docker image and updated the Kubernetes deployment (`.github/workflows/docker.yaml`).

## License

See [License and attribution](../README.md#license-and-attribution).
