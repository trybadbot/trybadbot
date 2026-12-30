import { test } from "node:test";
import assert from "node:assert";
import http from "http";
import type { AddressInfo } from "net";
import express from "express";
import bodyParser from "body-parser";
import nfetch from "node-fetch";
import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";
import type Redis from "ioredis";
import { FakePrisma } from "./fakes/fakePrisma";
import { FakeRedis } from "./fakes/fakeRedis";
import { CreditsApiEnv, keyFingerprint, parseCreditsApiSettings } from "../_utils/creditsApiConfig";
import { LEDGER_SYSTEM_ACCOUNT } from "../_utils/creditsLedger";
import { MAX_CREDITS } from "../validations/creditsApi";
import { createCreditsApiRouter, creditsApiErrorHandler } from "../routes/credits/router";

/**
 * The Credits API over real HTTP: real Express routing and body parsing, the real middleware chain,
 * rate limiter and ledger, with Postgres and Redis replaced by the fakes.
 */

const KEY = `pck_${"k".repeat(43)}`;
const KEY_ROTATED = `pck_${"r".repeat(43)}`;
const SHOP_KEY = `pck_${"s".repeat(43)}`;
const USER_A = "123456789012345678";
const USER_B = "223456789012345678";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let now = Date.UTC(2026, 9, 31, 12, 0, 0);

interface CallOptions {
  key?: string;
  body?: unknown;
  rawBody?: string;
  idem?: string;
  ip?: string;
  headers?: Record<string, string>;
}

function integrations({ shopOps = ["read", "deduct"] } = {}) {
  return JSON.stringify([
    { name: "arena", keys: [KEY, KEY_ROTATED], operations: ["read", "add", "deduct", "set", "reset", "transfer"] },
    { name: "shop", keys: [SHOP_KEY], operations: shopOps },
  ]);
}

const balance = (userId: string, suffix = "") => `/users/${userId}/balance${suffix}`;

let idemSeq = 0;
const idem = () => `flow-key-${String(++idemSeq).padStart(8, "0")}`;

