/**
 * Which queued shards the sharder releases in one batch.
 *
 * Discord allows one Identify per rate-limit bucket — `shard_id % max_concurrency` — every 5 seconds and
 * answers a second one inside that window with Invalid Session. The sharder used to take the first entries
 * of each server's queue whatever their ids. That held only while one server restarted at a time, because
 * a server's shards are consecutive ids; with several servers draining together, two of them land in one
 * bucket in the same batch. At most one shard per bucket goes out in a batch now, and a shard that has to
 * wait for the next one keeps its place.
 */

export interface QueuedShard {
	shardId: number;
	processId: number;
}

export interface BatchOptions {
	/** Discord's `max_concurrency`. */
	maxConcurrency: number;
	/** The most one server's queue may contribute: the same for every server, or what each one has room for. */
	perServer: number | ((serverId: number) => number);
	/** The most the whole batch may hold — what is left of the identify budget. */
	limit: number;
	/** Index of the server served first. The caller rotates it so one server does not win every collision. */
	firstServer?: number;
	/**
	 * Asked about a shard only once nothing else holds it back — its bucket is free and both its server's share and
	 * the batch have room — so a yes is a pick, and a caller can count its yeses to cap a group such as one process.
	 * A shard it says no to stays queued, in place: one cooling down after repeated grants, or one whose process is
	 * already starting another.
	 */
	eligible?: (shard: QueuedShard, serverId: number) => boolean;
}

/** Removes the chosen shards from `queues` and returns them by server. */
export function pickBatch(queues: Map<number, QueuedShard[]>, options: BatchOptions): Map<number, QueuedShard[]> {
	const buckets = Math.max(1, Math.floor(options.maxConcurrency));
	const serverIds = [...queues.keys()];
	const offset = serverIds.length
		? (((options.firstServer ?? 0) % serverIds.length) + serverIds.length) % serverIds.length
		: 0;
	const order = [...serverIds.slice(offset), ...serverIds.slice(0, offset)];

	const taken = new Set<number>();
	const picked = new Map<number, QueuedShard[]>();
	let total = 0;

	for (const serverId of order) {
		const queue = queues.get(serverId) ?? [];
		const share = typeof options.perServer === 'function' ? options.perServer(serverId) : options.perServer;
		const mine: QueuedShard[] = [];

		let index = 0;
		while (index < queue.length && mine.length < share && total < options.limit) {
			const bucket = queue[index].shardId % buckets;
			if (taken.has(bucket) || (options.eligible && !options.eligible(queue[index], serverId))) {
				index++;
				continue;
			}

			taken.add(bucket);
			mine.push(...queue.splice(index, 1));
			total++;
		}

		if (mine.length) picked.set(serverId, mine);
	}

	return picked;
}
