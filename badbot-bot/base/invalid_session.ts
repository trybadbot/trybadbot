/**
 * Invalid Session (opcode 9) handling for Eris shards.
 *
 * Discord sends op 9 for every Identify that exceeds the per-bucket rate limit (`shard_id % max_concurrency`)
 * and for every Resume it cannot honour, and tells the client to disconnect and open a new connection.
 * Eris does the opposite: it calls `identify()` again on the same socket, immediately, with no delay and no
 * bound. Every one of those Identifies counts against the 1000-per-24h session start limit whose breach
 * resets the bot's token, so any event that invalidated sessions across the fleet became a loop that
 * nothing in the stack could see or stop — the `warn` Eris emits for it is discarded by the bot.
 *
 * Handled here instead: forget the session and disconnect, so the shard reconnects through Eris' own
 * jittered backoff and, on the public bot, through the sharder, which is the only thing that paces and
 * counts Identifies.
 */

const INVALID_SESSION_OP = 9;
const GUARDED = Symbol.for('badbot.invalidSessionGuard');

export interface InvalidSessionShard {
	id: number;
	seq: number;
	sessionID: string | null;
	resumeURL: string | null;
	disconnect(options?: { reconnect?: boolean | 'auto' }, error?: Error): void;
}

interface PatchableShardClass {
	prototype: { onPacket: (this: any, packet: any) => unknown };
}

/**
 * Replaces the op 9 branch of `Shard.prototype.onPacket`; every other packet takes the original path.
 * Returns a function that restores the original, for tests. Installing twice is a no-op.
 */
export function guardInvalidSession(
	shardClass: PatchableShardClass,
	onInvalidSession?: (shard: InvalidSessionShard, resumable: boolean) => void,
): () => void {
	const proto = shardClass.prototype;
	const original = proto.onPacket;
	if ((original as any)[GUARDED]) return () => undefined;

	const guarded = function (this: InvalidSessionShard, packet: { op?: number; d?: unknown }) {
		if (packet?.op !== INVALID_SESSION_OP) return original.call(this, packet);

		// `d: true` means the session may still be resumed, so it is kept; Eris always dropped it, which
		// turned a free Resume into a counted Identify.
		const resumable = packet.d === true;
		if (!resumable) {
			this.seq = 0;
			this.sessionID = null;
			this.resumeURL = null;
		}

		try {
			onInvalidSession?.(this, resumable);
		} finally {
			this.disconnect({ reconnect: 'auto' });
		}

		return undefined;
	};
	(guarded as any)[GUARDED] = true;
	proto.onPacket = guarded;

	return () => {
		if (proto.onPacket === guarded) proto.onPacket = original;
	};
}
