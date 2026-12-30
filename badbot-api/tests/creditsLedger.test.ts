import { test } from "node:test";
import assert from "node:assert";
import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import { FakePrisma } from "./fakes/fakePrisma";
import { MAX_CREDITS } from "../validations/creditsApi";
import {
  applyCreditMutation,
  applyCreditTransfer,
  splitTransfer,
  TransferOutcome,
  composeReason,
  CreditOperation,
  LEDGER_SYSTEM_ACCOUNT,
  ledgerIdFor,
  MutationOutcome,
  parseReason,
  planBalance,
  readBalance,
} from "../_utils/creditsLedger";

const USER = "123456789012345678";
const OTHER_USER = "223456789012345678";

const asPrisma = (db: FakePrisma) => db as unknown as PrismaClient;

function world(credits = 1000, blacklist = 0) {
  const db = new FakePrisma();
  db.users.set(USER, { id: USER, credits, blacklist });
  return db;
}

let keySeq = 0;
const freshKey = () => `test-key-${String(++keySeq).padStart(8, "0")}`;

function mutate(db: FakePrisma, operation: CreditOperation, userId = USER) {
  return applyCreditMutation(asPrisma(db), { userId, operation });
}

function applied(outcome: MutationOutcome) {
  assert.strictEqual(outcome.status, "applied", JSON.stringify(outcome));
  return outcome as Extract<MutationOutcome, { status: "applied" }>;
}

const onlyLedgerRow = (db: FakePrisma) => {
  assert.strictEqual(db.ledger.size, 1);
  const [row] = [...db.ledger.values()];
  return { from: row.from, to: row.to, credits: row.credits, balance: row.balance, to_balance: row.to_balance, tax: row.tax, reason: row.reason };
};

test("ledgerIdFor is a stable version-8 uuid, distinct per integration, per user and per key", () => {
  const id = ledgerIdFor("arena", USER, "abc12345");
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.strictEqual(ledgerIdFor("arena", USER, "abc12345"), id);
  assert.notStrictEqual(ledgerIdFor("shop", USER, "abc12345"), id);
  assert.notStrictEqual(ledgerIdFor("arena", OTHER_USER, "abc12345"), id);
  assert.notStrictEqual(ledgerIdFor("arena", USER, "abc12346"), id);
});

test("reasons name the operation and the integration, and round-trip through the stored text", () => {
  assert.strictEqual(composeReason("add", "arena", "Tournament prize"), "Credits API (add, arena): Tournament prize");
  assert.strictEqual(composeReason("reset", "shop", null), "Credits API (reset, shop)");
  assert.deepStrictEqual(parseReason("Credits API (deduct, arena): Entry: fee"), {
    operation: "deduct",
    integration: "arena",
    reason: "Entry: fee",
  });
  assert.deepStrictEqual(parseReason("Credits API (set, shop)"), { operation: "set", integration: "shop", reason: null });
  assert.strictEqual(parseReason("Daily claimed"), null);
  assert.strictEqual(parseReason("Credits API (add)"), null);
  assert.strictEqual(parseReason(null), null);
});

test("planBalance enforces the floor, the int4 ceiling and the expected balance", () => {
  assert.deepStrictEqual(planBalance({ kind: "add", amount: 5 }, 10), { status: "ok", after: 15 });
  assert.deepStrictEqual(planBalance({ kind: "add", amount: MAX_CREDITS }, 0), { status: "ok", after: MAX_CREDITS });
  assert.deepStrictEqual(planBalance({ kind: "add", amount: 1 }, MAX_CREDITS), { status: "limit" });
  assert.deepStrictEqual(planBalance({ kind: "deduct", amount: 10 }, 10), { status: "ok", after: 0 });
  assert.deepStrictEqual(planBalance({ kind: "deduct", amount: 11 }, 10), { status: "insufficient" });
  assert.deepStrictEqual(planBalance({ kind: "set", credits: 7, expected: 10 }, 10), { status: "ok", after: 7 });
  assert.deepStrictEqual(planBalance({ kind: "set", credits: 7, expected: 9 }, 10), { status: "conflict" });
  assert.deepStrictEqual(planBalance({ kind: "reset", expected: 10 }, 10), { status: "ok", after: 0 });
  assert.deepStrictEqual(planBalance({ kind: "reset", expected: 0 }, 10), { status: "conflict" });
});

