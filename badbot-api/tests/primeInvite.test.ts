import { test } from "node:test";
import assert from "node:assert";
import { resolvePrimeInvite, PrimeInviteDeps } from "../_utils/primeInvite";

/**
 * The Tier 2 refusal on the Prime invite callback. `guild.botnumber` is not reset when a Premium
 * subscription lapses, is released or moves server, so a stale value > 2 must not block an invite
 * on its own: only a live Premium row bound to the guild does.
 */

const GUILD = "928015663874850887";
const SUB = "ac99353a-5116-405e-803d-24fa8d26c3ca";

function deps(opts: { botnumber?: number | null; liveTier2?: boolean }) {
  const calls = { exchange: 0, claim: 0, mark: 0, tier2: 0 };
  const d: PrimeInviteDeps = {
    getGuildSettings: async () => (opts.botnumber === undefined ? null : { botnumber: opts.botnumber }),
    hasLiveTier2: async () => {
      calls.tier2++;
      return Boolean(opts.liveTier2);
    },
    exchangeCode: async () => {
      calls.exchange++;
      return { guildId: GUILD };
    },
    isBoundTo: async () => false,
    claimSubscription: async () => {
      calls.claim++;
      return 1;
    },
    markGuildPrime: async () => {
      calls.mark++;
    },
    logger: { info() {}, warn() {} },
  };
  return { d, calls };
}

const query = { guild_id: GUILD, state: SUB, code: "abc" };

test("stale botnumber > 2 with no live Tier 2 row does not block the invite", async () => {
  const { d, calls } = deps({ botnumber: 17, liveTier2: false });
  const outcome = await resolvePrimeInvite(d, query);
  assert.deepStrictEqual(outcome, { ok: true, guildId: GUILD });
  assert.strictEqual(calls.claim, 1);
  assert.strictEqual(calls.mark, 1);
});

test("botnumber > 2 with a live Tier 2 row bound to the guild is refused before the code is redeemed", async () => {
  const { d, calls } = deps({ botnumber: 17, liveTier2: true });
  const outcome = await resolvePrimeInvite(d, query);
  assert.deepStrictEqual(outcome, { ok: false, reason: "tier2_linked" });
  assert.strictEqual(calls.exchange, 0);
  assert.strictEqual(calls.claim, 0);
});

test("free guild binds normally without consulting the Tier 2 table", async () => {
  const { d, calls } = deps({ botnumber: 1, liveTier2: false });
  assert.deepStrictEqual(await resolvePrimeInvite(d, query), { ok: true, guildId: GUILD });
  assert.strictEqual(calls.tier2, 0);
});

test("unknown guild row binds normally", async () => {
  const { d } = deps({ liveTier2: false });
  assert.deepStrictEqual(await resolvePrimeInvite(d, query), { ok: true, guildId: GUILD });
});
