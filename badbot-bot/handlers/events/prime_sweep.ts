/**
 * Which guilds the Prime bot may stay in.
 *
 * Prime serves one guild per active subscription, and `guildCreate` enforces that by leaving every
 * guild no subscription names. The problem is the order of events on an invite: Discord adds the bot
 * to the guild and only *then* redirects the browser to the API callback that writes `prime.guild`,
 * so the join always arrives before the subscription is bound. Leaving on sight therefore evicted
 * the bot from the very server it had just been invited to, and the invite looked like it had
 * silently done nothing.
 *
 * A guild joined inside the grace window is held instead — long enough for the callback to land,
 * short enough that a bot invited somewhere it does not belong does not linger.
 */
export const PRIME_BIND_GRACE_MS = 10 * 60 * 1000;

export interface SweepCandidate {
	id: string;
	/** Eris parses this from GUILD_CREATE's `joined_at`; NaN if the payload carried none. */
	joinedAt?: number | null;
}

export interface PrimeSweepOptions {
	/** The guild whose GUILD_CREATE triggered this sweep: joined moments ago by definition. */
	joinedGuildId: string;
	/** `guild` of every subscription that has not expired. Unbound rows contribute null. */
	boundGuilds: Array<string | null | undefined>;
	now: number;
	graceMs?: number;
}

/** `keep` — a live subscription names it. `hold` — unclaimed, but too recently joined to judge.
 *  `leave` — unclaimed and past the window. */
export type PrimeSweepDecision = 'keep' | 'hold' | 'leave';

/** A guild with no usable `joined_at` counts as joined long ago — except the one whose GUILD_CREATE
 *  we are handling, which joined now by definition. Both decisions below read the join time through
 *  here, or they disagree about what a missing timestamp means. */
function resolveJoinedAt(candidate: SweepCandidate, options: PrimeSweepOptions): number {
	if (typeof candidate.joinedAt === 'number' && !Number.isNaN(candidate.joinedAt)) return candidate.joinedAt;

	return candidate.id === options.joinedGuildId ? options.now : 0;
}

export function decidePrimeSweep(candidate: SweepCandidate, options: PrimeSweepOptions): PrimeSweepDecision {
	if (options.boundGuilds.includes(candidate.id)) return 'keep';

	if (candidate.id === options.joinedGuildId) return 'hold';

	const heldFor = options.now - resolveJoinedAt(candidate, options);

	return heldFor < (options.graceMs ?? PRIME_BIND_GRACE_MS) ? 'hold' : 'leave';
}

/** How long is left on a held guild's window, for scheduling the decision that was deferred. */
export function remainingGraceMs(candidate: SweepCandidate, options: PrimeSweepOptions): number {
	const grace = options.graceMs ?? PRIME_BIND_GRACE_MS;
	const heldFor = options.now - resolveJoinedAt(candidate, options);

	return Math.max(Math.min(grace, grace - heldFor), 0);
}
