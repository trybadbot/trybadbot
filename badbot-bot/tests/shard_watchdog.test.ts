import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';

import {
	IN_FLIGHT_STATUSES,
	MAX_TERMINAL_RETRIES,
	RECONNECT_BACKOFF_BASE_MS,
	RECONNECT_BACKOFF_CAP_MS,
	TERMINAL_CLOSE_CODES,
	isTerminalClose,
	reconnectDelay,
	terminalAction,
	terminalRetryDelay,
	watchdogAction,
} from '../base/shard_watchdog';

const MAX_RECHECKS = 3;

test('READY is the only settled state, whatever the shard has been through', () => {
	assert.equal(watchdogAction('ready', 0, MAX_RECHECKS), 'settled');
	assert.equal(watchdogAction('ready', MAX_RECHECKS, MAX_RECHECKS), 'settled');

	for (const status of [...IN_FLIGHT_STATUSES, 'disconnected', 'resumed', 'anything else']) {
		assert.notEqual(watchdogAction(status, 0, MAX_RECHECKS), 'settled', status);
	}
});

test('a shard mid-handshake is looked at again, not killed, until its re-checks run out', () => {
	for (const status of IN_FLIGHT_STATUSES) {
		for (let rechecks = 0; rechecks < MAX_RECHECKS; rechecks++) {
			assert.equal(watchdogAction(status, rechecks, MAX_RECHECKS), 'recheck', `${status} after ${rechecks}`);
		}
		assert.equal(watchdogAction(status, MAX_RECHECKS, MAX_RECHECKS), 'restart', `${status} out of patience`);
	}
});

test('a shard that was never started is asked for again and never force-restarted', () => {
	for (const rechecks of [0, MAX_RECHECKS, MAX_RECHECKS + 10]) {
		assert.equal(watchdogAction('disconnected', rechecks, MAX_RECHECKS), 'rerequest');
	}
});

test('the restart delay stays between half and all of its ceiling and doubles until the cap', () => {
	for (let failures = 0; failures < 12; failures++) {
		const ceiling = Math.min(RECONNECT_BACKOFF_CAP_MS, RECONNECT_BACKOFF_BASE_MS * 2 ** failures);

		assert.equal(
			reconnectDelay(failures, () => 0),
			Math.round(ceiling / 2),
			`floor at ${failures}`,
		);
		assert.equal(
			reconnectDelay(failures, () => 1),
			ceiling,
			`ceiling at ${failures}`,
		);
	}

	assert.equal(
		reconnectDelay(0, () => 1),
		RECONNECT_BACKOFF_BASE_MS,
	);
	assert.equal(
		reconnectDelay(1, () => 1),
		RECONNECT_BACKOFF_BASE_MS * 2,
	);
});

test('the restart delay never exceeds its cap, however long a shard keeps failing', () => {
	for (const failures of [20, 100, 1000, Number.MAX_SAFE_INTEGER]) {
		const delay = reconnectDelay(failures, () => 1);
		assert.equal(delay, RECONNECT_BACKOFF_CAP_MS);
		assert.ok(Number.isFinite(delay));
	}
});

test('only the close codes after which Eris does not reconnect are terminal', () => {
	assert.deepEqual(TERMINAL_CLOSE_CODES, [4004, 4010, 4011, 4013, 4014]);

	for (const code of TERMINAL_CLOSE_CODES) assert.equal(isTerminalClose(code), true, String(code));

	// Transient closes — a reset connection, an expired session, a rate limit — must keep recovering.
	for (const code of [1000, 1006, 4000, 4003, 4007, 4008, 4009, '4004', undefined, null]) {
		assert.equal(isTerminalClose(code), false, String(code));
	}
});

test('an invalid token is never retried, and any other terminal close is retried once', () => {
	assert.equal(terminalAction(4004, 0), 'stop');

	for (const code of [4010, 4011, 4013, 4014]) {
		assert.equal(terminalAction(code, 0), 'retry', String(code));
		assert.equal(terminalAction(code, MAX_TERMINAL_RETRIES), 'stop', String(code));
	}
});

test('the retry after a terminal close comes 20 to 40 minutes later', () => {
	assert.equal(terminalRetryDelay(() => 0), 20 * 60 * 1000);
	assert.equal(terminalRetryDelay(() => 1), 40 * 60 * 1000);
});

test('the terminal codes are exactly the ones Eris refuses to reconnect after', () => {
	// Read from the fork itself, so a change in what Eris does with a close code fails here and not in production.
	const source = fs.readFileSync(path.join(path.dirname(require.resolve('eris')), 'lib/gateway/Shard.js'), 'utf8');
	const handler = source.slice(source.indexOf('_onWSClose('), source.indexOf('_onWSError('));
	const chunks = handler.split('else if(code === ').slice(1);
	const refused = chunks.filter((chunk) => chunk.includes('reconnect = false')).map((chunk) => Number(chunk.slice(0, 4)));

	assert.ok(chunks.length > 5, 'could not find the close codes in Eris');
	assert.deepEqual(refused, TERMINAL_CLOSE_CODES);
});

test('a negative failure count is treated as the first failure', () => {
	assert.equal(
		reconnectDelay(-5, () => 1),
		RECONNECT_BACKOFF_BASE_MS,
	);
});
