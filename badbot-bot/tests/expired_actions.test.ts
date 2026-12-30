import { test } from 'node:test';
import assert from 'node:assert';
import {
	BATCH_SIZE,
	createExpiryScheduler,
	ExpiredAction,
	isPermanentDiscordError,
	MAX_ATTEMPTS,
	RETRY_AFTER_MS,
	SYNC_GRACE_MS,
	SYNC_INTERVAL_MS,
	SYNC_PAGE,
	TICK_MS,
} from '../handlers/cron/expired_actions';

const T0 = Date.parse('2026-12-23T12:00:00Z');
const MIN = 60_000;

const row = (id: number, endsIn = -1000, action = 'mute'): ExpiredAction => ({
	id, action, guild: 'g', member: `m${id}`, time: new Date(T0 + endsIn),
});

function harness(rows: ExpiredAction[] = [], lift: (a: ExpiredAction) => Promise<void> = async () => {}) {
	const table = new Map(rows.map((r) => [r.id, r]));
	const lifted: { id: number; at: number }[] = [];
	const queries = { sync: 0, byId: 0, remove: 0 };
	const clock = { now: T0 };
	const s = createExpiryScheduler({
		now: () => clock.now,
		fetchEndingBefore: async (horizon, skip, take) => {
			queries.sync++;
			return [...table.values()]
				.filter((r) => r.time && r.time <= horizon && !skip.includes(r.id))
				.sort((a, b) => a.time!.getTime() - b.time!.getTime())
				.slice(0, take);
		},
		fetchByIds: async (ids) => {
			queries.byId++;
			return ids.flatMap((id) => table.get(id) ?? []);
		},
		lift: async (a) => {
			await lift(a);
			lifted.push({ id: a.id, at: clock.now - T0 });
		},
		remove: async (ids) => {
			queries.remove++;
			for (const id of ids) if ((table.get(id)?.time?.getTime() ?? Infinity) <= clock.now) table.delete(id);
		},
		onError: () => {},
	});
	let nextSync = T0;
	/** Plays the real timers forward. */
	async function run(ms: number) {
		for (const end = clock.now + ms; clock.now < end; clock.now += TICK_MS) {
			if (clock.now >= nextSync) nextSync = await s.sync();
			await s.tick();
		}
	}
	function punish(r: ExpiredAction) {
		table.set(r.id, r);
		s.register(r.id, r.time!);
	}
	return { ...s, table, lifted, queries, clock, run, punish };
}

test('a 1 minute mute is lifted within one tick of ending', async () => {
	const h = harness();
	await h.run(MIN);
	h.punish(row(1, 2 * MIN));
	await h.run(2 * MIN);
	assert.strictEqual(h.lifted.length, 1);
	assert.ok(h.lifted[0].at >= 2 * MIN && h.lifted[0].at <= 2 * MIN + TICK_MS);
	assert.strictEqual(h.table.size, 0);
});

test('an idle bot makes two queries an hour and nothing else', async () => {
	const h = harness([row(1, 90 * 24 * 60 * MIN)]);
	await h.run(60 * MIN);
	assert.deepStrictEqual(h.queries, { sync: 2, byId: 0, remove: 0 });
});

test('punishments ending together share one read and one delete', async () => {
	const h = harness();
	await h.run(TICK_MS);
	for (let i = 1; i <= BATCH_SIZE; i++) h.punish(row(i, MIN));
	await h.run(2 * MIN);
	assert.strictEqual(h.table.size, 0);
	assert.deepStrictEqual(h.queries, { sync: 1, byId: 1, remove: 1 });
});

test('rows written before a restart are lifted on time', async () => {
	const h = harness([row(1, 10 * MIN)]);
	await h.run(11 * MIN);
	assert.strictEqual(h.lifted.length, 1);
	assert.ok(h.lifted[0].at <= 10 * MIN + SYNC_GRACE_MS + TICK_MS);
});

test('any duration is lifted on time, whichever side of a sync it falls', async () => {
	const h = harness();
	await h.run(7 * MIN);
	const ends = [29, 30, 31, 34, 35, 36, 37, 59, 60, 61, 65, 66, 67].map((m) => 7 * MIN + m * MIN);
	ends.forEach((e, i) => h.punish(row(i + 1, e)));
	await h.run(2 * SYNC_INTERVAL_MS + 20 * MIN);
	assert.strictEqual(h.lifted.length, ends.length);
	for (const { id, at } of h.lifted) assert.ok(at >= ends[id - 1] && at <= ends[id - 1] + SYNC_GRACE_MS + TICK_MS, `#${id}`);
});

test('a backlog larger than a page drains without waiting for the next interval', async () => {
	const h = harness(Array.from({ length: SYNC_PAGE * 2 + 1 }, (_, i) => row(i + 1, -MIN - i)));
	await h.run(60 * MIN);
	assert.strictEqual(h.table.size, 0);
	assert.ok(h.queries.sync <= 5, `${h.queries.sync} syncs`);
});

