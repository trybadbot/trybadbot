import { test } from 'node:test';
import assert from 'node:assert';
import { claimBoundGuild, resetReleasedGuild, ReleasedGuildDeps } from '../base/released_guild';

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

// A subscriber who renews inside the grace window resumes the same bot, which never left the guild,
// so no guildCreate runs. ready() must take the guild back, or the bot ignores every message.
function claimFakes(rows: Record<string, number>) {
	const unlinked: string[] = [];
	const deps: ReleasedGuildDeps = {
		guild: {
			updateMany: async ({ where, data }) => {
				const cond = where.botnumber as { not: number };
				if (!(where.id in rows) || rows[where.id] === cond.not) return { count: 0 };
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

test('a resumed bot takes back the guild it is bound to', async () => {
	const { deps, rows, unlinked } = claimFakes({ [GUILD]: 1 });
	assert.strictEqual(await claimBoundGuild(deps, 17, GUILD), true);
	assert.strictEqual(rows[GUILD], 17);
	assert.deepStrictEqual(unlinked, [`guild_${GUILD}`]);
});

test('claiming a guild the bot already serves writes nothing', async () => {
	const { deps, unlinked } = claimFakes({ [GUILD]: 17 });
	assert.strictEqual(await claimBoundGuild(deps, 17, GUILD), false);
	assert.deepStrictEqual(unlinked, []);
});

test('the public and Prime bots never claim through this path', async () => {
	const { deps, rows } = claimFakes({ [GUILD]: 1 });
	assert.strictEqual(await claimBoundGuild(deps, 2, GUILD), false);
	assert.strictEqual(rows[GUILD], 1);
});
