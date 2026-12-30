import test from 'node:test';
import assert from 'node:assert/strict';

import { pickBatch, QueuedShard } from '../base/shard_batch';

const queue = (...ids: number[]): QueuedShard[] => ids.map((shardId) => ({ shardId, processId: 0 }));
const ids = (picked: Map<number, QueuedShard[]>) => [...picked.values()].flat().map((shard) => shard.shardId);
const ofServer = (picked: Map<number, QueuedShard[]>, serverId: number) =>
	(picked.get(serverId) ?? []).map((shard) => shard.shardId);

const options = { maxConcurrency: 16, perServer: 2, limit: 1000 };

test('shards of different servers that share a rate-limit bucket are not released together', () => {
	const queues = new Map([
		[1, queue(3, 4)],
		[2, queue(19, 20)],
	]);

	const picked = pickBatch(queues, options);

	assert.deepEqual(ofServer(picked, 1), [3, 4]);
	assert.deepEqual(ofServer(picked, 2), []);
	assert.deepEqual(
		queues.get(2)!.map((shard) => shard.shardId),
		[19, 20],
		'the held shards keep their place',
	);
});

test('a shard that collides is passed over for one that does not, and still comes first next time', () => {
	const queues = new Map([
		[1, queue(3)],
		[2, queue(19, 21, 22)],
	]);

	const picked = pickBatch(queues, options);

	assert.deepEqual(ofServer(picked, 2), [21, 22]);
	assert.deepEqual(
		queues.get(2)!.map((shard) => shard.shardId),
		[19],
	);

	const next = pickBatch(queues, options);
	assert.deepEqual(ids(next), [19]);
});

test('the server that is served first rotates, so none wins every collision', () => {
	const fresh = () =>
		new Map([
			[1, queue(3)],
			[2, queue(19)],
		]);

	assert.deepEqual(ids(pickBatch(fresh(), { ...options, firstServer: 0 })), [3]);
	assert.deepEqual(ids(pickBatch(fresh(), { ...options, firstServer: 1 })), [19]);
	assert.deepEqual(ids(pickBatch(fresh(), { ...options, firstServer: 2 })), [3], 'wraps around');
});

test('no server contributes more than its share, and the batch never exceeds the budget it was given', () => {
	const queues = new Map([
		[1, queue(0, 1, 2, 3, 4)],
		[2, queue(5, 6, 7, 8, 9)],
		[3, queue(10, 11, 12, 13, 14)],
	]);

	const picked = pickBatch(queues, { ...options, limit: 4 });

	assert.equal(ids(picked).length, 4);
	for (const batch of picked.values()) assert.ok(batch.length <= options.perServer);
});

test('with a concurrency of one, exactly one shard goes out per batch whichever server it is from', () => {
	const queues = new Map([
		[1, queue(0, 1)],
		[2, queue(2, 3)],
		[3, queue(4, 5)],
	]);

	assert.equal(ids(pickBatch(queues, { maxConcurrency: 1, perServer: 2, limit: 1000 })).length, 1);
});

test('an empty budget releases nothing and removes nothing', () => {
	const queues = new Map([[1, queue(0, 1)]]);

	assert.equal(pickBatch(queues, { ...options, limit: 0 }).size, 0);
	assert.equal(queues.get(1)!.length, 2);
});

test('empty queues and a non-positive concurrency do not throw or stall', () => {
	assert.equal(pickBatch(new Map(), options).size, 0);
	assert.equal(pickBatch(new Map([[1, []]]), options).size, 0);
	assert.deepEqual(ids(pickBatch(new Map([[1, queue(7)]]), { ...options, maxConcurrency: 0 })), [7]);
});

