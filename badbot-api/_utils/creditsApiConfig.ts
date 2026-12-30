import crypto from "crypto";
import { safeEqual } from "./safeEqual";

/** What the documented generator prints: `pck_` + 32 random bytes, base64url. */
export const API_KEY_PATTERN = /^pck_[A-Za-z0-9_-]{43}$/;
const INTEGRATION_NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const FIELD_NAME = /^[a-z_]{1,32}$/;
const INTEGRATION_FIELDS = ["name", "keys", "operations"];
const MAX_KEYS_PER_INTEGRATION = 5;
/** Idempotency and the user's credit history hang off the integration's name, so a bare key's never changes. */
const BARE_KEY_INTEGRATION = "default";

export const OPERATIONS = ["read", "add", "deduct", "set", "reset", "transfer"] as const;
export type CreditsApiOperation = (typeof OPERATIONS)[number];

export const RATE_LIMIT_PER_USER_DEFAULT = 60;
export const RATE_LIMIT_PER_KEY_DEFAULT = 600;
const RATE_LIMIT_MAX = 100_000;

/** Raw environment values, exactly as configs.ts reads them. */
export interface CreditsApiEnv {
  integrations?: string;
  rateLimitPerUser?: string;
  rateLimitPerKey?: string;
}

/**
 * One integrator. Its name is what idempotency and attribution in the user's credit history hang off,
 * so it stays the same when the integrator's keys are rotated.
 */
export interface CreditsApiIntegration {
  name: string;
  operations: CreditsApiOperation[];
}

/** `kid` is the key's public fingerprint: what logs name instead of the secret. */
export interface CreditsApiKey {
  kid: string;
  secret: string;
  integration: CreditsApiIntegration;
}

export interface CreditsApiSettings {
  enabled: boolean;
  keys: CreditsApiKey[];
  integrations: CreditsApiIntegration[];
  /** Requests per minute for one user within one integration. */
  rateLimitPerUser: number;
  /** Requests per minute for one key, across everything it is used for. */
  rateLimitPerKey: number;
  /** Why the API is disabled. Never contains a secret. */
  problems: string[];
  /** Values that were adjusted rather than rejected. */
  warnings: string[];
}

export function keyFingerprint(secret: string): string {
  return crypto.createHash("sha256").update(secret).digest("hex").slice(0, 16);
}

function boundedInteger(
  name: string,
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
  warnings: string[],
): number {
  if (raw === undefined || raw.trim() === "") return fallback;

  const value = Number(raw);
  if (!Number.isInteger(value)) {
    warnings.push(`${name} is not an integer; using ${fallback}`);
    return fallback;
  }
  if (value < min || value > max) {
    const clamped = Math.min(max, Math.max(min, value));
    warnings.push(`${name}=${value} is outside ${min}..${max}; using ${clamped}`);
    return clamped;
  }
  return value;
}

const isOperation = (value: unknown): value is CreditsApiOperation => OPERATIONS.includes(value as CreditsApiOperation);

function checkKeys(label: string, secrets: unknown, seenSecrets: Set<string>, problems: string[]) {
  if (!Array.isArray(secrets) || secrets.length === 0 || secrets.length > MAX_KEYS_PER_INTEGRATION) {
    problems.push(`${label} needs 1-${MAX_KEYS_PER_INTEGRATION} keys`);
    return;
  }
  secrets.forEach((secret: unknown, k: number) => {
    if (typeof secret !== "string" || !API_KEY_PATTERN.test(secret)) {
      problems.push(`${label} key #${k + 1} is not a generated key (pck_ followed by 43 base64url characters)`);
    } else if (seenSecrets.has(secret)) {
      problems.push(`${label} key #${k + 1} is already configured`);
    } else {
      seenSecrets.add(secret);
    }
  });
}

/** A bare key, or several comma-separated during a rotation: one integration that may do everything. */
function parseBareKeys(value: string, problems: string[]) {
  const integrations: CreditsApiIntegration[] = [];
  const keys: CreditsApiKey[] = [];
  const secrets = value
    .split(",")
    .map((secret) => secret.trim())
    .filter(Boolean);
  const problemsBefore = problems.length;
  checkKeys("CREDITS_API_INTEGRATIONS", secrets, new Set(), problems);
  if (problems.length > problemsBefore) return { integrations, keys };

  const integration: CreditsApiIntegration = { name: BARE_KEY_INTEGRATION, operations: [...OPERATIONS] };
  integrations.push(integration);
  for (const secret of secrets) keys.push({ kid: keyFingerprint(secret), secret, integration });
  return { integrations, keys };
}

/**
 * Problems name entries by position and integrations by name, never a key: this text reaches the
 * startup log. For the same reason a JSON parse failure is reported without the parser's message,
 * which quotes the input.
 */
