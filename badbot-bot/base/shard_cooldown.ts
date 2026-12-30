/**
 * How soon the same shard may be granted a start again.
 *
 * A shard that keeps asking is one whose starts keep failing, and every start is a counted Identify. Eris
 * backs its own reconnects off only as far as 30 seconds, so a shard that Discord rejects every time came back
 * about every 34 seconds, around 117 an hour, for as long as it lasted. A few of them took the whole of the
 * sharder's pace, starved the shards that had never been started, and ran the ceiling down on their own.
 *
 * The first grant is free and so is a retry straight after it: an ordinary reconnect is not punished. Only
 * repeated grants within the reset window escalate, from 30 seconds up to a cap.
 */

export const COOLDOWN_BASE_MS = 30 * 1000;
export const COOLDOWN_CAP_MS = 10 * 60 * 1000;
/** A shard that has not been granted for this long starts over. */
export const COOLDOWN_RESET_MS = 30 * 60 * 1000;

export interface GrantRecord {
	at: number;
	/** Grants in a row inside the reset window, not counting the first. */
	streak: number;
}

/** What the shard has to wait after a grant that made its streak `streak`. */
export function cooldownMs(streak: number): number {
	if (streak <= 0) return 0;

	return Math.min(COOLDOWN_CAP_MS, COOLDOWN_BASE_MS * 2 ** (streak - 1));
}

/** The record to keep once the shard has been granted at `now`. */
export function afterGrant(previous: GrantRecord | undefined, now: number): GrantRecord {
	const streak = previous && now - previous.at < COOLDOWN_RESET_MS ? previous.streak + 1 : 0;

	return { at: now, streak };
}

/** The earliest time the shard may be granted again; 0 for one that never has been. */
export function eligibleAt(record: GrantRecord | undefined): number {
	return record ? record.at + cooldownMs(record.streak) : 0;
}
