/**
 * Discord's own count of the Identifies the bot has left: `session_start_limit` from GET /gateway/bot.
 *
 * Discord resets the token the moment `remaining` reaches zero. The sharder's ledger (identify_budget.ts) counts
 * only what that sharder granted, against a ceiling an operator has to set, and cannot see what was spent before
 * it started: the sharder that ran through two resets on 2026-10-29 kept no ledger at all. A public bot process
 * holds the token and the sharder does not, so one process a minute reads the real numbers into Redis, and the
 * sharder grants nothing that would take `remaining` below a reserve. A process whose token Discord refuses
 * reports nothing, and without a fresh report every start is held, so a dead token is never retried either.
 */

export const SESSION_START_KEY = 'gateway:session_start_limit';
export const SESSION_START_INTERVAL_MS = 60 * 1000;
/** Older than this a report no longer describes the token the bots hold, and the sharder grants nothing. */
export const SESSION_START_MAX_AGE_MS = 3 * 60 * 1000;
/** A grant this recent may not have identified yet when Discord counted, so it is charged on top of that count. */
export const IDENTIFY_LAG_MS = 60 * 1000;
export const MIN_IDENTIFY_RESERVE = 100;
export const IDENTIFY_RESERVE_RATIO = 0.02;

export interface SessionStartReport {
	total: number;
	remaining: number;
	/** Milliseconds from `at` until Discord's 24-hour window resets. */
	resetAfter: number;
	maxConcurrency: number;
	/** When it was read, in epoch milliseconds. */
	at: number;
}

export type SessionStartHold = 'unreported' | 'stale' | 'spent';

export interface SessionStartRoom {
	room: number;
	/** Set when nothing may be granted, with the reason to log. */
	hold?: { kind: SessionStartHold; reason: string };
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

function toReport(total: unknown, remaining: unknown, resetAfter: unknown, maxConcurrency: unknown, at: unknown): SessionStartReport | undefined {
	if (!isCount(total) || !isCount(remaining) || !isCount(resetAfter) || !isCount(maxConcurrency) || !isCount(at) || maxConcurrency < 1) {
		return undefined;
	}

	return { total, remaining, resetAfter, maxConcurrency, at };
}

/** The report in a GET /gateway/bot body, or undefined when the body does not carry a complete one. */
export function readSessionStartLimit(body: unknown, at: number): SessionStartReport | undefined {
	const limit = (body as { session_start_limit?: Record<string, unknown> | null } | null | undefined)?.session_start_limit;
	if (!limit) return undefined;

	return toReport(limit.total, limit.remaining, limit.reset_after, limit.max_concurrency, at);
}

/** A report as a bot process stored it in Redis, or undefined for anything else. */
export function decodeSessionStartReport(raw: string | null | undefined): SessionStartReport | undefined {
	if (!raw) return undefined;

	try {
		const parsed = JSON.parse(raw);
		return parsed ? toReport(parsed.total, parsed.remaining, parsed.resetAfter, parsed.maxConcurrency, parsed.at) : undefined;
	} catch {
		return undefined;
	}
}

/** Session starts the sharder leaves unspent: `configured` when set, else a share of the total with a floor. */
export function identifyReserve(total: number, configured?: number): number {
	return configured ?? Math.max(MIN_IDENTIFY_RESERVE, Math.ceil(total * IDENTIFY_RESERVE_RATIO));
}

export function formatDuration(ms: number): string {
	const minutes = Math.ceil(Math.max(0, ms) / 60000);
	return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
}

/**
 * How many more starts Discord's own count allows: what it has left, less the reserve, less what was granted too
 * recently for its count to include (`unaccounted`).
 */
export function sessionStartRoom(report: SessionStartReport | undefined, now: number, unaccounted: number, reserve: number): SessionStartRoom {
	if (!report) {
		return {
			room: 0,
			hold: {
				kind: 'unreported',
				reason: "no public bot process has reported Discord's session start limit; a process whose token Discord refuses reports nothing",
			},
		};
	}

	const age = now - report.at;
	if (Math.abs(age) > SESSION_START_MAX_AGE_MS) {
		return { room: 0, hold: { kind: 'stale', reason: `the last report of Discord's session start limit is ${Math.round(age / 1000)}s old` } };
	}

	const room = Math.max(0, report.remaining - reserve - unaccounted);
	if (room === 0) {
		return {
			room,
			hold: {
				kind: 'spent',
				reason: `Discord has ${report.remaining} of ${report.total} session starts left, ${unaccounted} granted since it counted, ${reserve} kept in reserve; its window resets in ${formatDuration(report.at + report.resetAfter - now)}`,
			},
		};
	}

	return { room };
}
