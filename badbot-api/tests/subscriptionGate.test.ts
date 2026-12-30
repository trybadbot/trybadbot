import { test } from "node:test";
import assert from "node:assert";
import { createSubscriptionGate } from "../_utils/subscriptionGate";

/**
 * The legacy dashboard gate: a guild passes only with a Premium row bound to it (`serverid`) or a
 * Prime row bound to it (`guild`) whose `end` is still in the future.
 */

const GUILD = "123456789012345678";
const OTHER = "223456789012345678";
const NOW = new Date(Date.UTC(2026, 11, 8, 12, 0, 0));
const DAY = 24 * 60 * 60 * 1000;

interface PremiumRow { n: number; serverid: string | null; end: Date | null }
interface PrimeRow { id: string; guild: string | null; end: Date }

function matches(row: any, column: string, where: any) {
  return row[column] === where[column] && row.end instanceof Date && row.end > where.end.gt;
}

function fakes(premium: PremiumRow[] = [], prime: PrimeRow[] = []) {
  const cache = new Map<string, string>();
  const calls = { premium: 0, prime: 0 };
  const state = { dbFails: false, redisFails: false };
  const prisma: any = {
    premium: {
      findFirst: async ({ where }: any) => {
        calls.premium++;
        if (state.dbFails) throw new Error("db down");
        return premium.find((r) => matches(r, "serverid", where)) ?? null;
      },
    },
    prime: {
      findFirst: async ({ where }: any) => {
        calls.prime++;
        if (state.dbFails) throw new Error("db down");
        return prime.find((r) => matches(r, "guild", where)) ?? null;
      },
    },
  };
  const redis: any = {
    get: async (k: string) => {
      if (state.redisFails) throw new Error("redis down");
      return cache.get(k) ?? null;
    },
    set: async (k: string, v: string) => {
      if (state.redisFails) throw new Error("redis down");
      cache.set(k, v);
      return "OK";
    },
  };
  const gate = createSubscriptionGate({ prisma, redis, now: () => NOW });
  return { gate, cache, calls, state };
}

test("free guild (no rows) is locked", async () => {
  const { gate } = fakes();
  assert.strictEqual(await gate(GUILD), false);
});

test("active Premium bound to the guild passes", async () => {
  const { gate } = fakes([{ n: 7, serverid: GUILD, end: new Date(NOW.getTime() + DAY) }]);
  assert.strictEqual(await gate(GUILD), true);
});

test("active Prime bound to the guild passes", async () => {
  const { gate } = fakes([], [{ id: "p1", guild: GUILD, end: new Date(NOW.getTime() + DAY) }]);
  assert.strictEqual(await gate(GUILD), true);
});

test("expired Premium and expired Prime are locked", async () => {
  const { gate } = fakes(
    [{ n: 7, serverid: GUILD, end: new Date(NOW.getTime() - 1) }],
    [{ id: "p1", guild: GUILD, end: new Date(NOW.getTime() - DAY) }]
  );
  assert.strictEqual(await gate(GUILD), false);
});

test("Premium with end null (released row) is locked", async () => {
  const { gate } = fakes([{ n: 7, serverid: GUILD, end: null }]);
  assert.strictEqual(await gate(GUILD), false);
});

test("an expired row does not hide an active one for the same guild", async () => {
  const { gate } = fakes(
    [
      { n: 7, serverid: GUILD, end: new Date(NOW.getTime() - DAY) },
      { n: 9, serverid: GUILD, end: new Date(NOW.getTime() + DAY) },
    ]
  );
  assert.strictEqual(await gate(GUILD), true);
});

test("a subscription bound to another guild does not unlock this one", async () => {
  const { gate } = fakes(
    [{ n: 7, serverid: OTHER, end: new Date(NOW.getTime() + DAY) }],
    [{ id: "p1", guild: OTHER, end: new Date(NOW.getTime() + DAY) }]
  );
  assert.strictEqual(await gate(GUILD), false);
});

test("non-snowflake ids are locked without touching the database", async () => {
  const { gate, calls } = fakes();
  assert.strictEqual(await gate("../../etc"), false);
  assert.strictEqual(await gate(""), false);
  assert.deepStrictEqual(calls, { premium: 0, prime: 0 });
});

test("only a positive answer is cached", async () => {
  const { gate, cache, calls } = fakes([{ n: 7, serverid: GUILD, end: new Date(NOW.getTime() + DAY) }]);
  assert.strictEqual(await gate(OTHER), false);
  assert.strictEqual(cache.size, 0);
  assert.strictEqual(await gate(GUILD), true);
  assert.strictEqual(cache.size, 1);
  const before = calls.premium;
  assert.strictEqual(await gate(GUILD), true);
  assert.strictEqual(calls.premium, before, "second positive check is served from cache");
});

test("a database failure throws instead of answering 'locked'", async () => {
  const { gate, state } = fakes();
  state.dbFails = true;
  await assert.rejects(() => gate(GUILD), /db down/);
});

test("a Redis failure falls through to the database", async () => {
  const { gate, state } = fakes([], [{ id: "p1", guild: GUILD, end: new Date(NOW.getTime() + DAY) }]);
  state.redisFails = true;
  assert.strictEqual(await gate(GUILD), true);
});
