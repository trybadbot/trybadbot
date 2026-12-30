import { test } from "node:test";
import assert from "node:assert";
import http from "http";
import { randomBytes } from "crypto";
import type { AddressInfo } from "net";
import { URL } from "url";
import express from "express";
import bodyParser from "body-parser";
import nfetch from "node-fetch";
import Redis from "ioredis";
import { PrismaClient } from "@prisma/client";
import { parseCreditsApiSettings } from "../_utils/creditsApiConfig";
import { toCreditsApiError } from "../_utils/creditsApiErrors";
import { consume } from "../_utils/creditsApiRateLimit";
import { applyCreditMutation, applyCreditTransfer, CreditOperation, MutationOutcome, readBalance } from "../_utils/creditsLedger";
import { bigIntToNumberMiddleware } from "../_utils/prismaBigInt";
import { ensureUsers } from "../_utils/creditsUserProvisioning";
import { MAX_CREDITS } from "../validations/creditsApi";
import { createCreditsApiRouter, creditsApiErrorHandler } from "../routes/credits/router";

/**
 * The Credits API against a real Postgres and a real Redis — the only place its concurrency claims
 * are tested against the database that has to honour them. Not part of `npm test`, which must run
 * offline: run it by hand against throwaway instances, as docs/credits-api.md describes.
 *
 * Four Prisma clients stand in for four API pods, each with its own connection pool.
 */

const PG_URL = process.env.CREDITS_API_IT_PG_URL;
const REDIS_URL = process.env.CREDITS_API_IT_REDIS_URL;

if (!PG_URL || !REDIS_URL) {
  console.log("credits api concurrency suite skipped: set CREDITS_API_IT_PG_URL and CREDITS_API_IT_REDIS_URL to throwaway local instances");
} else {
  for (const url of [PG_URL, REDIS_URL]) {
    const host = new URL(url).hostname;
    if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) {
      throw new Error(`Refusing to run against ${host}: this suite writes, so it only ever targets a local throwaway instance.`);
    }
  }
  suite(PG_URL, REDIS_URL);
}

