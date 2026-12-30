import test from 'node:test';
import assert from 'node:assert/strict';

import {
	COOLDOWN_BASE_MS,
	COOLDOWN_CAP_MS,
	COOLDOWN_RESET_MS,
	GrantRecord,
	afterGrant,
	cooldownMs,
	eligibleAt,
} from '../base/shard_cooldown';

const T0 = Date.UTC(2026, 9, 29, 12, 0, 0);

test('the first grant, and a retry straight after it, are free', () => {
	const first = afterGrant(undefined, T0);

	assert.deepEqual(first, { at: T0, streak: 0 });
	assert.equal(eligibleAt(first), T0);
	assert.equal(eligibleAt(undefined), 0);
});

test('repeated grants escalate from the base to the cap and no further', () => {
	assert.deepEqual(
		[0, 1, 2, 3, 4, 5, 6, 7, 20].map(cooldownMs),
		[0, 30_000, 60_000, 120_000, 240_000, 480_000, COOLDOWN_CAP_MS, COOLDOWN_CAP_MS, COOLDOWN_CAP_MS],
	);
	assert.equal(cooldownMs(1), COOLDOWN_BASE_MS);
});

test('a streak builds only while the grants keep coming inside the reset window', () => {
	let record = afterGrant(undefined, T0);
	record = afterGrant(record, T0 + 60_000);
	record = afterGrant(record, T0 + 120_000);

	assert.equal(record.streak, 2);
	assert.equal(eligibleAt(record), T0 + 120_000 + cooldownMs(2));
	assert.equal(afterGrant(record, record.at + COOLDOWN_RESET_MS - 1).streak, 3);
	assert.equal(afterGrant(record, record.at + COOLDOWN_RESET_MS).streak, 0, 'a shard left alone for the window starts over');
});

test('a shard that is rejected every time and asks again at once is granted a bounded number of times a day', () => {
	let record: GrantRecord | undefined;
	let granted = 0;

	for (let now = T0; now < T0 + 24 * 60 * 60 * 1000; now += 1000) {
		if (now >= eligibleAt(record)) {
			record = afterGrant(record, now);
			granted++;
		}
	}

	// Without the cooldown this is one a second, or about 2,500 at Eris' own 34 second cadence.
	assert.ok(granted <= 160, `${granted} grants in a day`);
	assert.ok(granted >= 100, `${granted} grants in a day: the shard must still be tried`);
});