async function harness(env: CreditsApiEnv = {}) {
  const settings = parseCreditsApiSettings({ integrations: integrations(), ...env });
  const db = new FakePrisma();
  const redis = new FakeRedis(() => now);
  const invalidated: string[] = [];
  const state = { failInvalidation: false };

  const app = express();
  app.set("trust proxy", 1);
  app.use(bodyParser.json({ limit: "1mb" }));
  app.use(
    "/credits/v1",
    createCreditsApiRouter(settings, {
      prisma: db as unknown as PrismaClient,
      redis: redis as unknown as Redis,
      invalidateUser: async (userId) => {
        if (state.failInvalidation) throw new Error("cache tier unreachable");
        invalidated.push(userId);
      },
      now: () => now,
    }),
    creditsApiErrorHandler,
  );
  // Stands in for index.ts's legacy catch-alls: nothing under the prefix may fall through to them.
  app.all("*", (_req, res) => res.status(418).json({ legacy: true }));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/credits/v1`;

  async function call(method: string, path: string, opts: CallOptions = {}) {
    const headers: Record<string, string> = { ...opts.headers };
    if (opts.key) headers["X-API-Key"] = opts.key;
    if (opts.idem) headers["Idempotency-Key"] = opts.idem;
    if (opts.ip) headers["X-Forwarded-For"] = opts.ip;
    let body: string | undefined;
    if (opts.rawBody !== undefined || opts.body !== undefined) {
      body = opts.rawBody ?? JSON.stringify(opts.body);
      headers["Content-Type"] = "application/json";
    }
    const res = await nfetch(base + path, { method, headers, body });
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
  }

  function seed(userId: string, credits: number, blacklist = 0) {
    db.users.set(userId, { id: userId, credits, blacklist });
  }

  function close() {
    return new Promise<void>((resolve) => {
      (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.();
      server.close(() => resolve());
    });
  }

  return { settings, db, redis, state, invalidated, call, seed, close };
}

type Harness = Awaited<ReturnType<typeof harness>>;

async function withHarness(env: CreditsApiEnv, fn: (h: Harness) => Promise<void>) {
  const h = await harness(env);
  try {
    await fn(h);
  } finally {
    await h.close();
  }
}

function assertError(res: { status: number; body: any; headers: any }, status: number, code: string) {
  assert.strictEqual(res.status, status, JSON.stringify(res.body));
  assert.strictEqual(res.body?.error?.code, code, JSON.stringify(res.body));
  assert.strictEqual(typeof res.body.error.message, "string");
  assert.match(res.body.error.request_id, UUID);
  assert.strictEqual(res.headers.get("x-request-id"), res.body.error.request_id);
  assert.strictEqual(res.headers.get("cache-control"), "no-store");
}

test("every endpoint refuses a missing or wrong API key, and never touches Redis doing so", () =>
  withHarness({}, async (h) => {
    const endpoints: Array<[string, string]> = [
      ["GET", balance(USER_A)],
      ["PUT", balance(USER_A)],
      ["DELETE", balance(USER_A)],
      ["POST", balance(USER_A, "/add")],
      ["POST", balance(USER_A, "/deduct")],
      ["POST", "/auth/token"],
      ["GET", "/no-such-endpoint"],
    ];
    for (const [method, path] of endpoints) {
      for (const key of [undefined, `pck_${"x".repeat(43)}`, KEY.toUpperCase()]) {
        assertError(await h.call(method, path, { key }), 401, "invalid_api_key");
      }
    }
    assert.strictEqual(h.redis.commands, 0);
  }));

test("no number of bad keys from an address blocks a valid key from it", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);
    for (let i = 0; i < 50; i++) {
      assertError(await h.call("GET", balance(USER_A), { key: "x".repeat(47), ip: "203.0.113.7" }), 401, "invalid_api_key");
    }
    assert.strictEqual((await h.call("GET", balance(USER_A), { key: KEY, ip: "203.0.113.7" })).status, 200);
  }));

test("the API key alone reaches any user's balance, and an Authorization header is neither needed nor read", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);
    h.seed(USER_B, 900);
    assert.deepStrictEqual((await h.call("GET", balance(USER_A), { key: KEY })).body, { user_id: USER_A, credits: 100 });
    assert.deepStrictEqual((await h.call("GET", balance(USER_B), { key: KEY })).body, { user_id: USER_B, credits: 900 });

    const withHeader = await h.call("GET", balance(USER_A), { key: KEY, headers: { Authorization: "Bearer anything" } });
    assert.deepStrictEqual([withHeader.status, withHeader.body], [200, { user_id: USER_A, credits: 100 }]);

    const stored = [...h.redis.store.keys()];
    assert.ok(stored.every((key) => key.startsWith("credits_api:rl:")), stored.join(", "));
  }));

test("the token exchange and the token-scoped balance paths are gone", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);
    const removed: Array<[string, string]> = [
      ["POST", "/auth/token"],
      ["DELETE", "/auth/token"],
      ["GET", "/balance"],
      ["POST", "/balance/add"],
      ["POST", "/balance/deduct"],
    ];
    for (const [method, path] of removed) {
      assertError(await h.call(method, path, { key: KEY, idem: idem() }), 404, "not_found");
    }
    assert.deepStrictEqual([h.db.transactionsStarted, h.db.users.get(USER_A)!.credits], [0, 100]);
  }));

test("the path must name a Discord user id, checked before the database or a per-user budget is touched", () =>
  withHarness({}, async (h) => {
    for (const id of ["abc", "1234567890123456", "123456789012345678901", "12345678901234567x", "-123456789012345678", "%20"]) {
      const res = await h.call("GET", balance(id), { key: KEY });
      assertError(res, 400, "invalid_request");
      assert.deepStrictEqual(res.body.error.details, [{ field: "user_id", issue: "must be a Discord user id" }], id);
    }
    assertError(await h.call("POST", balance("abc", "/add"), { key: KEY, idem: idem(), body: { amount: 5 } }), 400, "invalid_request");
    assertError(await h.call("GET", balance("%E0%A4%A"), { key: KEY }), 400, "invalid_request");

    assert.strictEqual(h.db.transactionsStarted, 0);
    assert.ok(![...h.redis.store.keys()].some((key) => key.startsWith("credits_api:rl:user:")));
  }));

test("BadBot's own ledger account cannot be addressed, even when it has a row", () =>
  withHarness({}, async (h) => {
    h.seed(LEDGER_SYSTEM_ACCOUNT, 5000);
    const read = await h.call("GET", balance(LEDGER_SYSTEM_ACCOUNT), { key: KEY });
    const deduct = await h.call("POST", balance(LEDGER_SYSTEM_ACCOUNT, "/deduct"), { key: KEY, idem: idem(), body: { amount: 5 } });
    for (const res of [read, deduct]) {
      assertError(res, 400, "invalid_request");
      assert.deepStrictEqual(res.body.error.details, [{ field: "user_id", issue: "must not be BadBot's own account" }]);
    }
    assert.deepStrictEqual([h.db.transactionsStarted, h.db.users.get(LEDGER_SYSTEM_ACCOUNT)!.credits], [0, 5000]);
  }));

test("a user with no BadBot account is created with 0 credits on first use", () =>
  withHarness({}, async (h) => {
    const read = await h.call("GET", balance(USER_A), { key: KEY });
    assert.deepStrictEqual([read.status, read.body], [200, { user_id: USER_A, credits: 0 }]);
    const add = await h.call("POST", balance(USER_A, "/add"), { key: KEY, idem: idem(), body: { amount: 5 } });
    assert.deepStrictEqual([add.status, add.body.credits], [200, 4]);
    assert.deepStrictEqual([h.db.users.size, h.db.ledger.size], [1, 0]);
  }));

test("a restricted account is refused reads but still accepts changes", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 50, 1010);
    assertError(await h.call("GET", balance(USER_A), { key: KEY }), 403, "account_restricted");
    const added = await h.call("POST", balance(USER_A, "/add"), { key: KEY, idem: idem(), body: { amount: 5 } });
    assert.strictEqual(added.status, 200, JSON.stringify(added.body));
    assert.deepStrictEqual(added.body, { user_id: USER_A, credits: 54, change: 4 });
    assert.deepStrictEqual([h.db.users.get(USER_A)!.credits, h.db.ledger.size], [54, 0]);
  }));

test("a balance read returns the named user and their credits", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 1500);
    const res = await h.call("GET", balance(USER_A), { key: KEY });

    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.body, { user_id: USER_A, credits: 1500 });
    assert.deepStrictEqual(
      [res.headers.get("x-ratelimit-limit"), res.headers.get("x-ratelimit-remaining")],
      ["60", "59"],
    );
    assert.strictEqual(res.headers.get("cache-control"), "no-store");
  }));

test("a request only ever touches the user its path names", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);
    h.seed(USER_B, 900);

    const read = await h.call("GET", `${balance(USER_A)}?user_id=${USER_B}`, { key: KEY });
    assert.deepStrictEqual(read.body, { user_id: USER_A, credits: 100 });

    const smuggled = await h.call("POST", balance(USER_A, "/add"), { key: KEY, idem: idem(), body: { amount: 5, user_id: USER_B } });
    assertError(smuggled, 400, "invalid_request");

    const added = await h.call("POST", balance(USER_B, "/add"), { key: KEY, idem: idem(), body: { amount: 10 } });
    assert.strictEqual(added.body.user_id, USER_B);
    assert.deepStrictEqual([h.db.users.get(USER_A)!.credits, h.db.users.get(USER_B)!.credits], [100, 909]);
    assert.deepStrictEqual(h.invalidated, [USER_B]);
  }));

test("add, deduct, set and reset round trip with exact bodies and write nothing to the ledger", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 1000);

    const added = await h.call("POST", balance(USER_A, "/add"), { key: KEY, body: { amount: 500, reason: "Tournament prize" } });
    assert.strictEqual(added.status, 200, JSON.stringify(added.body));
    assert.deepStrictEqual(added.body, { user_id: USER_A, credits: 1475, change: 475 });

    const deducted = await h.call("POST", balance(USER_A, "/deduct"), { key: KEY, body: { amount: 200 } });
    assert.deepStrictEqual(deducted.body, { user_id: USER_A, credits: 1275, change: -200 });

    const set = await h.call("PUT", balance(USER_A), { key: KEY, body: { credits: 2000, expected_credits: 1275, reason: "Migration" } });
    assert.deepStrictEqual(set.body, { user_id: USER_A, credits: 2000, change: 725 });

    const reset = await h.call("DELETE", `${balance(USER_A)}?expected_credits=2000&reason=Season%20reset`, { key: KEY });
    assert.deepStrictEqual(reset.body, { user_id: USER_A, credits: 0, change: -2000 });

    assert.deepStrictEqual((await h.call("GET", balance(USER_A), { key: KEY })).body, { user_id: USER_A, credits: 0 });
    assert.strictEqual(h.db.ledger.size, 0);
    assert.deepStrictEqual(h.invalidated, [USER_A, USER_A, USER_A, USER_A]);
  }));

test("a set that leaves the balance unchanged reports a zero change and invalidates nothing", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 300);
    const res = await h.call("PUT", balance(USER_A), { key: KEY, body: { credits: 300, expected_credits: 300 } });
    assert.deepStrictEqual(res.body, { user_id: USER_A, credits: 300, change: 0 });
    assert.deepStrictEqual([h.db.ledger.size, h.invalidated.length], [0, 0]);
  }));

test("an integration may only perform the operations it was granted, whatever user it names", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 500);
    const shop = { key: SHOP_KEY };

    assert.strictEqual((await h.call("GET", balance(USER_A), shop)).status, 200);
    assert.strictEqual((await h.call("POST", balance(USER_A, "/deduct"), { ...shop, body: { amount: 50 } })).status, 200);
    assertError(await h.call("POST", balance(USER_A, "/add"), { ...shop, body: { amount: 50 } }), 403, "operation_not_allowed");
    assertError(await h.call("PUT", balance(USER_A), { ...shop, body: { credits: 1, expected_credits: 450 } }), 403, "operation_not_allowed");
    assertError(await h.call("DELETE", `${balance(USER_A)}?expected_credits=450`, shop), 403, "operation_not_allowed");
    assertError(await h.call("POST", balance("abc", "/add"), { ...shop, body: { amount: 50 } }), 403, "operation_not_allowed");
    assert.strictEqual(h.db.users.get(USER_A)!.credits, 450);
  }));

test("a bare key is one integration, named default, allowed every operation", () =>
  withHarness({ integrations: KEY }, async (h) => {
    h.seed(USER_A, 100);
    const deducted = await h.call("POST", balance(USER_A, "/deduct"), { key: KEY, body: { amount: 30 } });
    assert.strictEqual(deducted.status, 200, JSON.stringify(deducted.body));
    const set = await h.call("PUT", balance(USER_A), { key: KEY, body: { credits: 500, expected_credits: 70 } });
    assert.strictEqual(set.status, 200, JSON.stringify(set.body));
    assert.deepStrictEqual((await h.call("GET", balance(USER_A), { key: KEY })).body, { user_id: USER_A, credits: 500 });
    assert.strictEqual(h.db.ledger.size, 0);
    assertError(await h.call("GET", balance(USER_A), { key: SHOP_KEY }), 401, "invalid_api_key");
  }));

test("administrative changes neither need nor read an Idempotency-Key", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 300);
    assert.strictEqual((await h.call("POST", balance(USER_A, "/add"), { key: KEY, body: { amount: 100 } })).status, 200);
    assert.strictEqual((await h.call("POST", balance(USER_A, "/deduct"), { key: KEY, idem: "short", body: { amount: 1 } })).status, 200);
    assert.strictEqual((await h.call("PUT", balance(USER_A), { key: KEY, body: { credits: 50, expected_credits: 394 } })).status, 200);
    assert.strictEqual((await h.call("DELETE", `${balance(USER_A)}?expected_credits=50`, { key: KEY })).status, 200);
    assert.deepStrictEqual([h.db.users.get(USER_A)!.credits, h.db.ledger.size], [0, 0]);
  }));

test("a repeated administrative request is applied again, never answered as a replay", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 1000);
    const key = idem();
    const first = await h.call("POST", balance(USER_A, "/deduct"), { key: KEY, idem: key, body: { amount: 250 } });
    const second = await h.call("POST", balance(USER_A, "/deduct"), { key: KEY, idem: key, body: { amount: 250 } });

    assert.deepStrictEqual([first.body.credits, second.body.credits], [750, 500]);
    assert.strictEqual(second.headers.get("idempotent-replayed"), null);
    assert.deepStrictEqual([h.db.users.get(USER_A)!.credits, h.db.ledger.size], [500, 0]);
    assert.deepStrictEqual(h.invalidated, [USER_A, USER_A]);
  }));

test("state conflicts answer 409 with the balance they were judged against", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);

    const short = await h.call("POST", balance(USER_A, "/deduct"), { key: KEY, idem: idem(), body: { amount: 101 } });
    assertError(short, 409, "insufficient_credits");
    assert.deepStrictEqual([short.body.error.credits, short.body.error.required], [100, 101]);

    const stale = await h.call("PUT", balance(USER_A), { key: KEY, idem: idem(), body: { credits: 5, expected_credits: 99 } });
    assertError(stale, 409, "balance_conflict");
    assert.strictEqual(stale.body.error.credits, 100);

    assertError(await h.call("DELETE", `${balance(USER_A)}?expected_credits=99`, { key: KEY, idem: idem() }), 409, "balance_conflict");

    // add credits 95% of the amount: 2000 lands 1900, which a balance 1000 below the ceiling cannot take.
    h.seed(USER_B, MAX_CREDITS - 1000);
    const overflow = await h.call("POST", balance(USER_B, "/add"), { key: KEY, idem: idem(), body: { amount: 2000 } });
    assertError(overflow, 409, "balance_limit_exceeded");
    assert.deepStrictEqual([overflow.body.error.credits, overflow.body.error.max_credits], [MAX_CREDITS - 1000, MAX_CREDITS]);

    assert.deepStrictEqual([h.db.users.get(USER_A)!.credits, h.db.ledger.size, h.invalidated.length], [100, 0, 0]);
  }));

test("reset reads expected_credits only from the query string", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);
    assertError(await h.call("DELETE", balance(USER_A), { key: KEY, idem: idem() }), 400, "invalid_request");
    assertError(
      await h.call("DELETE", `${balance(USER_A)}?expected_credits=1&expected_credits=2`, { key: KEY, idem: idem() }),
      400,
      "invalid_request",
    );
    assertError(
      await h.call("DELETE", balance(USER_A), { key: KEY, idem: idem(), body: { expected_credits: 100 } }),
      400,
      "invalid_request",
    );
    assert.strictEqual(h.db.users.get(USER_A)!.credits, 100);
  }));

test("unknown paths and wrong methods answer in the API's own shape and never reach the legacy routes", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);

    assertError(await h.call("GET", "/no-such-endpoint", { key: KEY }), 404, "not_found");
    assertError(await h.call("GET", "", { key: KEY }), 404, "not_found");
    assertError(await h.call("GET", `/users/${USER_A}`, { key: KEY }), 404, "not_found");
    assertError(await h.call("GET", balance(USER_A, "/history"), { key: KEY }), 404, "not_found");

    const patch = await h.call("PATCH", balance(USER_A), { key: KEY, body: {} });
    assertError(patch, 405, "method_not_allowed");
    assert.strictEqual(patch.headers.get("allow"), "GET, PUT, DELETE");

    const getAdd = await h.call("GET", balance(USER_A, "/add"), { key: KEY });
    assertError(getAdd, 405, "method_not_allowed");
    assert.strictEqual(getAdd.headers.get("allow"), "POST");
  }));

test("malformed and oversized bodies get the API's error shape", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);
    assertError(await h.call("POST", balance(USER_A, "/add"), { key: KEY, idem: idem(), rawBody: "{\"amount\":" }), 400, "invalid_json");
    assertError(
      await h.call("POST", balance(USER_A, "/add"), { key: KEY, idem: idem(), rawBody: JSON.stringify({ reason: "x".repeat(1_100_000) }) }),
      413,
      "payload_too_large",
    );
  }));

test("a disabled API answers 503 on every path, with or without a key, and without Retry-After", () =>
  withHarness({ integrations: "" }, async (h) => {
    const res = await h.call("GET", balance(USER_A), { key: KEY });
    assertError(res, 503, "credits_api_disabled");
    assert.strictEqual(res.headers.get("retry-after"), null);
    assertError(await h.call("POST", balance(USER_A, "/add"), { key: KEY, idem: idem(), body: { amount: 1 } }), 503, "credits_api_disabled");
    assertError(await h.call("GET", balance(USER_A)), 503, "credits_api_disabled");
    assertError(await h.call("GET", "/no-such-endpoint"), 503, "credits_api_disabled");
  }));

test("each user under an integration has their own request budget", () =>
  withHarness({ rateLimitPerUser: "2" }, async (h) => {
    h.seed(USER_A, 1);
    h.seed(USER_B, 2);

    assert.strictEqual((await h.call("GET", balance(USER_A), { key: KEY })).headers.get("x-ratelimit-remaining"), "1");
    assert.strictEqual((await h.call("GET", balance(USER_A), { key: KEY })).headers.get("x-ratelimit-remaining"), "0");
    const limited = await h.call("GET", balance(USER_A), { key: KEY });
    assertError(limited, 429, "rate_limited");
    assert.strictEqual(limited.body.error.limit, "user");
    assert.ok(Number(limited.headers.get("retry-after")) >= 1);
    assert.strictEqual(limited.body.error.retry_after, Number(limited.headers.get("retry-after")));

    const change = await h.call("POST", balance(USER_A, "/add"), { key: KEY, idem: idem(), body: { amount: 1 } });
    assertError(change, 429, "rate_limited");
    assert.deepStrictEqual([change.body.error.limit, h.db.users.get(USER_A)!.credits], ["user", 1]);

    assert.strictEqual((await h.call("GET", balance(USER_B), { key: KEY })).status, 200);
    assert.strictEqual((await h.call("GET", balance(USER_A), { key: SHOP_KEY })).status, 200);
  }));

test("every request carrying a key counts against that key's budget, refused ones included", () =>
  withHarness({ rateLimitPerKey: "5" }, async (h) => {
    h.seed(USER_A, 1);
    h.seed(USER_B, 2);
    assert.strictEqual((await h.call("GET", balance(USER_A), { key: KEY })).status, 200);
    assert.strictEqual((await h.call("GET", balance("abc"), { key: KEY })).status, 400);
    assert.strictEqual((await h.call("GET", "/no-such-endpoint", { key: KEY })).status, 404);
    assert.strictEqual((await h.call("PATCH", balance(USER_A), { key: KEY, body: {} })).status, 405);
    assert.strictEqual((await h.call("GET", balance(USER_B), { key: KEY })).status, 200);

    const limited = await h.call("GET", balance(USER_A), { key: KEY });
    assertError(limited, 429, "rate_limited");
    assert.strictEqual(limited.body.error.limit, "key");

    assert.strictEqual((await h.call("GET", balance(USER_B), { key: SHOP_KEY })).status, 200);
  }));

test("a change still succeeds when the caches cannot be cleared", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);
    h.state.failInvalidation = true;
    const res = await h.call("POST", balance(USER_A, "/add"), { key: KEY, idem: idem(), body: { amount: 5 } });
    assert.deepStrictEqual([res.status, res.body.credits, h.db.users.get(USER_A)!.credits], [200, 104, 104]);
  }));

test("Redis being down answers 503, never 500 and never a pass", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);
    h.redis.failing = true;
    const res = await h.call("GET", balance(USER_A), { key: KEY });
    assertError(res, 503, "service_unavailable");
    assert.strictEqual(res.headers.get("retry-after"), "1");
  }));

test("the database being down answers 503 without its details", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);
    h.db.user.findUnique = async () => {
      throw new Prisma.PrismaClientKnownRequestError("Can't reach database server at db.internal:5432", {
        code: "P1001",
        clientVersion: "4.16.2",
      });
    };
    const res = await h.call("GET", balance(USER_A), { key: KEY });
    assertError(res, 503, "service_unavailable");
    assert.ok(!JSON.stringify(res.body).includes("db.internal"));
  }));

test("a balance lock held too long answers 503 instead of holding the request", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);
    h.db.lockTimeout = true;
    const res = await h.call("POST", balance(USER_A, "/add"), { key: KEY, idem: idem(), body: { amount: 5 } });
    assertError(res, 503, "service_unavailable");
    assert.strictEqual(h.db.users.get(USER_A)!.credits, 100);
  }));

test("no API key ever reaches the logs", () =>
  withHarness({}, async (h) => {
    const captured: string[] = [];
    const streams = [process.stdout, process.stderr];
    const originals = streams.map((stream) => stream.write.bind(stream));
    streams.forEach((stream, i) => {
      (stream as unknown as { write: (...args: unknown[]) => boolean }).write = (chunk: unknown, ...rest: unknown[]) => {
        captured.push(String(chunk));
        return (originals[i] as (...args: unknown[]) => boolean)(chunk, ...rest);
      };
    });

    try {
      h.seed(USER_A, 100);
      h.seed(USER_B, 100);
      await h.call("GET", balance(USER_A), { key: `pck_${"x".repeat(43)}` });
      await h.call("POST", balance(USER_A, "/add"), { key: KEY, body: { amount: 5 } });
      await h.call("POST", "/transfers", { key: KEY, idem: idem(), body: { from_user_id: USER_A, to_user_id: USER_B, amount: 20 } });
      await h.call("POST", "/transfers", { key: KEY_ROTATED, idem: idem(), body: { from_user_id: USER_B, to_user_id: USER_A, amount: 10 } });
    } finally {
      streams.forEach((stream, i) => {
        (stream as unknown as { write: unknown }).write = originals[i];
      });
    }

    const logs = captured.join("");
    for (const expected of ["Credits API transfer", "Rejected 1 request", `kid=${keyFingerprint(KEY)}`, `kid=${keyFingerprint(KEY_ROTATED)}`, "integration=arena"]) {
      assert.ok(logs.includes(expected), `the capture must see the API's log lines (${expected})`);
    }
    assert.ok(!logs.includes("Credits API add"), "administrative changes are not logged");
    for (const secret of [KEY, KEY_ROTATED, SHOP_KEY, `pck_${"x".repeat(43)}`, KEY.slice(4), KEY_ROTATED.slice(4)]) {
      assert.ok(!logs.includes(secret), `a secret reached the logs: ${secret.slice(0, 8)}…`);
    }
  }));

