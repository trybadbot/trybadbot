import test from 'node:test';
import assert from 'node:assert/strict';

import { MAX_CREDITS, grossForNet, netForGross, parseTransferAmount } from '../handlers/utility/credits_amount';

const ok = (value: number) => ({ ok: true, value });
const outOfRange = { ok: false, reason: 'out_of_range' };

test('the ceiling is the largest exact Number, not the old int4 maximum', () => {
	assert.equal(MAX_CREDITS, Number.MAX_SAFE_INTEGER);
	assert.deepEqual(parseTransferAmount('2147483648'), ok(2_147_483_648));
	assert.deepEqual(parseTransferAmount('5b'), ok(5_000_000_000));
	assert.deepEqual(parseTransferAmount('9007199254740991'), ok(MAX_CREDITS));
	assert.deepEqual(parseTransferAmount('9007199254740k'), ok(9_007_199_254_740_000));
});

test('amounts past the ceiling are refused, including ones Number would round into range', () => {
	// 2^53, then 2^53 + 1, which Number reads as 2^53.
	assert.deepEqual(parseTransferAmount('9007199254740992'), outOfRange);
	assert.deepEqual(parseTransferAmount('9007199254740993'), outOfRange);
	assert.deepEqual(parseTransferAmount('9007199254741k'), outOfRange);
	assert.deepEqual(parseTransferAmount('9999999999b'), outOfRange);
	assert.deepEqual(parseTransferAmount('1'.repeat(21)), outOfRange);
	assert.deepEqual(parseTransferAmount('0'), outOfRange);
	assert.deepEqual(parseTransferAmount('١٠٠'), { ok: false, reason: 'not_ascii' });
});

test('netForGross is floor(95%) exactly, at least 1', () => {
	assert.equal(netForGross(1), 1);
	assert.equal(netForGross(2), 1);
	assert.equal(netForGross(20), 19);
	assert.equal(netForGross(100), 95);
	// `Math.floor(gross - gross * 0.05)` gives 8_556_839_292_003_940 here: one credit too many.
	assert.equal(netForGross(9_007_199_254_740_989), 8_556_839_292_003_939);
	assert.equal(netForGross(MAX_CREDITS), 8_556_839_292_003_941);
});

test('grossForNet is the smallest charge that delivers exactly net', () => {
	const large = [2_147_483_647, 2_147_483_648, 5_000_000_000, 8_556_839_292_003_941];
	for (const net of [...Array.from({ length: 3000 }, (_, i) => i + 1), ...large]) {
		const gross = grossForNet(net);
		assert.equal(netForGross(gross), net, `net ${net}`);
		if (gross > 1) assert.ok(netForGross(gross - 1) < net, `net ${net} is reachable for less than ${gross}`);
	}
});

test('grossForNet terminates past the ceiling, where the caller refuses the transfer', () => {
	// The old version stepped `gross++` from a float estimate, and above 2^53 that stops changing the number.
	assert.ok(grossForNet(MAX_CREDITS) > MAX_CREDITS);
});
