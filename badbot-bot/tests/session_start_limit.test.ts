import test from 'node:test';
import assert from 'node:assert/strict';

import {
	IDENTIFY_RESERVE_RATIO,
	MIN_IDENTIFY_RESERVE,
	SESSION_START_MAX_AGE_MS,
	decodeSessionStartReport,
	formatDuration,
	identifyReserve,
	readSessionStartLimit,
	sessionStartRoom,
} from '../base/session_start_limit';

const T0 = Date.UTC(2026, 9, 29, 23, 0, 0);
const limit = { total: 50_000, remaining: 41_234, reset_after: 3_600_000, max_concurrency: 64 };
const body = { url: 'wss://gateway.discord.gg', shards: 5760, session_start_limit: limit };

test('the report is read from a GET /gateway/bot body and survives the round trip through Redis', () => {
	const report = readSessionStartLimit(body, T0);

	assert.deepEqual(report, { total: 50_000, remaining: 41_234, resetAfter: 3_600_000, maxConcurrency: 64, at: T0 });
	assert.deepEqual(decodeSessionStartReport(JSON.stringify(report)), report);
});

test('anything short of a complete report is refused rather than read as room', () => {
	const broken = [
		null,
		undefined,
		{},
		{ session_start_limit: null },
		{ session_start_limit: { total: 1000 } },
		{ session_start_limit: { ...limit, remaining: '41234' } },
		{ session_start_limit: { ...limit, remaining: -1 } },
		{ session_start_limit: { ...limit, remaining: Number.NaN } },
		{ session_start_limit: { ...limit, max_concurrency: 0 } },
	];
	for (const candidate of broken) assert.equal(readSessionStartLimit(candidate, T0), undefined, JSON.stringify(candidate));

	const stored = JSON.stringify(readSessionStartLimit(body, T0));
	for (const raw of [null, undefined, '', 'not json', 'null', '{}', stored.replace(/"at":\d+/, '"at":"now"')]) {
		assert.equal(decodeSessionStartReport(raw), undefined, String(raw));
	}
});

test('without a report, or with one too old to describe the token the bots hold, nothing may be granted', () => {
	const report = readSessionStartLimit(body, T0)!;

	assert.deepEqual(sessionStartRoom(undefined, T0, 0, 0).room, 0);
	assert.equal(sessionStartRoom(undefined, T0, 0, 0).hold?.kind, 'unreported');
	assert.equal(sessionStartRoom(report, T0 + SESSION_START_MAX_AGE_MS, 0, 0).hold, undefined);
	assert.equal(sessionStartRoom(report, T0 + SESSION_START_MAX_AGE_MS + 1, 0, 0).hold?.kind, 'stale');
	assert.equal(sessionStartRoom(report, T0 - SESSION_START_MAX_AGE_MS - 1, 0, 0).hold?.kind, 'stale', 'nor one stamped by a clock far ahead');
});

test('the room is what Discord has left, less the reserve and the grants its count cannot include yet', () => {
	const report = readSessionStartLimit(body, T0)!;

	assert.deepEqual(sessionStartRoom(report, T0, 234, 1000), { room: 40_000 });
	assert.deepEqual(sessionStartRoom(report, T0, 0, 0), { room: 41_234 });

	const spent = sessionStartRoom(report, T0 + 60_000, 40_235, 1000);
	assert.equal(spent.room, 0, 'never negative');
	assert.equal(spent.hold?.kind, 'spent');
	assert.match(spent.hold!.reason, /resets in 59m/);
});

test('the reserve is the configured one, or a share of the total that never drops below the floor', () => {
	assert.equal(identifyReserve(50_000), Math.ceil(50_000 * IDENTIFY_RESERVE_RATIO));
	assert.equal(identifyReserve(1000), MIN_IDENTIFY_RESERVE);
	assert.equal(identifyReserve(50_000, 250), 250);
	assert.equal(identifyReserve(50_000, 0), 0, 'an explicit zero is honoured');
});

test('durations read in hours and minutes, rounded up', () => {
	assert.deepEqual([0, 1, 59 * 60_000, 3_600_000, 3_600_001, 25 * 3_600_000, -5].map(formatDuration), ['0m', '1m', '59m', '1h 0m', '1h 1m', '25h 0m', '0m']);
});