// --- POST /transfers ---------------------------------------------------------------------------------

const transferBody = (overrides: Record<string, unknown> = {}) => ({ from_user_id: USER_A, to_user_id: USER_B, amount: 200, ...overrides });

test("a transfer debits the sender in full, credits the recipient 95% and answers with both balances", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 1000);
    h.seed(USER_B, 50);

    const res = await h.call("POST", "/transfers", { key: KEY, idem: idem(), body: transferBody({ reason: "Trade" }) });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    assert.match(res.body.transaction.id, UUID);
    assert.deepStrictEqual(
      { ...res.body, transaction: { ...res.body.transaction, id: undefined, created_at: undefined } },
      {
        transaction: {
          id: undefined,
          operation: "transfer",
          from_user_id: USER_A,
          to_user_id: USER_B,
          amount: 200,
          tax: 10,
          received: 190,
          reason: "Trade",
          created_at: undefined,
        },
        from: { user_id: USER_A, credits: 800 },
        to: { user_id: USER_B, credits: 240 },
        idempotent_replay: false,
      },
    );
    assert.deepStrictEqual([h.db.users.get(USER_A)!.credits, h.db.users.get(USER_B)!.credits], [800, 240]);
    assert.deepStrictEqual(
      [...h.db.ledger.values()].map((row) => [row.from, row.to, row.credits, row.tax, row.balance, row.to_balance, row.reason]),
      [[USER_A, USER_B, 200, 10, 800, 240, "Credits API (transfer, arena): Trade"]],
    );
    assert.deepStrictEqual([...h.invalidated].sort(), [USER_A, USER_B].sort());
    assert.ok(res.headers.get("x-ratelimit-limit"));
  }));

