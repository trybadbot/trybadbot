// Kept apart from base/logger.ts, which reads configs at import: these are pure, and a test can load
// them without the service's environment.

const SENSITIVE_HEADERS = ["authorization", "x-api-token", "x-api-key"];

// Body fields that are credentials in their own right. `token` is the customer's own Discord bot
// token, posted in plaintext by the dashboard's Bot Customization card: logging it puts a live bot
// credential in the log stream and makes the AES-256-GCM envelope it is stored under pointless.
const SENSITIVE_BODY_FIELDS = ["token", "password", "secret", "access_token", "refresh_token", "client_secret"];

export function redactHeaders<T extends Record<string, unknown>>(headers: T): T {
  const safe: Record<string, unknown> = { ...headers };
  for (const name of SENSITIVE_HEADERS) {
    if (safe[name] !== undefined) safe[name] = "[REDACTED]";
  }

  return safe as T;
}

export function redactBody(body: any) {
  if (!body || typeof body !== "object" || Array.isArray(body) || Buffer.isBuffer(body)) return body;

  const safe: Record<string, unknown> = { ...body };
  for (const field of SENSITIVE_BODY_FIELDS) {
    if (safe[field] !== undefined) safe[field] = "[REDACTED]";
  }

  return safe;
}
