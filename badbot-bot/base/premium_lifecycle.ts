import Logger from '@ayanaware/logger';
import { setTokenStatus, startGrace } from './premium_state';
import { database } from './prisma';
import { redis } from './redis';
import { resetReleasedGuild } from './released_guild';

const logger = Logger.get();

// Mirror of badbot-api/_utils/premiumLifecycle.ts. The two repos share no code, only the Postgres
// schema, so this file is duplicated deliberately — the same way prisma/schema.prisma is. Change one,
// change the other.
//
// The customer's token and botid are deliberately RETAINED: a lapsed-then-renewed subscriber resumes
// without re-pasting anything. The grace deadline has no column in the production schema, so it is a
// Redis key with a TTL — which makes releasing a row TWO steps. Call `releasePremium()`; writing only
// `releasedPremiumData()` leaves a stored customer token with no purge deadline attached to it.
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

// `serverid` is the guild the row was bound to BEFORE releasedPremiumData() nulled it — pass the row
// read before the update. Pass null when the row was not bound anywhere.
export async function releasePremium(n: number, serverid: string | null): Promise<void> {
	await startGrace(n);
	await setTokenStatus(n, 'pending_token');

	// After the grace marker, and never fatal: the row is already released, and a guild left on the old
	// botnumber is tolerated by the Prime invite (it checks for a live Premium row instead).
	try {
		if (await resetReleasedGuild({ guild: database.guild, unlink: (key) => redis.unlink(key) }, n, serverid)) {
			logger.info(`Released premium #${n}: guild ${serverid} handed back to the public bot`);
		}
	} catch (err) {
		logger.error(`Released premium #${n} but could not reset botnumber on guild ${serverid}: ${err}`);
	}
}