test("a transfer retried under its Idempotency-Key moves nothing twice", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 1000);
    h.seed(USER_B, 0);
    const key = idem();
    const first = await h.call("POST", "/transfers", { key: KEY, idem: key, body: transferBody() });
    const second = await h.call("POST", "/transfers", { key: KEY, idem: key, body: transferBody() });

    assert.deepStrictEqual([first.body.idempotent_replay, second.body.idempotent_replay], [false, true]);
    assert.strictEqual(second.headers.get("idempotent-replayed"), "true");
    assert.deepStrictEqual(second.body.transaction, first.body.transaction);
    assert.deepStrictEqual([h.db.users.get(USER_A)!.credits, h.db.users.get(USER_B)!.credits, h.db.ledger.size], [800, 190, 1]);
    assertError(await h.call("POST", "/transfers", { key: KEY, idem: key, body: transferBody({ amount: 300 }) }), 409, "idempotency_key_reused");
  }));

test("a transfer needs its own grant, and an Idempotency-Key", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 1000);
    h.seed(USER_B, 0);
    assertError(await h.call("POST", "/transfers", { key: SHOP_KEY, idem: idem(), body: transferBody() }), 403, "operation_not_allowed");
    assertError(await h.call("POST", "/transfers", { key: KEY, body: transferBody() }), 400, "idempotency_key_required");
    assertError(await h.call("GET", "/transfers", { key: KEY }), 405, "method_not_allowed");
    assert.strictEqual(h.db.ledger.size, 0);
  }));

