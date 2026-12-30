/**
 * A ledger of the Identifies the sharder has granted, with a hard ceiling.
 *
 * Discord allows a fixed number of IDENTIFYs per 24 hours (`session_start_limit.total`; 1000 unless raised
 * for the application), counts them across every shard and process, and on breaching it terminates every
 * session and resets the bot's token. Nothing in this stack counted them: the sharder paced Identifies but
 * would pace them for as long as anything kept asking, so a loop that kept asking ran straight through
 * the limit. The sharder is the only place every Identify passes through, so it holds the count.
 *
 * The count lives in Redis, not in the sharder's memory — `##bot rs` and every deploy restart that
 * process, and a ledger that reset with it would forget exactly the burn it exists to remember.
 */

const HOUR_MS = 60 * 60 * 1000;
/** The window is 24 hours but the ledger is bucketed by hour, so one bucket more keeps it from ever being shorter. */
const WINDOW_BUCKETS = 25;
const KEY_TTL_SECONDS = (WINDOW_BUCKETS + 1) * 60 * 60;
const KEY_PREFIX = 'gateway:identify:grants:';

/** Granting a full restart of the fleet this many times in 24 hours is the default ceiling. */
export const DEFAULT_FULL_RESTARTS = 3;
export const WARN_RATIO = 0.8;

/** The slice of ioredis the ledger uses. */
export interface LedgerStore {
	incrby(key: string, amount: number): Promise<unknown>;
	expire(key: string, seconds: number): Promise<unknown>;
	mget(keys: string[]): Promise<Array<string | null>>;
}

export interface ResolvedLimit {
	limit: number;
	source: 'env' | 'derived';
	/** Set when the env value was present but unusable and the derived default was used instead. */
	warning?: string;
}

/**
 * The ceiling is whatever the operator set in GATEWAY_IDENTIFY_LIMIT_24H — it should be just under
 * Discord's own `session_start_limit.total` for the application. Unset, or unusable, it falls back to a
 * few full restarts of the fleet rather than to no ceiling: a missing variable must not switch the
 * protection off.
 */
export function resolveIdentifyLimit(raw: string | undefined, maxShards: number): ResolvedLimit {
	const derived = Math.max(1, maxShards) * DEFAULT_FULL_RESTARTS;
	if (raw === undefined || raw.trim() === '') return { limit: derived, source: 'derived' };

	const parsed = Number(raw);
	if (!Number.isInteger(parsed) || parsed <= 0) {
		return {
			limit: derived,
			source: 'derived',
			warning: `GATEWAY_IDENTIFY_LIMIT_24H=${JSON.stringify(raw)} is not a positive integer`,
		};
	}

	return { limit: parsed, source: 'env' };
}

export type BudgetLevel = 'ok' | 'warn' | 'exhausted';

export function identifyBudgetLevel(used: number, limit: number): BudgetLevel {
	if (used >= limit) return 'exhausted';

	return used >= limit * WARN_RATIO ? 'warn' : 'ok';
}

export class IdentifyBudget {
	constructor(
		private readonly store: LedgerStore,
		readonly limit: number,
		private readonly now: () => number = Date.now,
	) {}

	private key(hourIndex: number) {
		return `${KEY_PREFIX}${hourIndex}`;
	}

	/** Identifies granted over the last 24 hours. */
	async used(): Promise<number> {
		const current = Math.floor(this.now() / HOUR_MS);
		const keys = Array.from({ length: WINDOW_BUCKETS }, (_, back) => this.key(current - back));
		const counts = await this.store.mget(keys);

		return counts.reduce((sum, count) => sum + (Number(count) || 0), 0);
	}

	/** How many more may be granted before the ceiling. */
	async room(): Promise<number> {
		return Math.max(0, this.limit - (await this.used()));
	}

	async record(count = 1): Promise<void> {
		const key = this.key(Math.floor(this.now() / HOUR_MS));
		await this.store.incrby(key, count);
		await this.store.expire(key, KEY_TTL_SECONDS);
	}
}