test("every change bounds its wait for the balance lock before taking it", async () => {
  const db = world(1000);
  await mutate(db, { kind: "add", amount: 1 });
  assert.deepStrictEqual(db.statements.slice(0, 2), [
    "SET LOCAL lock_timeout = '3s'",
    "SELECT credits, blacklist FROM users WHERE id = ? FOR UPDATE",
  ]);
});

test("a lock that cannot be taken in time fails the change and leaves the balance alone", async () => {
  const db = world(1000);
  db.lockTimeout = true;
  await assert.rejects(
    mutate(db, { kind: "add", amount: 5 }),
    (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2010",
  );
  assert.deepStrictEqual([db.users.get(USER)!.credits, db.ledger.size], [1000, 0]);
});

test("add credits the balance and writes no ledger row", async () => {
  const db = world(1000);
  const outcome = applied(await mutate(db, { kind: "add", amount: 500 }));

  assert.deepStrictEqual(outcome, { status: "applied", credits: 1500, change: 500 });
  assert.strictEqual(db.users.get(USER)!.credits, 1500);
  assert.strictEqual(db.ledger.size, 0);
  assert.strictEqual(LEDGER_SYSTEM_ACCOUNT, "282859044593598464");
});

test("deduct debits the balance and writes no ledger row", async () => {
  const db = world(1000);
  assert.deepStrictEqual(applied(await mutate(db, { kind: "deduct", amount: 300 })), { status: "applied", credits: 700, change: -300 });
  assert.strictEqual(db.users.get(USER)!.credits, 700);
  assert.strictEqual(db.ledger.size, 0);
});

test("a deduct beyond the balance changes nothing and reports the balance", async () => {
  const db = world(1000);
  assert.deepStrictEqual(await mutate(db, { kind: "deduct", amount: 1001 }), { status: "insufficient", credits: 1000 });
  assert.strictEqual(db.users.get(USER)!.credits, 1000);
  assert.strictEqual(db.ledger.size, 0);
});

test("an add beyond the int4 ceiling changes nothing", async () => {
  const db = world(MAX_CREDITS - 5);
  assert.deepStrictEqual(await mutate(db, { kind: "add", amount: 6 }), { status: "limit", credits: MAX_CREDITS - 5 });
  assert.strictEqual(db.users.get(USER)!.credits, MAX_CREDITS - 5);
});

test("set moves the balance only from the expected value and writes no ledger row", async () => {
  const db = world(1000);
  assert.deepStrictEqual(await mutate(db, { kind: "set", credits: 400, expected: 999 }), { status: "conflict", credits: 1000 });
  assert.strictEqual(db.users.get(USER)!.credits, 1000);

  assert.deepStrictEqual(applied(await mutate(db, { kind: "set", credits: 400, expected: 1000 })), { status: "applied", credits: 400, change: -600 });
  assert.deepStrictEqual(applied(await mutate(db, { kind: "set", credits: 1500, expected: 400 })), { status: "applied", credits: 1500, change: 1100 });
  assert.strictEqual(db.ledger.size, 0);
});

test("reset empties the balance from the expected value and writes no ledger row", async () => {
  const db = world(1000);
  assert.deepStrictEqual(await mutate(db, { kind: "reset", expected: 999 }), { status: "conflict", credits: 1000 });
  assert.deepStrictEqual(applied(await mutate(db, { kind: "reset", expected: 1000 })), { status: "applied", credits: 0, change: -1000 });
  assert.strictEqual(db.users.get(USER)!.credits, 0);
  assert.strictEqual(db.ledger.size, 0);
});

test("a set that changes nothing reports a zero change", async () => {
  const db = world(1000);
  assert.deepStrictEqual(applied(await mutate(db, { kind: "set", credits: 1000, expected: 1000 })), { status: "applied", credits: 1000, change: 0 });
});

test("a restricted account still accepts administrative changes", async () => {
  const db = world(1000, 1010);
  assert.deepStrictEqual(applied(await mutate(db, { kind: "add", amount: 5 })), { status: "applied", credits: 1005, change: 5 });
  assert.deepStrictEqual(applied(await mutate(db, { kind: "deduct", amount: 5 })), { status: "applied", credits: 1000, change: -5 });
  assert.strictEqual(db.users.get(USER)!.credits, 1000);
});

test("a missing account is reported as missing", async () => {
  assert.deepStrictEqual(await mutate(new FakePrisma(), { kind: "add", amount: 5 }), { status: "missing" });
});

test("a repeated request is applied again: administrative changes carry no idempotency record", async () => {
  const db = world(1000);
  applied(await mutate(db, { kind: "add", amount: 100 }));
  applied(await mutate(db, { kind: "add", amount: 100 }));
  assert.strictEqual(db.users.get(USER)!.credits, 1200);
  assert.strictEqual(db.ledger.size, 0);
});

test("a failed change is reported once and never retried", async () => {
  const db = world(1000);
  db.lockTimeout = true;
  await assert.rejects(mutate(db, { kind: "add", amount: 5 }));
  assert.strictEqual(db.transactionsStarted, 1);
  assert.strictEqual(db.users.get(USER)!.credits, 1000);
});

test("concurrent deducts never overdraw", async () => {
  const db = world(200);
  const outcomes = await Promise.all(Array.from({ length: 50 }, () => mutate(db, { kind: "deduct", amount: 10 })));

  assert.strictEqual(outcomes.filter((o) => o.status === "applied").length, 20);
  assert.strictEqual(outcomes.filter((o) => o.status === "insufficient").length, 30);
  assert.strictEqual(db.users.get(USER)!.credits, 0);
  assert.strictEqual(db.ledger.size, 0);
});

test("readBalance reads the row itself and honours restriction", async () => {
  assert.deepStrictEqual(await readBalance(asPrisma(world(42)), USER), { status: "ok", credits: 42 });
  assert.deepStrictEqual(await readBalance(asPrisma(world(42, 20)), USER), { status: "restricted" });
  assert.deepStrictEqual(await readBalance(asPrisma(new FakePrisma()), USER), { status: "missing" });
});

// --- transfers between users -------------------------------------------------------------------------

function twoUsers(from = 1000, to = 50) {
  const db = world(from);
  db.users.set(OTHER_USER, { id: OTHER_USER, credits: to, blacklist: 0 });
  return db;
}

function transfer(db: FakePrisma, amount: number, opts: { from?: string; to?: string; key?: string; reason?: string | null } = {}) {
  return applyCreditTransfer(asPrisma(db), {
    fromUserId: opts.from ?? USER,
    toUserId: opts.to ?? OTHER_USER,
    amount,
    integration: "arena",
    reason: opts.reason ?? null,
    idempotencyKey: opts.key ?? freshKey(),
  });
}

function transferred(outcome: TransferOutcome) {
  assert.strictEqual(outcome.status, "applied", JSON.stringify(outcome));
  return outcome as Extract<TransferOutcome, { status: "applied" }>;
}

test("splitTransfer withholds 5% and rounds the recipient's share down", () => {
  assert.deepStrictEqual(splitTransfer(100), { tax: 5, received: 95 });
  assert.deepStrictEqual(splitTransfer(99), { tax: 5, received: 94 });
  assert.deepStrictEqual(splitTransfer(2), { tax: 1, received: 1 });
  assert.deepStrictEqual(splitTransfer(1), { tax: 1, received: 0 });
  // Exact near the ceiling: floor(amount * 95 / 100) worked out in BigInt. The old float form
  // `Math.floor((amount * 95) / 100)` gives 8_556_839_292_003_941 for MAX_CREDITS - 1, one credit too many,
  // because amount * 95 is far past 2^53 and rounds.
  assert.deepStrictEqual(splitTransfer(MAX_CREDITS), { tax: 450_359_962_737_050, received: 8_556_839_292_003_941 });
  assert.deepStrictEqual(splitTransfer(MAX_CREDITS - 1), { tax: 450_359_962_737_050, received: 8_556_839_292_003_940 });
  assert.deepStrictEqual(splitTransfer(2_147_483_648), { tax: 107_374_183, received: 2_040_109_465 });
});

test("a transfer debits the sender in full, credits the recipient 95% and records the tax", async () => {
  const db = twoUsers(1000, 50);
  const result = transferred(await transfer(db, 200, { reason: "Trade" }));

  assert.strictEqual(result.fromCredits, 800);
  assert.strictEqual(result.toCredits, 240);
  assert.strictEqual(db.users.get(USER)!.credits, 800);
  assert.strictEqual(db.users.get(OTHER_USER)!.credits, 240);
  assert.deepStrictEqual(
    { ...result.transfer, id: undefined, created_at: undefined },
    { id: undefined, operation: "transfer", from_user_id: USER, to_user_id: OTHER_USER, amount: 200, tax: 10, received: 190, reason: "Trade", created_at: undefined },
  );
  assert.deepStrictEqual(onlyLedgerRow(db), {
    from: USER,
    to: OTHER_USER,
    credits: 200,
    balance: 800,
    to_balance: 240,
    tax: 10,
    reason: "Credits API (transfer, arena): Trade",
  });
});

test("a transfer beyond the sender's balance changes nothing", async () => {
  const db = twoUsers(100, 50);
  const outcome = await transfer(db, 101);
  assert.deepStrictEqual(outcome, { status: "insufficient", credits: 100 });
  assert.strictEqual(db.users.get(USER)!.credits, 100);
  assert.strictEqual(db.users.get(OTHER_USER)!.credits, 50);
  assert.strictEqual(db.ledger.size, 0);
});

test("a transfer that would push the recipient past the int4 ceiling changes nothing", async () => {
  const db = twoUsers(1000, MAX_CREDITS - 10);
  const outcome = await transfer(db, 100);
  assert.deepStrictEqual(outcome, { status: "limit", credits: MAX_CREDITS - 10 });
  assert.strictEqual(db.users.get(USER)!.credits, 1000);
  assert.strictEqual(db.ledger.size, 0);
});

test("a missing or restricted party on either side refuses the transfer and names them", async () => {
  const db = twoUsers();
  assert.deepStrictEqual(await transfer(db, 10, { to: "323456789012345678" }), { status: "missing", userId: "323456789012345678" });
  assert.deepStrictEqual(await transfer(db, 10, { from: "323456789012345678" }), { status: "missing", userId: "323456789012345678" });

  db.users.get(OTHER_USER)!.blacklist = 1;
  assert.deepStrictEqual(await transfer(db, 10), { status: "restricted", userId: OTHER_USER });
  db.users.get(OTHER_USER)!.blacklist = 0;
  db.users.get(USER)!.blacklist = 1;
  assert.deepStrictEqual(await transfer(db, 10), { status: "restricted", userId: USER });
  assert.strictEqual(db.ledger.size, 0);
});

test("a repeated transfer key replays the first result; a different request under it is refused", async () => {
  const db = twoUsers(1000, 0);
  const key = freshKey();
  const first = transferred(await transfer(db, 100, { key, reason: "Gift" }));
  const second = transferred(await transfer(db, 100, { key, reason: "Gift" }));

  assert.strictEqual(first.replayed, false);
  assert.strictEqual(second.replayed, true);
  assert.deepStrictEqual(second.transfer, first.transfer);
  assert.strictEqual(db.users.get(USER)!.credits, 900);
  assert.strictEqual(db.users.get(OTHER_USER)!.credits, 95);
  assert.strictEqual(db.ledger.size, 1);

  const third = "323456789012345678";
  db.users.set(third, { id: third, credits: 0, blacklist: 0 });
  for (const other of [{ amount: 101 }, { amount: 100, reason: "Other" }, { amount: 100, to: third }]) {
    const outcome = await transfer(db, other.amount, { key, reason: other.reason ?? "Gift", to: other.to });
    assert.strictEqual(outcome.status, "idempotency_mismatch", JSON.stringify(other));
  }
  assert.strictEqual(db.ledger.size, 1);
});

test("opposite transfers between the same pair never deadlock and never create or lose credits beyond the tax", async () => {
  const db = twoUsers(10_000, 10_000);
  const outcomes = await Promise.all([
    ...Array.from({ length: 10 }, () => transfer(db, 100, { from: USER, to: OTHER_USER })),
    ...Array.from({ length: 10 }, () => transfer(db, 100, { from: OTHER_USER, to: USER })),
  ]);
  outcomes.forEach(transferred);

  const taxed = [...db.ledger.values()].reduce((sum, row) => sum + row.tax, 0);
  assert.strictEqual(db.ledger.size, 20);
  assert.strictEqual(taxed, 20 * 5);
  assert.strictEqual(db.users.get(USER)!.credits + db.users.get(OTHER_USER)!.credits + taxed, 20_000);
});