test("a malformed transfer is refused before anything is read or written", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 1000);
    h.seed(USER_B, 0);
    const bad: unknown[] = [
      transferBody({ to_user_id: USER_A }),
      transferBody({ from_user_id: LEDGER_SYSTEM_ACCOUNT }),
      transferBody({ to_user_id: LEDGER_SYSTEM_ACCOUNT }),
      transferBody({ amount: 1 }),
      transferBody({ amount: 0 }),
      transferBody({ amount: 1.5 }),
      transferBody({ amount: "100" }),
      transferBody({ from_user_id: "abc" }),
      transferBody({ extra: true }),
      { to_user_id: USER_B, amount: 100 },
    ];
    for (const body of bad) {
      assertError(await h.call("POST", "/transfers", { key: KEY, idem: idem(), body }), 400, "invalid_request");
    }
    assert.deepStrictEqual([h.db.users.get(USER_A)!.credits, h.db.users.get(USER_B)!.credits, h.db.ledger.size, h.invalidated.length], [1000, 0, 0, 0]);
  }));

test("transfer failures answer with the party or balance they concern and change nothing", () =>
  withHarness({}, async (h) => {
    h.seed(USER_A, 100);
    h.seed(USER_B, 200_000_000);

    const short = await h.call("POST", "/transfers", { key: KEY, idem: idem(), body: transferBody({ amount: 101 }) });
    assertError(short, 409, "insufficient_credits");
    assert.deepStrictEqual([short.body.error.credits, short.body.error.required], [100, 101]);

    const ceiling = await h.call("POST", "/transfers", {
      key: KEY,
      idem: idem(),
      body: transferBody({ from_user_id: USER_A, to_user_id: USER_B, amount: 100 }),
    });
    assert.strictEqual(ceiling.status, 200, "far from the ceiling, so this one applies");

    h.seed(USER_A, 1000);
    h.seed(USER_B, MAX_CREDITS - 10);
    const over = await h.call("POST", "/transfers", { key: KEY, idem: idem(), body: transferBody({ amount: 100 }) });
    assertError(over, 409, "balance_limit_exceeded");
    assert.deepStrictEqual([over.body.error.credits, over.body.error.max_credits], [MAX_CREDITS - 10, MAX_CREDITS]);

    h.seed(USER_B, 0, 1);
    const restricted = await h.call("POST", "/transfers", { key: KEY, idem: idem(), body: transferBody() });
    assertError(restricted, 403, "account_restricted");
    assert.strictEqual(restricted.body.error.user_id, USER_B);

    assert.strictEqual(h.db.ledger.size, 1, "only the one applied transfer was recorded");
  }));

test("a transfer spends from both users' request budgets", () =>
  withHarness({ rateLimitPerUser: "2" }, async (h) => {
    h.seed(USER_A, 10_000);
    h.seed(USER_B, 10_000);
    const ok = [];
    for (let i = 0; i < 2; i++) ok.push(await h.call("POST", "/transfers", { key: KEY, idem: idem(), body: transferBody({ amount: 10 }) }));
    assert.deepStrictEqual(ok.map((res) => res.status), [200, 200]);

    const limited = await h.call("POST", "/transfers", { key: KEY, idem: idem(), body: transferBody({ amount: 10 }) });
    assertError(limited, 429, "rate_limited");
    assert.strictEqual(limited.body.error.limit, "user");

    // The recipient's budget is spent too, so a read of either user is limited as well.
    assertError(await h.call("GET", balance(USER_B), { key: KEY }), 429, "rate_limited");
  }));
