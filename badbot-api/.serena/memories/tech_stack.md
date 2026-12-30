# Tech Stack

## Language & Runtime
- TypeScript (`^6.0.2`)
- Node.js (Version defined in environment, dev types target `^14.18.33`)
- `ts-node` / `ts-node-dev` for execution.

## Core Frameworks
- Web: Express (`^4.18.2`)
- Database: Prisma (`^4.13.0`), Mongoose (`^5.10.15`), Redis (ioredis `^5.3.2`).
- Logging: `@ayanaware/logger` (`^2.3.8`).
- Validation: Zod (`^3.21.4`).

## External Integrations
- Payments: Stripe (`^15.9.0`), PayPal.
- Email: SendGrid (`@sendgrid/mail ^7.7.0`).
- Messaging: Telegram (`node-telegram-bot-api ^0.50.0`).
- Monitoring/Analytics: Clickhouse, InfluxDB, Sentry, Baremetrics.

## Tools
- Task Runner: `pm2` for staging.
- Build: `tsc`.
- Formatter: Prettier.