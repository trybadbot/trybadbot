import test from 'node:test';
import assert from 'node:assert/strict';

import { analyzeTransfers, ScanTx } from '../handlers/scan_transfers';

const USER = '111111111111111111';
const NOW = Date.parse('2026-11-18T00:00:00Z');

const tx = (from: string, to: string, credits: number, time = '2026-01-01T00:00:00Z'): ScanTx => ({ from, to, credits, time });
const sendTo = (receivers: string[], credits: number) => receivers.map((to) => tx(USER, to, credits));
const receiveFrom = (senders: string[], credits: number) => senders.map((from) => tx(from, USER, credits));
const receivers = (n: number) => Array.from({ length: n }, (_, i) => String(1000 + i));
const accountCreatedAt = (iso: string) => String((BigInt(Date.parse(iso)) - 1420070400000n) << 22n);
const accountsCreatedFrom = (iso: string, n: number, gapMs: number) =>
	Array.from({ length: n }, (_, i) => accountCreatedAt(new Date(Date.parse(iso) + i * gapMs).toISOString()));

test('a receiver counts toward the 5M+ tiers from exactly 5,000,000', () => {
	assert.match(analyzeTransfers(sendTo(receivers(5), 5_000_000), [], NOW), /5 users received 5M\+/);
	assert.doesNotMatch(analyzeTransfers(sendTo(receivers(5), 4_999_999), [], NOW), /users received 5M\+/);
});

test('receivers of a few thousand credits fall through to the total-sent tiers', () => {
	const report = analyzeTransfers(sendTo(receivers(6), 10_000), [], NOW);

	assert.doesNotMatch(report, /users received 5M\+/);
	assert.match(report, /60,000 credits sent/);
});

test('a hub fed by accounts created minutes apart is flagged on both sides', () => {
	const alts = accountsCreatedFrom('2026-06-23T10:32:00Z', 3, 60_000);
	const others = [accountCreatedAt('2019-02-19T00:00:00Z'), accountCreatedAt('2024-12-18T00:00:00Z')];

	const report = analyzeTransfers(sendTo(receivers(12), 150_000_000), receiveFrom([...alts, ...others], 1_000_000_000), NOW);

	assert.match(report, /MEDIUM-HIGH\*\*\n↳ 12 users received 5M\+/);
	assert.match(report, /Incoming:\*\* 5 users sent 5M\+ \(5,000,000,000 credits total\)/);
	assert.match(report, /3 senders' accounts were created within 10 minutes of each other \(2026-06-23\)/);
	for (const id of alts) assert.ok(report.includes(`\`${id}\``), `lists ${id}`);
	for (const id of others) assert.ok(!report.includes(id), `does not list ${id}`);
	assert.doesNotMatch(report, /<@/, 'ids are not mentions, which would ping them');
});

test('senders created 9 minutes apart are a cluster, 11 minutes apart are not', () => {
	const near = [accountCreatedAt('2026-06-23T10:00:00Z'), accountCreatedAt('2026-06-23T10:09:00Z')];
	const far = [accountCreatedAt('2026-06-23T10:00:00Z'), accountCreatedAt('2026-06-23T10:11:00Z')];

	assert.match(analyzeTransfers([], receiveFrom(near, 1), NOW), /2 senders' accounts/);
	assert.doesNotMatch(analyzeTransfers([], receiveFrom(far, 1), NOW), /Possible alts/);
});

test('a large cluster is truncated so the reply stays under the 2000-character message limit', () => {
	const report = analyzeTransfers([], receiveFrom(accountsCreatedFrom('2026-06-23T10:00:00Z', 100, 1000), 5_000_000), NOW);

	assert.match(report, /100 senders' accounts/);
	assert.match(report, /\+90 more$/);
	assert.ok(report.length < 2000, `length ${report.length}`);
});

test('sender ids that are not snowflakes are skipped', () => {
	assert.doesNotThrow(() => analyzeTransfers([], receiveFrom(['abc', ''], 1), NOW));
});

test('an account with no transfers reports neither side as suspicious', () => {
	assert.equal(analyzeTransfers([], [], NOW), '**🧾 Suspicion Level:** No outgoing transfers.\n**📥 Incoming:** No 5M+ senders.');
});

test('self-transfers left by old staff balance edits are ignored', () => {
	const self = tx(USER, USER, 9_000_000_000);
	assert.equal(analyzeTransfers([self], [self], NOW), analyzeTransfers([], [], NOW));
});

test('five outgoing transfers in the last hour still flag timing', () => {
	const recent = new Date(NOW - 10 * 60 * 1000).toISOString();
	const report = analyzeTransfers(receivers(5).map((to) => tx(USER, to, 1, recent)), [], NOW);

	assert.match(report, /5 transfers in the last hour/);
});
