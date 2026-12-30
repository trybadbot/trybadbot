# BadBot Servers Viewer

**A private page that lists the Discord servers using BadBot.**

[Ecosystem overview](../README.md) · [BadBot API](../badbot-api/README.md)

## Overview

A small internal tool. After entering a shared password you see a table of servers with their member counts, which you can
sort by name or by members and browse page by page. It only reads data.

## Technology

SvelteKit 2 with Svelte 4, Drizzle ORM on PostgreSQL, Redis through ioredis, and Tailwind CSS.

## Project structure

```text
badbot-servers-viewer/
└── src/
    ├── routes/+page.*        Login page
    ├── routes/dash/          Server table, behind the login
    ├── lib/server/           Database connection and table definition
    ├── lib/redis/            Redis connection
    └── lib/components/ui/    Interface components
```

## Getting started

You need Node.js, Redis, and a PostgreSQL database that has the `servers_settings` table.

```bash
npm ci
cp .env.example .env    # then fill in your own values
npm run dev
```

## Environment variables

| Variable | Example | Purpose |
|---|---|---|
| `DATABASE_URL` | `postgresql://user:password@localhost:5432/badbot` | PostgreSQL connection. A read-only user is enough |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_AUTH` | `localhost`, `6379`, empty | Redis connection |
| `DASH_AUTH` | `change-me` | The shared password. Use a long random value |

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the development server |
| `npm run build` | Builds for production into `build/` |
| `npm run preview` | Shows the production build locally |
| `npm run check` | Checks types. `src/lib/server/db.ts` has one known error |
| `node build` | Runs the production build on port 3000. It does not read `.env`, so set the variables first |

## Integration with other services

The viewer does not call the other services. It reads three columns (`id`, `name` and `members`) of the
`servers_settings` table, which [badbot-api](../badbot-api/README.md) and [badbot-bot](../badbot-bot/README.md) also use.

In Redis it stores login sessions for one hour and the total server count for five minutes, both under `badbot-servers:`.

## Security

- Do not expose it to the internet. Everyone shares one password, and nothing limits the number of attempts.
- The session cookie is not marked `secure`, so the browser also sends it over plain HTTP.

## Testing

There are no automated tests. Use `npm run check`.

## Troubleshooting

| Symptom | What to check |
|---|---|
| The login page comes back after you enter the password | The password differs from `DASH_AUTH`, or Redis is not reachable |
| You are asked to log in again | Sessions last one hour |
| The Docker container stops at once | The `Dockerfile` runs `npm run start`, but `package.json` has no `start` script. Start it with `node build` |

## License

See [License and attribution](../README.md#license-and-attribution).
