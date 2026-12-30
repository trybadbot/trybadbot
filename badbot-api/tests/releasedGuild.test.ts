import { test } from 'node:test';
import assert from 'node:assert';
import { resetReleasedGuild, ReleasedGuildDeps } from '../_utils/releasedGuild';

/**
 * Releasing a Premium row nulls `serverid`, and the lapsed bot is stopped rather than made to leave,
 * so its guildDelete never resets `guild.botnumber`. Left behind, that value refuses every later Prime
 * invite into the guild. The release must hand the guild back to the public bot — but only while the
 * released bot is still the one recorded as serving it.
 */

const GUILD = '928015663874850887';

function fakes(rows: Record<string, number>) {
	const unlinked: string[] = [];
	const deps: ReleasedGuildDeps = {
		guild: {
			updateMany: async ({ where, data }) => {
				if (rows[where.id] !== where.botnumber) return { count: 0 };
				rows[where.id] = data.botnumber;
				return { count: 1 };
			},
		},
		unlink: async (key) => {
			unlinked.push(key);
		},
	};
	return { deps, rows, unlinked };
}

test('the guild the released bot served goes back to the public bot and its cache is dropped', async () => {
	const { deps, rows, unlinked } = fakes({ [GUILD]: 17 });
	assert.strictEqual(await resetReleasedGuild(deps, 17, GUILD), true);
	assert.strictEqual(rows[GUILD], 1);
	assert.deepStrictEqual(unlinked, [`guild_${GUILD}`]);
});

test('a guild already served by another bot is left alone', async () => {
	const { deps, rows, unlinked } = fakes({ [GUILD]: 2 });
	assert.strictEqual(await resetReleasedGuild(deps, 17, GUILD), false);
	assert.strictEqual(rows[GUILD], 2);
	assert.deepStrictEqual(unlinked, []);
});

test('an unbound row touches nothing', async () => {
	const { deps, unlinked } = fakes({ [GUILD]: 17 });
	assert.strictEqual(await resetReleasedGuild(deps, 17, null), false);
	assert.deepStrictEqual(unlinked, []);
});

test('the public and Prime bots are never treated as released subscriptions', async () => {
	const { deps, rows } = fakes({ [GUILD]: 2 });
	assert.strictEqual(await resetReleasedGuild(deps, 2, GUILD), false);
	assert.strictEqual(rows[GUILD], 2);
});
