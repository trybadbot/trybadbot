# Conventions

## Code Style
- Language: TypeScript.
- Formatting: Follows `.prettierrc` (Prettier).
- Imports: Relative paths are common (e.g., `../base/logger`).

## Architecture & Patterns
- Middleware usage for authentication and plan/tier checks.
- Separation of concerns: Utilities in `_utils/`, domain logic in `services/`, entry points in `routes/`.
- Heavy reliance on Prisma for DB operations and Redis for caching/real-time signals (e.g., `restart_premium`).

## Logging
- Standard: Use `@ayanaware/logger`.
- Pattern: Create named logger instances (e.g., `Logger.get('ComponentName')`).
- Data: Pass data as part of the first argument string (template literals) or call logger methods sequentially. Do not use the second argument for data (it is a marker).

## Error Handling
- Use structured error responses in routes.
- Log critical failures via `sendAlert` utility.