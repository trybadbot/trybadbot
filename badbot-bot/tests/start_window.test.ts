import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_START_LEASE_MS, StartLease, StartWindow, parseStartWindow } from '../base/start_window';

const T0 = Date.UTC(2026, 9, 29, 23, 0, 0);
const lease = (shardId: number, serverId: number, clusterId: number, grantedAt = T0): StartLease => ({ shardId, serverId, clusterId, grantedAt });

test('a grant holds a slot on its server and its process until it is settled', () => {
	const window = new StartWindow();
	window.admit(lease(0, 1, 10));
	window.admit(lease(16, 1, 11));
	window.admit(lease(960, 2, 70));

	assert.equal(window.inFlight(1), 2);
	assert.equal(window.inFlight(2), 1);
	assert.equal(window.inFlight(3), 0);
	assert.ok(window.processBusy(10));
	assert.ok(!window.processBusy(12));

	assert.deepEqual(window.settle(0), lease(0, 1, 10));
	assert.equal(window.inFlight(1), 1);
	assert.ok(!window.processBusy(10), 'the process may start its next shard');
	assert.equal(window.size, 2);
});

test('settling a shard the window does not hold changes nothing, however often it happens', () => {
	const window = new StartWindow();
	window.admit(lease(5, 1, 3));

	assert.equal(window.settle(6), undefined, 'a resume, or a start granted before the sharder restarted');
	assert.ok(window.settle(5));
	assert.equal(window.settle(5), undefined, 'a second READY report for the same start');
	assert.equal(window.inFlight(1), 0);
	assert.ok(!window.processBusy(3));
	assert.equal(window.size, 0);
});

test('granting a shard again replaces its slot instead of taking a second one', () => {
	const window = new StartWindow();
	window.admit(lease(7, 1, 2, T0));
	window.admit(lease(7, 1, 2, T0 + 1000));

	assert.equal(window.inFlight(1), 1);
	assert.equal(window.size, 1);
	assert.equal(window.settle(7)?.grantedAt, T0 + 1000);
	assert.ok(!window.processBusy(2));
});

test('a grant that never reports READY frees its slot when the lease runs out, and not a moment before', () => {
	const window = new StartWindow(60_000);
	window.admit(lease(0, 1, 0, T0));
	window.admit(lease(1, 1, 1, T0 + 30_000));

	assert.deepEqual(window.expire(T0 + 59_999), []);
	assert.deepEqual(window.expire(T0 + 60_000).map((expired) => expired.shardId), [0]);
	assert.equal(window.inFlight(1), 1);
	assert.ok(!window.processBusy(0));
	assert.deepEqual(window.expire(T0 + 90_000).map((expired) => expired.shardId), [1]);
	assert.equal(window.size, 0);
	assert.equal(new StartWindow().leaseMs, DEFAULT_START_LEASE_MS);
});

test('a live window override is taken only when it is a positive integer', () => {
	assert.equal(parseStartWindow('12'), 12);
	assert.equal(parseStartWindow(' 3 '), 3);
	for (const raw of [null, undefined, '', '  ', '0', '-2', '1.5', 'abc', '1e400']) {
		assert.equal(parseStartWindow(raw), undefined, String(raw));
	}
});