test('shards that are not eligible stay queued in place while the rest go out', () => {
	const queues = new Map([[1, queue(0, 1, 2, 3)]]);

	const picked = pickBatch(queues, { ...options, perServer: 4, eligible: (shard) => shard.shardId !== 1 });

	assert.deepEqual(ofServer(picked, 1), [0, 2, 3]);
	assert.deepEqual(queues.get(1)!.map((shard) => shard.shardId), [1]);
});

test('a queue whose shards are all cooling down releases nothing and loses nothing', () => {
	const queues = new Map([[1, queue(0, 1)], [2, queue(2)]]);

	assert.equal(pickBatch(queues, { ...options, eligible: () => false }).size, 0);
	assert.equal(queues.get(1)!.length + queues.get(2)!.length, 3);
});

test('each server contributes no more than its own share, and a server with none keeps its whole queue', () => {
	const queues = new Map([
		[1, queue(0, 1, 2)],
		[2, queue(3, 4, 5)],
		[3, queue(6, 7, 8)],
	]);
	const share = new Map([[1, 3], [2, 0], [3, 1]]);

	const picked = pickBatch(queues, { ...options, perServer: (serverId) => share.get(serverId)! });

	assert.deepEqual(ofServer(picked, 1), [0, 1, 2]);
	assert.deepEqual(ofServer(picked, 2), []);
	assert.deepEqual(queues.get(2)!.map((shard) => shard.shardId), [3, 4, 5]);
	assert.deepEqual(ofServer(picked, 3), [6]);
});

test('eligible is asked only about shards that would otherwise go out, so counting its yeses caps a process', () => {
	const queues = new Map<number, QueuedShard[]>([
		[1, [{ shardId: 0, processId: 0 }, { shardId: 1, processId: 0 }, { shardId: 2, processId: 1 }, { shardId: 3, processId: 1 }]],
		[2, [{ shardId: 16, processId: 0 }, { shardId: 18, processId: 1 }]],
	]);
	const asked: number[] = [];
	const starting = new Set<string>();

	const picked = pickBatch(queues, {
		...options,
		perServer: 4,
		eligible: (shard, serverId) => {
			asked.push(shard.shardId);
			const process = `${serverId}:${shard.processId}`;
			if (starting.has(process)) return false;
			starting.add(process);
			return true;
		},
	});

	assert.deepEqual(ofServer(picked, 1), [0, 2], 'one shard per process');
	assert.deepEqual(ofServer(picked, 2), [], '16 and 18 share buckets with 0 and 2');
	assert.deepEqual(asked, [0, 1, 2, 3], 'shards held back by their bucket are never offered, so they cannot use up a process');
	assert.deepEqual(queues.get(1)!.map((shard) => shard.shardId), [1, 3]);
	assert.deepEqual(queues.get(2)!.map((shard) => shard.shardId), [16, 18]);
});

test('draining every queue releases each shard exactly once and never two of a bucket together', () => {
	let seed = 0x5eed;
	const random = () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};

	const servers = 6;
	const total = 600;
	const shuffled = Array.from({ length: total }, (_, id) => id).sort(() => random() - 0.5);
	const queues = new Map<number, QueuedShard[]>();
	for (let serverId = 1; serverId <= servers; serverId++) queues.set(serverId, []);
	shuffled.forEach((id, index) => queues.get((index % servers) + 1)!.push({ shardId: id, processId: 0 }));

	const seen = new Set<number>();
	let batches = 0;
	while ([...queues.values()].some((q) => q.length)) {
		const picked = pickBatch(queues, { maxConcurrency: 16, perServer: 2, limit: 1000, firstServer: batches });
		const released = ids(picked);

		assert.ok(released.length > 0, 'a non-empty queue must always make progress');
		assert.equal(new Set(released.map((id) => id % 16)).size, released.length, 'two shards of one bucket in a batch');
		for (const id of released) {
			assert.ok(!seen.has(id), `shard ${id} released twice`);
			seen.add(id);
		}

		assert.ok(++batches <= total, 'draining did not converge');
	}

	assert.equal(seen.size, total);
});
