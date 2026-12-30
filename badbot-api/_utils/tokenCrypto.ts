import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import configs from "../configs";

const VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_HEX_LENGTH = 64;

let cachedKey: Buffer | null = null;

function getKey(): Buffer {
  if (cachedKey) return cachedKey;

  const raw = configs.premium.tokenKey;
  // "****" is the redacted fallback, not a key: never encrypt or decrypt with it.
  if (!raw || raw === "****") throw new Error("PREMIUM_TOKEN_KEY is not set");

  if (new RegExp(`^[0-9a-fA-F]{${KEY_HEX_LENGTH}}$`).test(raw)) {
    cachedKey = Buffer.from(raw, "hex");
    return cachedKey;
  }

  // Anything that is not 32 bytes of hex is stretched to one via SHA-256, so a development or
  // staging value still produces a usable AES-256 key instead of failing at the first encrypt.
  // Both services derive identically, so a shared non-hex value still round-trips between them.
  // A real key is 32 random bytes: `openssl rand -hex 32`.
  console.warn("[PremiumTokenCrypto] PREMIUM_TOKEN_KEY is not 64 hex characters; deriving a key from it via SHA-256. Use `openssl rand -hex 32` in production.");
  cachedKey = createHash("sha256").update(raw, "utf8").digest();
  return cachedKey;
}

export function encryptToken(plain: string): string {
  if (!plain) throw new Error("encryptToken: refusing to encrypt an empty token");

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);

  return [
    VERSION,
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    ciphertext.toString("base64"),
  ].join(":");
}

// Unprefixed input means corruption or a pre-BYOT plaintext row, never a usable token — the cutover
// migration leaves no plaintext behind, so failing loudly is the only safe reading.
export function decryptToken(stored: string | null | undefined): string {
  const parts = (stored ?? "").split(":");
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error("decryptToken: unrecognised token envelope");
  }

  const [, iv, authTag, ciphertext] = parts;
  const decipher = createDecipheriv(ALGORITHM, getKey(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(authTag, "base64"));

  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64")), decipher.final()]).toString("utf8");
}

// ---------------------------------------------------------------------------
// Which rows are encrypted at all
// ---------------------------------------------------------------------------
// Not every token in the `premium` table is a customer's. n=1 is the public bot and n=2 is Prime —
// both are OURS, and their tokens are stored in PLAINTEXT by design. Only Tier 2 rows (n > 2) hold a
// customer-supplied token, and only those are AES-256-GCM encrypted.
//
// Getting this wrong is a fleet outage, not a degraded feature: index.ts loads every variant's token
// from this one table with no botnumber gate, so decrypting a plaintext core token throws
// "unrecognised token envelope" and the process idles without ever connecting.
export const CORE_BOT_MAX_N = 2;

/** True for rows whose stored token is an encrypted envelope (Tier 2 customer bots). */
export const usesEncryptedToken = (n: number): boolean => n > CORE_BOT_MAX_N;

/** True when a stored value is one of our envelopes rather than a bare Discord token. */
export const isEncryptedEnvelope = (stored: string | null | undefined): boolean =>
  typeof stored === "string" && stored.startsWith(`${VERSION}:`);

// Turns whatever is in `premium.token` into a token usable against Discord, honouring the rule above.
// Use this instead of calling decryptToken() directly anywhere `n` can be 1 or 2.
export function resolveStoredToken(n: number, stored: string | null | undefined): string {
  if (!stored) throw new Error(`resolveStoredToken: premium#${n} has no stored token`);

  if (!usesEncryptedToken(n)) {
    // Core bots are plaintext by design. An envelope is still accepted so an environment where the
    // token was converted at some point boots instead of being bricked by the opposite assumption.
    return isEncryptedEnvelope(stored) ? decryptToken(stored) : stored;
  }

  // Tier 2 stays strict: a plaintext customer token is a defect to surface, never a fallback to
  // silently accept — accepting it would mean the at-rest encryption had already failed for that row.
  return decryptToken(stored);
}
