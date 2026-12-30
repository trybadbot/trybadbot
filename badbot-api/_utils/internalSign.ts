import "dotenv/config";
import crypto from "crypto";

// Authenticates the internal API <-> bot event bus (Redis pub/sub + Socket.io "bots-shards").
//
// KEY & CONFIG:
//   The signing key is derived from the socket-auth secret both services already share (SOCKET_AUTH on
//   the bot === SOCKET_AUTH_SECRET on the API — required for the `iam-a-bot` handshake), so no new
//   secret must be provisioned. This protects the bus against a party with Redis access but not the
//   socket secret. NOTE: that socket secret is itself observable to anyone who can watch the socket
//   handshake, so to ALSO defend against a socket-traffic observer, set INTERNAL_SIGNING_SECRET to an
//   independent value in BOTH services. (Setting it on only one side, or a >5min clock skew between
//   hosts, makes every message fail verification and the bus goes silent — set both sides together.)
//
// VERIFICATION is ALWAYS strict — unsigned, tampered, or stale messages are rejected; no permissive
// mode, so no temporary insecure state. Signatures are IN-BAND for plain object payloads (extra fields
// an un-upgraded reader ignores), so deploying the API first is a no-op for the still-old bot on those
// channels. Primitive/bare-id payloads are WRAPPED into an object, which DOES change their wire type —
// an un-upgraded bot briefly stops handling those few bare-id channels until it ships.
//
// Reserved keys: payloads that contain __ts/__sig/__wrapped/__value are auto-wrapped so they can't be
// confused with envelope fields.

const KEY = crypto
  .createHmac("sha256", process.env.INTERNAL_SIGNING_SECRET || process.env.SOCKET_AUTH_SECRET || "")
  .update("probot-internal-bus/v1")
  .digest();

const MAX_AGE_MS = 5 * 60 * 1000;
const TS = "__ts";
const SIG = "__sig";
const WRAPPED = "__wrapped";
const VALUE = "__value";

// Deterministic serialization (recursively sorted keys) so signer and verifier agree byte-for-byte.
function canonical(v: any): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
}

function mac(ts: number, body: string): string {
  return crypto.createHmac("sha256", KEY).update(`${ts}.${body}`).digest("hex");
}

function equalHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function hasReserved(o: any): boolean {
  return o[TS] !== undefined || o[SIG] !== undefined || o[WRAPPED] !== undefined || o[VALUE] !== undefined;
}

// Produce the signed wire object. Plain objects are signed in-band; primitives/arrays, and objects that
// already contain a reserved key, are wrapped.
function sign(payload: any): any {
  const ts = Date.now();
  if (payload !== null && typeof payload === "object" && !Array.isArray(payload) && !hasReserved(payload)) {
    const norm = JSON.parse(JSON.stringify(payload)); // normalise so signed bytes == transmitted bytes
    return { ...norm, [TS]: ts, [SIG]: mac(ts, canonical(norm)) };
  }
  const norm = payload === undefined ? null : JSON.parse(JSON.stringify(payload));
  return { [WRAPPED]: true, [VALUE]: norm, [TS]: ts, [SIG]: mac(ts, canonical(norm)) };
}

// Redis publish wire form (a string). Callers MUST pass a JSON string (i.e. JSON.stringify(value)):
// objects are parsed back and signed in-band; a bare value must be JSON.stringify'd by the caller so a
// snowflake id survives as a string (a raw `JSON.parse("820...")` would coerce it past 2^53).
export function signPublish(input: unknown): string {
  let payload: any = input;
  if (typeof input === "string") {
    try { payload = JSON.parse(input); } catch { payload = input; }
  }
  return JSON.stringify(sign(payload));
}

// Socket emit wire form (an object). Do NOT JSON-parse strings — socket payloads are native values, so
// a bare guild-id string must stay a string.
export function signEmit(payload: unknown): any {
  return sign(payload);
}

function open(obj: any): { valid: boolean; payload: any } {
  if (!obj || typeof obj !== "object" || typeof obj[TS] !== "number" || typeof obj[SIG] !== "string") {
    return { valid: false, payload: undefined };
  }
  if (Math.abs(Date.now() - obj[TS]) > MAX_AGE_MS) return { valid: false, payload: undefined };

  let payload: any;
  if (obj[WRAPPED] === true) {
    payload = obj[VALUE];
  } else {
    payload = { ...obj };
    delete payload[TS];
    delete payload[SIG];
  }
  const ok = equalHex(obj[SIG], mac(obj[TS], canonical(payload)));
  return { valid: ok, payload };
}

// Verify an inbound Redis message (a string). Returns the unwrapped payload in raw-string and parsed
// form (some handlers read the raw form, e.g. automod_updated's guild id).
export function verifyInbound(raw: unknown): { accept: boolean; raw: string; payload: any } {
  let obj: any;
  try { obj = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { obj = undefined; }
  const { valid, payload } = open(obj);
  const rawStr = typeof payload === "string" ? payload : JSON.stringify(payload ?? null);
  return { accept: valid, raw: rawStr, payload };
}

// Verify an inbound Socket.io event payload (already-deserialized object).
export function verifySocket(raw: any): { accept: boolean; payload: any } {
  const { valid, payload } = open(raw);
  return { accept: valid, payload };
}
