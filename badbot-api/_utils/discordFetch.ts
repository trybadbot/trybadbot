import https from "https";
import nfetch, { RequestInit } from "node-fetch";

export interface ExtendedRequestInit extends RequestInit {
  agent?: https.Agent;
}

/** The part of a fetch Response this module reads. Keeps the injected test double honest without
 *  pulling node-fetch's full type in. */
export interface DiscordResponse {
  status: number;
  ok: boolean;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<any>;
}

export interface DiscordFetchDeps {
  fetch(url: string, options: ExtendedRequestInit): Promise<DiscordResponse>;
  sleep(ms: number): Promise<void>;
}

const defaultDeps: DiscordFetchDeps = {
  fetch: (url, options) => nfetch(url, options) as unknown as Promise<DiscordResponse>,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
};

const MAX_ATTEMPTS = 5;

/** Longest single wait, in seconds. This runs inside the OAuth callback with the login popup blocked
 *  on it, so a bucket that takes longer than this to reset is reported rather than waited out. */
const MAX_BACKOFF_SECONDS = 30;

/** OAuth2 error identifiers are a closed set of lowercase tokens. Checking the shape before keeping
 *  one stops an upstream body from smuggling arbitrary text into a value callers branch on. */
const OAUTH_ERROR = /^[a-z_]{1,40}$/;

/**
 * A Discord request that failed. `status` is the HTTP status Discord answered with, or 429 for the
 * two rate-limit paths that never reach a response the caller can read.
 *
 * `oauthError` is the `error` identifier of an OAuth2 error body. It is the only thing separating a
 * code Discord has already redeemed from credentials it does not recognise, and both arrive as a
 * bare 400/401 otherwise — which is why a caller that cannot read it has to treat a replayed browser
 * callback and a broken deployment as the same event.
 *
 * The upstream body is deliberately not part of `message`: this error reaches a handler that answers
 * a customer, and Discord's body is both unbounded and none of their business.
 */
export class DiscordRequestError extends Error {
  constructor(message: string, readonly status: number, readonly oauthError?: string) {
    super(message);
    this.name = "DiscordRequestError";
  }
}

/** The OAuth2 `error` identifier from an error body, or undefined when there isn't a usable one. */
function oauthErrorCode(body: string): string | undefined {
  try {
    const code = JSON.parse(body)?.error;
    return typeof code === "string" && OAUTH_ERROR.test(code) ? code : undefined;
  } catch {
    return undefined;
  }
}

/** How long to wait before retrying a 429, in seconds — every term here is seconds.
 *
 *  Discord's own hint is a floor, never a ceiling: retrying before the bucket resets is another 429 by
 *  construction, and repeated violations are what escalate a per-route limit to an IP-level ban. The
 *  exponential term only raises a missing or tiny hint. */
export function retryDelaySeconds(headers: { get(name: string): string | null }, attempt: number): number {
  const retryAfter = headers.get("Retry-After");
  const reset = headers.get("X-RateLimit-Reset");
  const now = Date.now() / 1000;

  const hinted = retryAfter ? parseFloat(retryAfter) : reset ? parseFloat(reset) - now : 0;
  const bounded = Number.isFinite(hinted) ? Math.max(hinted, 0) : 0;

  return Math.max(bounded, Math.pow(2, attempt));
}

/**
 * Discord request with rate-limit handling, used by the OAuth callbacks.
 *
 * Only an actual 429 is a rate limit. `X-RateLimit-Remaining: 0` rides along with the *successful*
 * last request of a bucket, and treating that as one retried every such call — with an authorization
 * code that Discord only honours once, so the retry failed and took the login with it.
 *
 * A 429 is also the only status it is safe to retry here, and for the same reason: Discord refuses
 * the request before redeeming anything, so the code is still unspent. Nothing else is retried.
 */
export async function fetchWithRateLimit(
  url: string,
  options: ExtendedRequestInit,
  attempt = 0,
  deps: DiscordFetchDeps = defaultDeps
): Promise<any> {
  if (attempt >= MAX_ATTEMPTS) throw new DiscordRequestError(`Too many retries for ${url}`, 429);

  const res = await deps.fetch(url, options);

  if (res.status === 429) {
    const waitSeconds = retryDelaySeconds(res.headers, attempt);
    if (waitSeconds > MAX_BACKOFF_SECONDS) {
      throw new DiscordRequestError(`Rate limited for ${waitSeconds}s on ${url}`, 429);
    }

    console.warn(`[RateLimit] ${url} - Retry after ${waitSeconds}s`);
    await deps.sleep(waitSeconds * 1000);

    return await fetchWithRateLimit(url, options, attempt + 1, deps);
  }

  if (!res.ok) {
    // Bounded, and kept out of the thrown message: this error reaches a caller-facing handler, and an
    // upstream error body can carry both arbitrary length and upstream detail.
    const errorBody = (await res.text()).slice(0, 500);
    console.error(`[Auth] Discord OAuth2 Error ${res.status}:`, errorBody);
    throw new DiscordRequestError(`Request failed with status ${res.status}`, res.status, oauthErrorCode(errorBody));
  }

  return res.json();
}
