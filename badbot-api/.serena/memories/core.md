# Core

## Project Overview
- BadBot main core API server.
- Express-based TypeScript backend.
- Managed via Git.
- System: Darwin.

## Key Modules & Source Map
- `_utils/`: General utility functions (alerts, auth, guilds, tiktok, twitch, etc.).
- `base/`: Core infrastructure (Prisma, Redis, Logger, Clickhouse).
- `cron/`: Scheduled tasks and background jobs.
- `middlewares/`: Express middlewares (admin, bot, premium, stripe).
- `models/`: Additional data models (Baremetrics, Paypal).
- `prisma/`: Database schema and migrations.
- `routes/`: API route handlers, organized by topic (billing, guilds, paypal, stripe, user, webhooks).
- `services/`: External service integrations.
- `validations/`: Request validation logic.

## Technical Infrastructure
- Database: Prisma (PostgreSQL/MySQL - check `schema.prisma`), Redis (caching/pubsub), Clickhouse, InfluxDB.
- Logging: `@ayanaware/logger` (see `mem:tech_stack`).
- Monitoring: Sentry.

## References
- Technical details: `mem:tech_stack`
- Development workflow: `mem:suggested_commands`
- Guidelines & Patterns: `mem:conventions`
- Definition of Done: `mem:task_completion`