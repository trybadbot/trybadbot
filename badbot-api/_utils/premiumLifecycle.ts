import { prisma } from "../base/prisma";
import { redis } from "../base/redis";
import { Logger } from "../base/logger";
import { setTokenStatus, startGrace } from "./premiumState";
import { resetReleasedGuild } from "./releasedGuild";

const logger = Logger.get("PremiumLifecycle");

// Shared shape for "this Tier 2 entitlement has ended". Every cancel / revoke / expiry path writes the
// same fields so a row can never end up half-released.
//
// Mirrored in badbot-bot/base/premium_lifecycle.ts — the two repos share no code, only the Postgres
// schema, the same way prisma/schema.prisma is duplicated. Change one, change the other.
//
// The customer's token and botid are deliberately RETAINED: a lapsed-then-renewed subscriber resumes
// without re-pasting anything. The grace deadline has no column in the production schema, so it is a
// Redis key with a TTL — which means releasing a row is TWO steps, and `releasePremium()` below is
// the one to call. Writing only `releasedPremiumData()` leaves a stored customer token with no purge
// deadline attached to it.
export const PREMIUM_GRACE_PERIOD_DAYS = 7;

// RETAINS billing / sub_id / paypal_sub_id on purpose. Nulling them made the grace window
// unreachable: every renewal path looks the row up by sub_id (payOrderStripe) or paypal_sub_id, so a
// released row became invisible and a lapse-then-renew minted a brand-new subscription number with an
// unlinked bot — the exact case the 7-day token retention exists to serve. The row is also hidden from
// the customer's own dashboard when `billing` is null, so they cannot recover it manually either.
export function releasedPremiumData() {
  return {
    autorenew: 0,
    end: null,
    serverid: null,
    serverowner: null,
    servername: null,
    avatar: null,
    status: null,
  };
}

// Call this alongside the row update on every release path. `serverid` is the guild the row was bound
// to BEFORE releasedPremiumData() nulled it — pass the row read before the update, or null when it was
// not bound anywhere.
export async function releasePremium(n: number, serverid: string | null): Promise<void> {
  await startGrace(n);
  await setTokenStatus(n, "pending_token");

  // After the grace marker, and never fatal: the row is already released, and a guild left on the old
  // botnumber is tolerated by the Prime invite (it checks for a live Premium row instead).
  try {
    if (await resetReleasedGuild({ guild: prisma.guild, unlink: (key) => redis.unlink(key) }, n, serverid)) {
      logger.info(`Released premium #${n}: guild ${serverid} handed back to the public bot`);
    }
  } catch (error: any) {
    logger.error(`Released premium #${n} but could not reset botnumber on guild ${serverid}: ${error?.message || error}`);
  }
}