function parseIntegrations(raw: string | undefined, problems: string[]) {
  const integrations: CreditsApiIntegration[] = [];
  const keys: CreditsApiKey[] = [];

  if (raw === undefined || raw.trim() === "") {
    problems.push("CREDITS_API_INTEGRATIONS is not set");
    return { integrations, keys };
  }
  if (raw.trim().startsWith("pck_")) return parseBareKeys(raw.trim(), problems);

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    problems.push("CREDITS_API_INTEGRATIONS is not valid JSON");
    return { integrations, keys };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    problems.push("CREDITS_API_INTEGRATIONS must be a non-empty JSON array of integrations");
    return { integrations, keys };
  }

  const seenSecrets = new Set<string>();
  parsed.forEach((entry: unknown, index: number) => {
    const at = `integration #${index + 1}`;
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      problems.push(`${at} is not an object`);
      return;
    }
    const fields = entry as Record<string, unknown>;
    const problemsBefore = problems.length;

    const unknownFields = Object.keys(fields).filter((field) => !INTEGRATION_FIELDS.includes(field));
    if (unknownFields.length > 0) {
      const printable = unknownFields.filter((field) => FIELD_NAME.test(field));
      problems.push(`${at} has unknown fields${printable.length ? `: ${printable.join(", ")}` : ""}`);
    }

    const name = fields.name;
    if (typeof name !== "string" || !INTEGRATION_NAME.test(name)) {
      problems.push(`${at} needs a name of 1-32 characters from a-z, 0-9, "_" and "-", starting with a letter or digit`);
      return;
    }
    const label = `integration "${name}"`;
    if (integrations.some((integration) => integration.name === name)) problems.push(`${label} is listed twice`);

    const secrets = fields.keys;
    checkKeys(label, secrets, seenSecrets, problems);

    const operations = fields.operations;
    if (!Array.isArray(operations) || operations.length === 0) {
      problems.push(`${label} needs operations: a non-empty list from ${OPERATIONS.join(", ")}`);
    } else {
      operations.forEach((operation: unknown, o: number) => {
        if (!isOperation(operation)) problems.push(`${label} operations #${o + 1} is not one of ${OPERATIONS.join(", ")}`);
      });
    }

    if (problems.length > problemsBefore) return;

    const integration: CreditsApiIntegration = { name, operations: [...new Set(operations as CreditsApiOperation[])] };
    integrations.push(integration);
    for (const secret of secrets as string[]) keys.push({ kid: keyFingerprint(secret), secret, integration });
  });

  return { integrations, keys };
}

/**
 * Fails closed: one malformed entry disables the whole API rather than running with the rest. A
 * dropped key strands its integrator, and an entry read past a field it does not understand may be
 * granted more than its author meant.
 */
export function parseCreditsApiSettings(env: CreditsApiEnv): CreditsApiSettings {
  const problems: string[] = [];
  const warnings: string[] = [];
  const { integrations, keys } = parseIntegrations(env.integrations, problems);
  const enabled = problems.length === 0;

  return {
    enabled,
    keys: enabled ? keys : [],
    integrations: enabled ? integrations : [],
    rateLimitPerUser: boundedInteger(
      "CREDITS_API_RATE_LIMIT_PER_USER",
      env.rateLimitPerUser,
      RATE_LIMIT_PER_USER_DEFAULT,
      1,
      RATE_LIMIT_MAX,
      warnings,
    ),
    rateLimitPerKey: boundedInteger(
      "CREDITS_API_RATE_LIMIT_PER_KEY",
      env.rateLimitPerKey,
      RATE_LIMIT_PER_KEY_DEFAULT,
      1,
      RATE_LIMIT_MAX,
      warnings,
    ),
    problems,
    warnings,
  };
}

/** Compares against every configured key, so the time taken does not reveal which one matched. */
export function matchApiKey(settings: CreditsApiSettings, presented: unknown): CreditsApiKey | null {
  if (typeof presented !== "string" || presented.length !== 47) return null;

  let match: CreditsApiKey | null = null;
  for (const key of settings.keys) {
    if (safeEqual(presented, key.secret) && match === null) match = key;
  }
  return match;
}

/** One line for the startup log. Names integrations and key fingerprints, never keys. */
export function describeCreditsApiSettings(settings: CreditsApiSettings): string {
  if (!settings.enabled) return `Credits API disabled: ${settings.problems.join("; ")}`;

  const integrations = settings.integrations.map((integration) => {
    const kids = settings.keys.filter((key) => key.integration === integration).map((key) => key.kid);
    return `${integration.name} (keys ${kids.join(", ")}; operations ${integration.operations.join(", ")})`;
  });
  const adjusted = settings.warnings.length ? ` Adjusted: ${settings.warnings.join("; ")}.` : "";
  return (
    `Credits API enabled: ${integrations.join("; ")}. ` +
    `Rate limits ${settings.rateLimitPerUser}/min per user and ${settings.rateLimitPerKey}/min per key.${adjusted}`
  );
}