test('a full page of upcoming rows does not cause repeated syncs', async () => {
	const h = harness(Array.from({ length: SYNC_PAGE + 1 }, (_, i) => row(i + 1, 20 * MIN + i)));
	await h.run(15 * MIN);
	assert.strictEqual(h.queries.sync, 1);
	await h.run(40 * MIN);
	assert.strictEqual(h.table.size, 0);
});

test('a member unmuted by hand causes no Discord call', async () => {
	const h = harness();
	h.punish(row(1, MIN));
	h.table.delete(1);
	await h.run(3 * MIN);
	assert.strictEqual(h.lifted.length, 0);
	assert.strictEqual(h.queries.byId, 1);
});

test('a mute extended on the dashboard is lifted at its new time', async () => {
	const h = harness();
	h.punish(row(1, MIN));
	h.table.set(1, row(1, 5 * MIN));
	await h.run(6 * MIN);
	assert.strictEqual(h.lifted.length, 1);
	assert.ok(h.lifted[0].at >= 5 * MIN && h.lifted[0].at <= 5 * MIN + TICK_MS);
});

test('a transient failure keeps the row and is retried', async () => {
	let failures = 1;
	const h = harness([row(1)], async () => {
		if (failures-- > 0) throw Object.assign(new Error('502 Bad Gateway'), { code: 502 });
	});
	await h.run(MIN);
	assert.strictEqual(h.table.size, 1);
	await h.run(RETRY_AFTER_MS);
	assert.strictEqual(h.lifted.length, 1);
	assert.strictEqual(h.table.size, 0);
});

test('a permanent Discord error drops the row', async () => {
	const h = harness([row(1)], async () => {
		throw Object.assign(new Error('Unknown Member'), { code: 10007 });
	});
	await h.run(MIN);
	assert.strictEqual(h.table.size, 0);
});

test('a page of failing rows does not block newer ones', async () => {
	const h = harness(Array.from({ length: SYNC_PAGE + 1 }, (_, i) => row(i + 1, -10 * MIN + i)), async (a) => {
		if (a.id <= SYNC_PAGE) throw new Error('timeout');
	});
	await h.run(60 * MIN);
	assert.deepStrictEqual(h.lifted.map((l) => l.id), [SYNC_PAGE + 1]);
});

test('a member punished again while being lifted keeps the new row and end time', async () => {
	let again = true;
	const h: ReturnType<typeof harness> = harness([], async () => {
		if (again) h.punish(row(1, 10 * MIN));
		again = false;
	});
	h.punish(row(1, MIN));
	await h.run(2 * MIN);
	assert.strictEqual(h.table.size, 1);
	await h.run(9 * MIN);
	assert.strictEqual(h.table.size, 0);
	assert.ok(h.lifted[1].at <= 10 * MIN + TICK_MS);
});

test('only errors that can never succeed are permanent', () => {
	for (const code of [10004, 10007, 10026, 40032, 50001, 50013]) assert.ok(isPermanentDiscordError({ code }), String(code));
	for (const code of [401, 403, 404, 429, 500, 502, -1, undefined]) assert.ok(!isPermanentDiscordError({ code }), String(code));
	assert.ok(!isPermanentDiscordError(new Error('socket hang up')));
});

test('a busy bot still syncs only twice an hour', async () => {
	const h = harness(Array.from({ length: 3000 }, (_, i) => row(i + 1, i * 600)));
	await h.run(60 * MIN);
	assert.strictEqual(h.queries.sync, 2);
	assert.strictEqual(h.table.size, 0);
});

test('a fresh mute does not wait behind a backlog', async () => {
	const h = harness(Array.from({ length: 2000 }, (_, i) => row(i + 1, -MIN)));
	await h.run(MIN);
	h.punish(row(9999, 2 * MIN));
	await h.run(2 * MIN);
	assert.ok((h.lifted.find((l) => l.id === 9999)?.at ?? Infinity) <= 2 * MIN + TICK_MS);
});

test('a mute shortened on the dashboard is picked up by the next sync', async () => {
	const h = harness();
	await h.run(29 * MIN);
	h.punish(row(1, 60 * MIN));
	h.table.set(1, row(1, 32 * MIN));
	await h.run(5 * MIN);
	assert.strictEqual(h.lifted.length, 1);
});

test('an error that never clears is given up on, with ever longer waits', async () => {
	const tries: number[] = [];
	const h: ReturnType<typeof harness> = harness([row(1)], async () => {
		tries.push(h.clock.now);
		throw Object.assign(new Error('403'), { code: 403 });
	});
	await h.run(24 * 60 * MIN);
	assert.strictEqual(tries.length, MAX_ATTEMPTS);
	assert.ok(tries[MAX_ATTEMPTS - 1] - tries[0] > 6 * 60 * MIN, 'must outlast a Discord outage');
	assert.strictEqual(h.table.size, 0);
});