function suite(pgUrl: string, redisUrl: string) {
  const clients = Array.from(
    { length: 4 },
    () => {
      const client = new PrismaClient({ datasources: { db: { url: `${pgUrl}${pgUrl.includes("?") ? "&" : "?"}connection_limit=10` } } });
      // Same conversion as base/prisma.ts, so the suite sees what production sees.
      client.$use(bigIntToNumberMiddleware);
      return client;
    },
  );
  const prisma = clients[0];
  const redis = new Redis(redisUrl);

  let seq = 0;
  const newUserId = () => `${Date.now()}${String(++seq).padStart(6, "0")}`;

  async function seedUser(credits: number, blacklist = 0) {
    const id = newUserId();
    await prisma.user.create({ data: { id, discriminator: 0, credits, blacklist } });
    return id;
  }

  function mutate(i: number, userId: string, operation: CreditOperation) {
    return applyCreditMutation(clients[i % clients.length], { userId, operation });
  }

  const ledgerRowsOf = (userId: string) => prisma.transactions.count({ where: { OR: [{ from: userId }, { to: userId }] } });

  const count = (outcomes: MutationOutcome[], status: MutationOutcome["status"]) => outcomes.filter((o) => o.status === status).length;

  async function creditsOf(userId: string) {
    return (await prisma.user.findUnique({ where: { id: userId }, select: { credits: true } }))!.credits;
  }

  /** The bot's transfer, as badbot-bot/handlers/utility/credits_transfer.ts writes it: two conditional
   *  updates in one transaction, rows taken in id order. */
  function botTransfer(client: PrismaClient, from: string, to: string, amount: number) {
    return client.$transaction(async (tx) => {
      const debit = () => tx.user.updateMany({ where: { id: from, credits: { gte: amount } }, data: { credits: { decrement: amount } } });
      const credit = () => tx.user.updateMany({ where: { id: to }, data: { credits: { increment: amount } } });
      if (from < to) {
        await debit();
        await credit();
      } else {
        await credit();
        await debit();
      }
    });
  }

  test("100 concurrent deducts across four pods never overdraw, and write nothing to the ledger", async () => {
    const userId = await seedUser(500);
    const outcomes = await Promise.all(Array.from({ length: 100 }, (_, i) => mutate(i, userId, { kind: "deduct", amount: 7 })));

    assert.deepStrictEqual([count(outcomes, "applied"), count(outcomes, "insufficient")], [71, 29]);
    assert.strictEqual(await creditsOf(userId), 3);
    // Serialised writes report every intermediate balance exactly once: 493, 486, … 3.
    assert.deepStrictEqual(
      outcomes.flatMap((o) => (o.status === "applied" ? [o.credits] : [])).sort((a, b) => b - a),
      Array.from({ length: 71 }, (_, i) => 500 - 7 * (i + 1)),
    );
    assert.strictEqual(await ledgerRowsOf(userId), 0);
  });

  test("20 concurrent identical adds each apply: administrative changes carry no idempotency", async () => {
    const userId = await seedUser(0);
    const outcomes = await Promise.all(Array.from({ length: 20 }, (_, i) => mutate(i, userId, { kind: "add", amount: 25 })));

    assert.strictEqual(count(outcomes, "applied"), 20);
    assert.strictEqual(await creditsOf(userId), 500);
    assert.strictEqual(await ledgerRowsOf(userId), 0);
  });

  test("10 concurrent compare-and-set requests from the same expected balance: exactly one wins", async () => {
    const userId = await seedUser(1000);
    const outcomes = await Promise.all(
      Array.from({ length: 10 }, (_, i) => mutate(i, userId, { kind: "set", credits: 2000 + i, expected: 1000 })),
    );

    assert.deepStrictEqual([count(outcomes, "applied"), count(outcomes, "conflict")], [1, 9]);
    const final = await creditsOf(userId);
    const winner = outcomes.findIndex((o) => o.status === "applied");
    assert.strictEqual(final, 2000 + winner);
    assert.ok(outcomes.every((o) => o.status !== "conflict" || o.credits === final));
  });

  test("balances past the old int4 ceiling transfer, record and read back as exact numbers", async () => {
    const a = await seedUser(10_000_000_000);
    const b = await seedUser(3_000_000_000);
    const outcome = await applyCreditTransfer(clients[1], {
      fromUserId: a,
      toUserId: b,
      amount: 5_000_000_001,
      integration: "it",
      reason: null,
      idempotencyKey: `it-big-${a}`,
    });
    assert.strictEqual(outcome.status, "applied");
    if (outcome.status !== "applied") return;
    // 95% of 5_000_000_001, rounded down, reaches the recipient.
    assert.deepStrictEqual(
      [outcome.transfer.amount, outcome.transfer.tax, outcome.transfer.received, outcome.fromCredits, outcome.toCredits],
      [5_000_000_001, 250_000_001, 4_750_000_000, 4_999_999_999, 7_750_000_000],
    );

    // Model reads, inside and outside a transaction, arrive as numbers, so JSON and arithmetic work.
    const row = await prisma.user.findUnique({ where: { id: b } });
    assert.strictEqual(typeof row!.credits, "number");
    assert.strictEqual(JSON.parse(JSON.stringify(row)).credits, 7_750_000_000);
    const inTx = await prisma.$transaction((tx) => tx.user.findUnique({ where: { id: a }, select: { credits: true } }));
    assert.strictEqual(inTx!.credits, 4_999_999_999);
    const ledger = await prisma.transactions.findFirst({ where: { from: a, to: b } });
    assert.deepStrictEqual([ledger!.credits, ledger!.tax, ledger!.balance, ledger!.to_balance], [5_000_000_001, 250_000_001, 4_999_999_999, 7_750_000_000]);
    assert.deepStrictEqual(await readBalance(prisma, b), { status: "ok", credits: 7_750_000_000 });
  });

  test("a balance written past 2^53 by something else is refused on read, not silently rounded", async () => {
    const id = await seedUser(0);
    await prisma.$executeRaw`UPDATE users SET credits = 9007199254740993 WHERE id = ${id}`;
    await assert.rejects(() => prisma.user.findUnique({ where: { id } }), RangeError);
  });

  test("concurrent adds near the ceiling stop exactly at it", async () => {
    const userId = await seedUser(MAX_CREDITS - 50);
    const outcomes = await Promise.all(Array.from({ length: 10 }, (_, i) => mutate(i, userId, { kind: "add", amount: 10 })));

    assert.deepStrictEqual([count(outcomes, "applied"), count(outcomes, "limit")], [5, 5]);
    assert.strictEqual(await creditsOf(userId), MAX_CREDITS);
  });

  test("API writes and bot-style transfers on the same rows keep every balance exact", async () => {
    const a = await seedUser(1000);
    const b = await seedUser(1000);

    const jobs: Array<Promise<unknown>> = [];
    for (let i = 0; i < 30; i++) {
      jobs.push(botTransfer(clients[i % clients.length], a, b, 10));
      jobs.push(mutate(i + 1, a, { kind: "deduct", amount: 10 }));
      jobs.push(mutate(i + 2, b, { kind: "add", amount: 10 }));
    }
    const results = await Promise.all(jobs);

    const outcomes = results.filter((r): r is MutationOutcome => typeof r === "object" && r !== null && "status" in r);
    assert.strictEqual(count(outcomes, "applied"), 60);
    assert.deepStrictEqual([await creditsOf(a), await creditsOf(b)], [400, 1600]);
  });

  test("a balance lock held by someone else fails the change within the lock timeout, as a 503", async () => {
    const userId = await seedUser(100);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => (locked = resolve));

    const holder = clients[3].$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT credits FROM users WHERE id = ${userId} FOR UPDATE`;
        locked();
        await held;
      },
      { timeout: 15_000 },
    );

    await lockTaken;
    const started = Date.now();
    const outcome = await mutate(0, userId, { kind: "add", amount: 5 }).then(
      () => null,
      (err: unknown) => err,
    );
    const waited = Date.now() - started;
    release();
    await holder;

    assert.ok(outcome, "the change must fail while the row is locked");
    const mapped = toCreditsApiError(outcome);
    assert.deepStrictEqual([mapped.status, mapped.code], [503, "service_unavailable"], String(outcome));
    assert.ok(waited >= 2_500 && waited < 5_000, `waited ${waited}ms`);
    assert.strictEqual(await creditsOf(userId), 100);
  });

  test("a restricted account still accepts concurrent changes", async () => {
    const userId = await seedUser(100, 1010);
    const outcomes = await Promise.all(Array.from({ length: 5 }, (_, i) => mutate(i, userId, { kind: "add", amount: 1 })));
    assert.strictEqual(count(outcomes, "applied"), 5);
    assert.strictEqual(await creditsOf(userId), 105);
  });

  test("first requests for one new id on four pods create exactly one row, with the schema's defaults", async () => {
    const userId = newUserId();
    const created = await Promise.all(clients.flatMap((client) => [ensureUsers(client, [userId]), ensureUsers(client, [userId])]));
    assert.strictEqual(created.reduce((sum, n) => sum + n, 0), 1, "exactly one insert landed");

    const row = await prisma.user.findUnique({ where: { id: userId } });
    assert.deepStrictEqual([row?.credits, row?.blacklist, row?.discriminator], [0, 0, 0]);
    assert.strictEqual(await prisma.user.count({ where: { id: userId } }), 1);
  });

  test("the rate-limit script counts and expires its windows the same on a real Redis", async () => {
    const userId = newUserId();
    const buckets = [
      { key: `credits_api:rl:it:${userId}:a`, limit: 2 },
      { key: `credits_api:rl:it:${userId}:b`, limit: 5 },
    ];
    const nowMs = Date.now();
    await consume(redis, buckets, 60, nowMs);
    await consume(redis, buckets, 60, nowMs);
    const third = await consume(redis, buckets, 60, nowMs);
    assert.deepStrictEqual(
      third.map((r) => [r.count, r.allowed]),
      [
        [3, false],
        [3, true],
      ],
    );

    const nowSeconds = Math.floor(nowMs / 1000);
    const ttl = await redis.ttl(`${buckets[0].key}:${nowSeconds - (nowSeconds % 60)}`);
    assert.ok(ttl > 0 && ttl <= 60, `ttl ${ttl}`);
  });

  test("the HTTP API end to end on real Postgres and Redis", async () => {
    const apiKey = `pck_${randomBytes(32).toString("base64url")}`;
    const rotatedKey = `pck_${randomBytes(32).toString("base64url")}`;
    const userId = await seedUser(1000);
    const integrations = JSON.stringify([{ name: "it", keys: [apiKey, rotatedKey], operations: ["read", "add", "deduct", "set", "reset"] }]);

    const app = express();
    app.set("trust proxy", 1);
    app.use(bodyParser.json({ limit: "1mb" }));
    app.use(
      "/credits/v1",
      createCreditsApiRouter(parseCreditsApiSettings({ integrations }), {
        prisma,
        redis,
        invalidateUser: async () => undefined,
        now: Date.now,
      }),
      creditsApiErrorHandler,
    );
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/credits/v1`;

    const call = async (method: string, path: string, headers: Record<string, string>, body?: unknown) => {
      const res = await nfetch(base + path, {
        method,
        headers: { ...headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, replayed: res.headers.get("idempotent-replayed"), body: text ? JSON.parse(text) : null };
    };

    try {
      const auth = { "X-API-Key": apiKey };
      const path = `/users/${userId}/balance`;

      // add credits 95% of the amount.
      const added = await call("POST", `${path}/add`, auth, { amount: 500, reason: "IT prize" });
      assert.deepStrictEqual([added.status, added.body], [200, { user_id: userId, credits: 1475, change: 475 }]);
      const again = await call("POST", `${path}/add`, { "X-API-Key": rotatedKey }, { amount: 500, reason: "IT prize" });
      assert.deepStrictEqual([again.status, again.replayed, again.body.credits], [200, null, 1950]);

      const short = await call("POST", `${path}/deduct`, auth, { amount: 2000 });
      assert.deepStrictEqual([short.status, short.body.error.code], [409, "insufficient_credits"]);

      const set = await call("PUT", path, auth, { credits: 50, expected_credits: 1950 });
      assert.deepStrictEqual([set.status, set.body.credits], [200, 50]);
      const reset = await call("DELETE", `${path}?expected_credits=50`, auth);
      assert.deepStrictEqual([reset.status, reset.body.credits], [200, 0]);
      assert.deepStrictEqual((await call("GET", path, auth)).body, { user_id: userId, credits: 0 });
      assert.strictEqual(await ledgerRowsOf(userId), 0);

      const fresh = newUserId();
      const created = await call("POST", `/users/${fresh}/balance/add`, auth, { amount: 100 });
      assert.deepStrictEqual([created.status, created.body.credits], [200, 95]);
      assert.strictEqual(await creditsOf(fresh), 95);
    } finally {
      (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("teardown: disconnect every client", async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
    redis.disconnect();
  });
}
