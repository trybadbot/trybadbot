import test from 'node:test';
import assert from 'node:assert/strict';

import {
	DEFAULT_FULL_RESTARTS,
	IdentifyBudget,
	LedgerStore,
	identifyBudgetLevel,
	resolveIdentifyLimit,
} from '../base/identify_budget';

class FakeStore implements LedgerStore {
	counts = new Map<string, number>();
	ttls = new Map<string, number>();

	async incrby(key: string, amount: number) {
		this.counts.set(key, (this.counts.get(key) ?? 0) + amount);
	}

	async expire(key: string, seconds: number) {
		this.ttls.set(key, seconds);
	}

	async mget(keys: string[]) {
		return keys.map((key) => (this.counts.has(key) ? String(this.counts.get(key)) : null));
	}
}

const HOUR = 60 * 60 * 1000;
const DAY0 = Date.UTC(2026, 9, 28, 12, 0, 0);

test('grants are counted across the window and nothing is left over after it', async () => {
	let now = DAY0 + 59 * 60 * 1000 + 59 * 1000;
	const budget = new IdentifyBudget(new FakeStore(), 1000, () => now);

	await budget.record(10);
	assert.equal(await budget.used(), 10);

	now += 24 * HOUR;
	assert.equal(
		await budget.used(),
		10,
		"still inside the window exactly 24h later: it is never shorter than Discord's",
	);

	now += 2 * 1000;
	assert.equal(await budget.used(), 0, 'gone once its hourly bucket leaves the window');
});

test('grants made in different hours add up', async () => {
	let now = DAY0;
	const budget = new IdentifyBudget(new FakeStore(), 1000, () => now);

	for (let hour = 0; hour < 5; hour++) {
		await budget.record(100);
		now += HOUR;
	}

	assert.equal(await budget.used(), 500);
	assert.equal(await budget.room(), 500);
});

test('room never goes below zero, even when the ledger is over the limit', async () => {
	const budget = new IdentifyBudget(new FakeStore(), 50, () => DAY0);

	await budget.record(80);

	assert.equal(await budget.room(), 0);
});

test('the ledger outlives the process that wrote it', async () => {
	const store = new FakeStore();

	await new IdentifyBudget(store, 1000, () => DAY0).record(321);

	assert.equal(await new IdentifyBudget(store, 1000, () => DAY0).used(), 321);
});

test('every counter expires on its own after the window has passed', async () => {
	const store = new FakeStore();

	await new IdentifyBudget(store, 1000, () => DAY0).record(1);

	assert.ok(store.ttls.size > 0, 'a counter was written without ever being given an expiry');
	for (const ttl of store.ttls.values()) assert.ok(ttl >= 25 * 60 * 60);
});

test('a counter Redis returns as something other than a number counts as zero', async () => {
	const store = new FakeStore();
	const budget = new IdentifyBudget(store, 1000, () => DAY0);
	await budget.record(5);
	store.counts.set(`gateway:identify:grants:${Math.floor(DAY0 / HOUR) - 1}`, Number.NaN);

	assert.equal(await budget.used(), 5);
});

test('the limit comes from the environment when it is a positive integer', () => {
	assert.deepEqual(resolveIdentifyLimit('50000', 9000), { limit: 50000, source: 'env' });
});

test('an unset limit falls back to a few full restarts of the fleet, never to no limit', () => {
	for (const raw of [undefined, '', '   ']) {
		assert.deepEqual(resolveIdentifyLimit(raw, 9000), { limit: 9000 * DEFAULT_FULL_RESTARTS, source: 'derived' });
	}
});

test('an unusable limit falls back to the derived one and says so', () => {
	for (const raw of ['abc', '-5', '0', '1.5', '12k']) {
		const resolved = resolveIdentifyLimit(raw, 100);

		assert.equal(resolved.limit, 100 * DEFAULT_FULL_RESTARTS, raw);
		assert.equal(resolved.source, 'derived', raw);
		assert.match(resolved.warning ?? '', /GATEWAY_IDENTIFY_LIMIT_24H/, raw);
	}
});

test('the budget warns at 80% and is exhausted at the limit', () => {
	assert.equal(identifyBudgetLevel(0, 1000), 'ok');
	assert.equal(identifyBudgetLevel(799, 1000), 'ok');
	assert.equal(identifyBudgetLevel(800, 1000), 'warn');
	assert.equal(identifyBudgetLevel(999, 1000), 'warn');
	assert.equal(identifyBudgetLevel(1000, 1000), 'exhausted');
	assert.equal(identifyBudgetLevel(5000, 1000), 'exhausted');
});
