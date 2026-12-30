import { isSnowflake } from "./snowflake";

// Kept free of prisma/redis/configs imports so the decision order below can be exercised directly;
// routes/premium.ts supplies the real implementations.

export interface PrimeInviteQuery {
  code?: unknown;
  guild_id?: unknown;
  state?: unknown;
}

/**
 * Why Discord refused to redeem the code. The three are not interchangeable and the caller must not
 * collapse them:
 *
 * - `invalid_grant` — the code is spent, expired, or was issued for a different `redirect_uri`.
 *   Discord answers all three identically, and the first of them is what a browser replaying the
 *   callback URL produces *after* an invite that already worked.
 * - `misconfigured`  — this deployment is not holding the credentials the authorize URL was built
 *   with. No customer can act on it and no retry will clear it.
 * - `unavailable`    — rate limited, 5xx, socket error, timeout. The invite is intact; only the
 *   confirmation was lost.
 */
export type PrimeExchangeFailure = "invalid_grant" | "misconfigured" | "unavailable";

export class PrimeExchangeError extends Error {
  constructor(readonly kind: PrimeExchangeFailure, message: string) {
    super(message);
    this.name = "PrimeExchangeError";
  }
}

export interface PrimeInviteDeps {
  /** Reads which bot serves the guild. Must not write: this runs before the code is redeemed, on a
   *  route with no session, so anything it creates is creatable by an anonymous caller. */
  getGuildSettings(guildId: string): Promise<{ botnumber?: number | null } | null | undefined>;
  /** Whether a Tier 2 (Premium bot) subscription that has not ended is bound to the guild. Read-only,
   *  for the same reason as getGuildSettings. `botnumber` alone cannot answer this: nothing resets it
   *  when a Premium lapses, is released or moves server, and a lapsed bot is stopped rather than made
   *  to leave, so its guildDelete never runs. */
  hasLiveTier2(guildId: string): Promise<boolean>;
  /** Redeems the authorization code. Resolves with the guild Discord says the bot was added to,
   *  which the bot-authorization grant carries; rejects with a PrimeExchangeError otherwise. */
  exchangeCode(code: string): Promise<{ guildId?: string }>;
  /** Whether this subscription is *already* pointed at this guild by a live subscription. Read-only
   *  by contract — it is the one thing consulted on a path where no code was redeemed. */
  isBoundTo(subscriptionId: string, guildId: string): Promise<boolean>;
  /** Points the subscription at the guild. Resolves with the number of rows matched. */
  claimSubscription(subscriptionId: string, guildId: string): Promise<number>;
  /** Records that the guild is served by Prime and drops the cached copy the bot reads. */
  markGuildPrime(guildId: string): Promise<void>;
  logger: { info(message: string): void; warn(message: string): void };
}

export type PrimeInviteFailure =
  | "missing_guild"
  | "invalid_request"
  | "tier2_linked"
  | "authorization_failed"
  | "discord_unavailable"
  | "guild_mismatch"
  | "subscription_not_found";

export type PrimeInviteOutcome =
  | { ok: true; guildId: string }
  | { ok: true; guildId: string; replayed: true }
  | { ok: false; reason: PrimeInviteFailure };

/**
 * The Prime bot-invite callback.
 *
 * Discord adds the bot to the guild before it redirects here, so this runs *after* the join. The
 * order matters twice over: the code is redeemed before anything is written, because a failed
 * exchange means the bot is not in the guild and the subscription must not be re-pointed at it; and
 * because the callback carries no session, the redeemed code is the only evidence that whoever
 * called it actually completed an authorization on that guild.
 *
 * That makes one Discord call the sole proof of an invite, on a URL the browser can deliver more than
 * once and that Discord will only honour once — so the two conditions that do not mean "this caller
 * was never authorized" are separated out below rather than answered with a refusal.
 */
export async function resolvePrimeInvite(deps: PrimeInviteDeps, query: PrimeInviteQuery): Promise<PrimeInviteOutcome> {
  if (!isSnowflake(query.guild_id)) return { ok: false, reason: "missing_guild" };
  const guildId = query.guild_id;

  const state = typeof query.state === "string" ? query.state.trim() : "";
  const code = typeof query.code === "string" ? query.code.trim() : "";
  if (!state || !code) return { ok: false, reason: "invalid_request" };

  const settings = await deps.getGuildSettings(guildId);
  // A value > 2 is only a hint. Trusting it refused every Prime invite into a guild that once had a
  // Premium bot, with "kick it first" pointing at a bot that is already gone — and with the support
  // lookup (`##srv prem`) reporting no subscription at all.
  if ((settings?.botnumber ?? 0) > 2) {
    if (await deps.hasLiveTier2(guildId)) return { ok: false, reason: "tier2_linked" };
    deps.logger.warn(`prime invite: guild ${guildId} has stale botnumber ${settings?.botnumber} with no live Premium — ignoring it`);
  }

  let granted: { guildId?: string };
  try {
    granted = await deps.exchangeCode(code);
  } catch (error) {
    // Anything that is not a classified refusal is transient by default: a socket error and an abort
    // both mean the invite happened and the confirmation did not.
    const kind = error instanceof PrimeExchangeError ? error.kind : "unavailable";

    if (kind === "invalid_grant") {
      // An authorization code is single-use, and this callback URL is a plain GET the browser can
      // deliver again by itself — a reload, a back/forward, a restored tab, a scanner following the
      // link. The second delivery finds the code spent and looks exactly like a forged callback.
      //
      // Confirming the binding is what tells them apart, and it can only ever repeat a fact the
      // first — authorized — run established: it writes nothing new, and reports success only when
      // this subscription is already pointed at this very guild.
      if (await deps.isBoundTo(state, guildId)) {
        // Repaired where it needs repairing, and otherwise left alone: the first run can have died
        // between its two writes, leaving a guild that serves as botnumber 1 for the seven days its
        // cache key lives. `settings` was already read above, so the check costs nothing — and
        // skipping the write means a replayed URL cannot be used to evict the guild's cached copy
        // over and over.
        if ((settings?.botnumber ?? 0) !== 2) await deps.markGuildPrime(guildId);
        deps.logger.info(`prime invite: replayed callback for subscription ${state} on guild ${guildId}`);
        return { ok: true, guildId, replayed: true };
      }

      deps.logger.warn(`prime invite: code exchange refused for guild ${guildId}: ${error}`);
      return { ok: false, reason: "authorization_failed" };
    }

    // Nothing has been written yet, so a rejected code leaves the subscription exactly as it was.
    deps.logger.warn(`prime invite: code exchange failed (${kind}) for guild ${guildId}: ${error}`);
    return { ok: false, reason: kind === "unavailable" ? "discord_unavailable" : "authorization_failed" };
  }

  if (granted.guildId && granted.guildId !== guildId) {
    deps.logger.warn(`prime invite: authorized guild ${granted.guildId} does not match requested ${guildId}`);
    return { ok: false, reason: "guild_mismatch" };
  }

  if (!granted.guildId) {
    // A bot grant normally carries the guild. Missing is not proof of tampering, so it is not fatal.
    deps.logger.warn(`prime invite: token response carried no guild for ${guildId}`);
  }

  const claimed = await deps.claimSubscription(state, guildId);
  if (claimed === 0) return { ok: false, reason: "subscription_not_found" };

  await deps.markGuildPrime(guildId);
  deps.logger.info(`prime invite: subscription ${state} bound to guild ${guildId}`);

  return { ok: true, guildId };
}
