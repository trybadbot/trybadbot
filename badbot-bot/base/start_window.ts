/**
 * How many shard starts the sharder lets run at once, per server and per bot process.
 *
 * The sharder used to grant starts as fast as Discord's own rule allows, one per `shard_id % max_concurrency`
 * bucket each batch, about 95 a minute per server, whatever the servers could take. A start is a GUILD_CREATE
 * flood the bot downloads and parses before the shard is usable, so when the whole fleet needed starting at once
 * every server pinned its public NIC (~480 Mbit/s) and its CPU, shards missed their connect and heartbeat timeouts,
 * came back without a session and were granted again, each grant another counted Identify, until Discord reset the
 * token: about 139,000 grants in four hours and two resets on 2026-10-29. A start now holds a slot from its grant
 * until the bot reports the shard READY (`shard_ready`), the shard asks to start again, or the lease runs out, so
 * starts go out as fast as the servers bring shards up and no faster.
 */

export interface StartLease {
	shardId: number;
	serverId: number;
	clusterId: number;
	grantedAt: number;
}

export const DEFAULT_START_WINDOW = 8;
export const DEFAULT_START_LEASE_MS = 3 * 60 * 1000;
/**
 * Set in Redis, it replaces GATEWAY_START_WINDOW from the next batch on: a start can be sped up or slowed down
 * without restarting the sharder, which would lose its queue.
 */
export const START_WINDOW_KEY = 'gateway:start_window';

export class StartWindow {
	private readonly leases = new Map<number, StartLease>();
	private readonly servers = new Map<number, number>();
	private readonly processes = new Map<number, number>();

	constructor(readonly leaseMs: number = DEFAULT_START_LEASE_MS) {}

	get size(): number {
		return this.leases.size;
	}

	inFlight(serverId: number): number {
		return this.servers.get(serverId) ?? 0;
	}

	/**
	 * A process starts one shard at a time: a second GUILD_CREATE flood on the same event loop delays the heartbeats
	 * of the shards it already has up, and a shard whose heartbeat is late is dropped and has to reconnect.
	 */
	processBusy(clusterId: number): boolean {
		return this.processes.has(clusterId);
	}

	admit(lease: StartLease): void {
		this.settle(lease.shardId);
		this.leases.set(lease.shardId, lease);
		adjust(this.servers, lease.serverId, 1);
		adjust(this.processes, lease.clusterId, 1);
	}

	/** Frees the slot the shard held: it is READY, or its start failed and it is asking again. */
	settle(shardId: number): StartLease | undefined {
		const lease = this.leases.get(shardId);
		if (!lease) return undefined;

		this.leases.delete(shardId);
		adjust(this.servers, lease.serverId, -1);
		adjust(this.processes, lease.clusterId, -1);
		return lease;
	}

	/** Frees every slot held for the whole lease, so a READY report that never comes cannot close the window for good. */
	expire(now: number): StartLease[] {
		const expired = [...this.leases.values()].filter((lease) => now - lease.grantedAt >= this.leaseMs);
		for (const lease of expired) this.settle(lease.shardId);

		return expired;
	}
}

function adjust(counts: Map<number, number>, key: number, by: number) {
	const next = (counts.get(key) ?? 0) + by;
	if (next > 0) counts.set(key, next);
	else counts.delete(key);
}

/** A positive integer, or undefined for anything else so the caller keeps its default. */
export function parseStartWindow(raw: string | null | undefined): number | undefined {
	if (raw === null || raw === undefined || raw.trim() === '') return undefined;

	const value = Number(raw);
	return Number.isInteger(value) && value > 0 ? value : undefined;
}
