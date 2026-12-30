// Decides when expired mutes, voice mutes and bans are lifted. Kept free of bot/prisma imports so it
// can be exercised directly; unaction.ts supplies the real clients.
//
// End times are held in memory, so an idle bot costs the database one query per SYNC_INTERVAL_MS. The
// sync picks up what this process did not write itself: rows from before a restart, from another
// cluster, or edited on the dashboard.

export interface ExpiredAction {
	id: number;
	action: string;
	guild: string | null;
	member: string;
	time: Date | null;
}

export interface SchedulerDeps {
	now(): number;
	/** Rows ending at or before `horizon`, oldest first, never returning an id in `skipIds`. */
	fetchEndingBefore(horizon: Date, skipIds: number[], take: number): Promise<Pick<ExpiredAction, 'id' | 'time'>[]>;
	fetchByIds(ids: number[]): Promise<ExpiredAction[]>;
	/** Undoes the punishment on Discord. Rejects if Discord refused. */
	lift(action: ExpiredAction): Promise<void>;
	/** Must tolerate rows that are already gone: guildMemberUpdate deletes them too once the role is removed. */
	remove(ids: number[]): Promise<unknown>;
	onError(action: ExpiredAction, err: unknown, willRetry: boolean): void;
}

export const TICK_MS = 5_000;
export const SYNC_INTERVAL_MS = 30 * 60_000;
/** Only ids and times are loaded, so this is large enough that even a busy bot fits in one page. */
export const SYNC_PAGE = 5_000;
/** Lifted per tick, which also paces Discord to 4 actions a second while a backlog drains. */
export const BATCH_SIZE = 20;
/** Doubles after each failure, so MAX_ATTEMPTS spans about ten hours: longer than a Discord outage. */
export const RETRY_AFTER_MS = 5 * 60_000;
export const MAX_ATTEMPTS = 8;
const MIN_SYNC_GAP_MS = 60_000;
// Wider than the sync interval, so a row written while a sync is running cannot fall between two syncs.
const REGISTER_WINDOW_MS = SYNC_INTERVAL_MS + 5 * 60_000;
// The process that wrote a row lifts it on time; synced copies wait, so clusters do not both do it.
export const SYNC_GRACE_MS = 15_000;

// Discord JSON error codes that retrying cannot fix. Bare HTTP statuses are deliberately absent: a 403
// without a code comes from the proxy or Cloudflare, not from Discord's permission checks.
const PERMANENT_CODES = new Set([
	10004, // Unknown Guild
	10007, // Unknown Member
	10011, // Unknown Role
	10013, // Unknown User
	10026, // Unknown Ban
	40032, // Target user is not connected to voice
	50001, // Missing Access
	50013, // Missing Permissions
]);

export const isPermanentDiscordError = (err: unknown) => PERMANENT_CODES.has((err as { code?: number } | null)?.code as number);

export function createExpiryScheduler(deps: SchedulerDeps) {
	// `own` marks rows this process wrote; they go first, so a backlog never delays a fresh mute.
	const due = new Map<number, { at: number; own: boolean }>();
	const attempts = new Map<number, number>();
	const inFlight = new Set<number>();
	let ticking = false;

	/** Called for every punishment this process writes. Later ones are left for a sync to find. */
	function register(id: number, time: Date) {
		if (time.getTime() > deps.now() + REGISTER_WINDOW_MS) return;
		due.set(id, { at: time.getTime(), own: true });
		attempts.delete(id);
	}

	/** Loads what ends before the next sync, and returns when that sync should run. */
	async function sync(): Promise<number> {
		const now = deps.now();
		// Rows being retried are skipped, so they cannot hold the head of the queue.
		const rows = await deps.fetchEndingBefore(new Date(now + SYNC_INTERVAL_MS), [...attempts.keys()], SYNC_PAGE);
		for (const { id, time } of rows) {
			if (!time || inFlight.has(id) || attempts.has(id)) continue;
			const at = time.getTime() + SYNC_GRACE_MS;
			// An earlier time than the one known means it was shortened on the dashboard.
			if (at < (due.get(id)?.at ?? Infinity)) due.set(id, { at, own: false });
		}

		if (rows.length < SYNC_PAGE) return now + SYNC_INTERVAL_MS;
		// A full page only covers up to its last row, so the next is needed by then, but not before what
		// is already overdue has been worked through.
		const overdue = [...due.values()].filter(({ at }) => at <= now + SYNC_GRACE_MS).length;
		const drained = now + Math.ceil(overdue / BATCH_SIZE) * TICK_MS;
		const lastRow = rows[rows.length - 1].time!.getTime();
		return Math.min(now + SYNC_INTERVAL_MS, Math.max(now + MIN_SYNC_GAP_MS, drained, lastRow));
	}

	/** Lifts what is due. Touches the database only if something is. */
	async function tick(): Promise<void> {
		if (ticking) return;
		const now = deps.now();
		const ids = [...due]
			.filter(([, { at }]) => at <= now)
			.sort(([, a], [, b]) => Number(b.own) - Number(a.own))
			.slice(0, BATCH_SIZE)
			.map(([id]) => id);
		if (!ids.length) return;

		ticking = true;
		// Out of the queue while handled; whatever register() adds meanwhile is a newer end time and wins.
		const taken = new Map(ids.map((id) => [id, due.get(id)!]));
		for (const id of ids) {
			due.delete(id);
			inFlight.add(id);
		}
		const requeue = (id: number, delay: number) => {
			if (!due.has(id)) due.set(id, { ...taken.get(id)!, at: now + delay });
		};

		/** Whether the row is finished with. */
		const handle = async (action: ExpiredAction): Promise<boolean> => {
			try {
				await deps.lift(action);
				return true;
			} catch (err) {
				const failed = (attempts.get(action.id) ?? 0) + 1;
				const giveUp = isPermanentDiscordError(err) || failed >= MAX_ATTEMPTS;
				deps.onError(action, err, !giveUp);
				if (giveUp) return true;
				// Keep the row: deleting it here would make the punishment permanent.
				if (!due.has(action.id)) attempts.set(action.id, failed);
				requeue(action.id, RETRY_AFTER_MS * 2 ** (failed - 1));
				return false;
			}
		};

		try {
			const rows = await deps.fetchByIds(ids);
			const found = new Set(rows.map((r) => r.id));
			// Already unmuted by hand
			for (const id of ids) if (!found.has(id)) attempts.delete(id);

			const expired: ExpiredAction[] = [];
			for (const row of rows) {
				if (row.time && row.time.getTime() <= now) expired.push(row);
				// Extended on the dashboard
				else if (row.time && !due.has(row.id)) register(row.id, row.time);
			}

			const results = await Promise.all(expired.map(handle));
			const done = expired.filter((_, i) => results[i]).map((a) => a.id);
			if (done.length) await deps.remove(done);
			for (const id of done) attempts.delete(id);
		} catch (err) {
			// The database is unreachable: nothing is lost, and it does not count as a Discord failure.
			for (const id of ids) requeue(id, RETRY_AFTER_MS);
			throw err;
		} finally {
			inFlight.clear();
			ticking = false;
		}
	}

	return { register, sync, tick };
}
