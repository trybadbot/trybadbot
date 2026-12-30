/**
 * Decisions for the per-shard connect watchdog in base/bot.ts, kept free of Eris and timers so the rules
 * that once stranded 37 shards — and, before that, killed healthy handshakes — can be pinned by tests.
 */

/** A shard in one of these is mid-connect and still making progress. */
export const IN_FLIGHT_STATUSES = ['connecting', 'handshaking', 'identifying', 'resuming'];

export type WatchdogAction =
	/** READY, the only settled state. */
	| 'settled'
	/** In flight and still inside its patience: look again later. */
	| 'recheck'
	/** In flight and out of patience: kill it and start over. */
	| 'restart'
	/** Not started at all: still queued at the sharder, or its request was lost with the sharder's queue. */
	| 'rerequest';

export function watchdogAction(status: string, rechecks: number, maxRechecks: number): WatchdogAction {
	if (status === 'ready') return 'settled';
	if (!IN_FLIGHT_STATUSES.includes(status)) return 'rerequest';

	return rechecks < maxRechecks ? 'recheck' : 'restart';
}

/**
 * Close codes after which Eris does not reconnect because no retry can succeed: authentication failed,
 * invalid shard, too many guilds, invalid or disallowed intents. A retry is only a counted Identify made
 * with the same rejected credentials, and the watchdog armed by the last request would make one every
 * 10 minutes for every shard of the fleet.
 */
export const TERMINAL_CLOSE_CODES = [4004, 4010, 4011, 4013, 4014];

export const isTerminalClose = (code: unknown): boolean =>
	typeof code === 'number' && TERMINAL_CLOSE_CODES.includes(code);

/**
 * What a close that no retry can fix is worth: nothing if the token itself was refused, otherwise one more
 * try, long after. Retrying at once is pointless, but a close can be Discord's side or a setting since
 * corrected (an intent switched on in the portal), and a shard that is never asked again can only be
 * revived by restarting its process. One try is bounded: a fleet-wide fault costs one extra start per
 * shard, not a start every ten minutes for as long as it lasts.
 */
export const MAX_TERMINAL_RETRIES = 1;
export const TERMINAL_RETRY_MIN_MS = 20 * 60 * 1000;
export const TERMINAL_RETRY_SPREAD_MS = 20 * 60 * 1000;

export type TerminalAction = 'retry' | 'stop';

export function terminalAction(code: number, retries: number): TerminalAction {
	return code === 4004 || retries >= MAX_TERMINAL_RETRIES ? 'stop' : 'retry';
}

export function terminalRetryDelay(random: () => number = Math.random): number {
	return Math.round(TERMINAL_RETRY_MIN_MS + random() * TERMINAL_RETRY_SPREAD_MS);
}

export const RECONNECT_BACKOFF_BASE_MS = 5 * 1000;
export const RECONNECT_BACKOFF_CAP_MS = 5 * 60 * 1000;

/**
 * How long to wait before restarting a shard that has already been force-restarted `failures` times in a
 * row without reaching READY. A fixed delay made a persistent failure — a throttled network, an overloaded
 * host — re-identify the same shards at a constant rate for as long as it lasted; every restart is a
 * counted Identify and a fresh download of the shard's guilds. Half to full of the ceiling, so shards that
 * failed together do not come back together.
 */
export function reconnectDelay(failures: number, random: () => number = Math.random): number {
	const ceiling = Math.min(RECONNECT_BACKOFF_CAP_MS, RECONNECT_BACKOFF_BASE_MS * 2 ** Math.max(0, failures));

	return Math.round(ceiling / 2 + (random() * ceiling) / 2);
}
