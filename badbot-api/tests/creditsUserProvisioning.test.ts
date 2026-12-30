import { test } from "node:test";
import assert from "node:assert";
import http from "http";
import type { AddressInfo } from "net";
import express from "express";
import bodyParser from "body-parser";
import nfetch from "node-fetch";
import type { PrismaClient } from "@prisma/client";
import type Redis from "ioredis";
import { FakePrisma } from "./fakes/fakePrisma";
import { FakeRedis } from "./fakes/fakeRedis";
import { parseCreditsApiSettings } from "../_utils/creditsApiConfig";
import { ensureUsers } from "../_utils/creditsUserProvisioning";
import { createCreditsApiRouter, creditsApiErrorHandler } from "../routes/credits/router";

/**
 * An id with no `users` row gets one with 0 credits on first use, on every endpoint: through the real
 * router over HTTP, with Postgres and Redis replaced by fakes.
 */

const KEY = `pck_${"k".repeat(43)}`;
const KNOWN = "123456789012345678";
const NEW_A = "223456789012345678";
const NEW_B = "323456789012345678";

let now = Date.UTC(2026, 9, 31, 12, 0, 0);
let idemSeq = 0;
const idem = () => `prov-key-${String(++idemSeq).padStart(8, "0")}`;
const balance = (userId: string, suffix = "") => `/users/${userId}/balance${suffix}`;

async function harness() {
  const settings = parseCreditsApiSettings({ integrations: KEY });
  const db = new FakePrisma();
  const redis = new FakeRedis(() => now);

  const app = express();
  app.use(bodyParser.json());
  app.use(
    "/credits/v1",
    createCreditsApiRouter(settings, {
      prisma: db as unknown as PrismaClient,
      redis: redis as unknown as Redis,
      invalidateUser: async () => undefined,
      now: () => now,
    }),
    creditsApiErrorHandler,
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/credits/v1`;

  async function call(method: string, path: string, body?: unknown) {
    const headers: Record<string, string> = { "X-API-Key": KEY, "Idempotency-Key": idem() };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await nfetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  function close() {
    return new Promise<void>((resolve) => {
      (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.();
      server.close(() => resolve());
    });
  }

  return { db, call, close };
}

type Harness = Awaited<ReturnType<typeof harness>>;

async function withHarness(fn: (h: Harness) => Promise<void>) {
  const h = await harness();
  try {
    await fn(h);
  } finally {
    await h.close();
  }
}

test("reading an id with no row creates it with 0 credits and the schema's defaults", () =>
  withHarness(async (h) => {
    const first = await h.call("GET", balance(NEW_A));
    assert.deepStrictEqual([first.status, first.body], [200, { user_id: NEW_A, credits: 0 }]);
    const row = h.db.users.get(NEW_A)!;
    assert.deepStrictEqual([row.credits, row.blacklist, row.discriminator], [0, 0, 0]);

    assert.deepStrictEqual((await h.call("GET", balance(NEW_A))).body, { user_id: NEW_A, credits: 0 });
    assert.deepStrictEqual(h.db.createAttempts, [NEW_A], "the second read found the row");
  }));

test("an existing row is never recreated or changed", () =>
  withHarness(async (h) => {
    h.db.users.set(KNOWN, { id: KNOWN, credits: 70, blacklist: 0 });
    assert.deepStrictEqual((await h.call("GET", balance(KNOWN))).body, { user_id: KNOWN, credits: 70 });
    assert.strictEqual((await h.call("POST", balance(KNOWN, "/add"), { amount: 100 })).status, 200);
    assert.deepStrictEqual(h.db.createAttempts, []);
  }));

test("every balance endpoint creates the user and then applies as usual", () =>
  withHarness(async (h) => {
    const ids = ["623456789012345678", "723456789012345678", "823456789012345678", "923456789012345678"];

    const add = await h.call("POST", balance(ids[0], "/add"), { amount: 100 });
    assert.deepStrictEqual([add.status, add.body], [200, { user_id: ids[0], credits: 95, change: 95 }]);

    const deduct = await h.call("POST", balance(ids[1], "/deduct"), { amount: 5 });
    assert.deepStrictEqual([deduct.status, deduct.body.error.code, deduct.body.error.credits], [409, "insufficient_credits", 0]);

    const set = await h.call("PUT", balance(ids[2]), { credits: 40, expected_credits: 0 });
    assert.deepStrictEqual([set.status, set.body], [200, { user_id: ids[2], credits: 40, change: 40 }]);

    const reset = await h.call("DELETE", balance(ids[3], "?expected_credits=0"));
    assert.deepStrictEqual([reset.status, reset.body], [200, { user_id: ids[3], credits: 0, change: 0 }]);

    assert.deepStrictEqual(ids.map((id) => h.db.users.has(id)), [true, true, true, true]);
  }));

test("a transfer creates a missing recipient, and a missing sender who then cannot pay", () =>
  withHarness(async (h) => {
    h.db.users.set(KNOWN, { id: KNOWN, credits: 1000, blacklist: 0 });

    const toNew = await h.call("POST", "/transfers", { from_user_id: KNOWN, to_user_id: NEW_A, amount: 100 });
    assert.strictEqual(toNew.status, 200, JSON.stringify(toNew.body));
    assert.deepStrictEqual([toNew.body.from.credits, toNew.body.to], [900, { user_id: NEW_A, credits: 95 }]);

    const fromNew = await h.call("POST", "/transfers", { from_user_id: NEW_B, to_user_id: KNOWN, amount: 100 });
    assert.deepStrictEqual([fromNew.status, fromNew.body.error.code, fromNew.body.error.credits], [409, "insufficient_credits", 0]);
    assert.ok(h.db.users.has(NEW_B));
  }));

test("a transfer between two ids with no rows creates both in one go", () =>
  withHarness(async (h) => {
    const res = await h.call("POST", "/transfers", { from_user_id: NEW_A, to_user_id: NEW_B, amount: 100 });
    assert.deepStrictEqual([res.status, res.body.error.code], [409, "insufficient_credits"]);
    assert.deepStrictEqual([h.db.users.has(NEW_A), h.db.users.has(NEW_B)], [true, true]);
  }));

test("concurrent first requests for one id create one row and every change applies", () =>
  withHarness(async (h) => {
    const results = await Promise.all(Array.from({ length: 5 }, () => h.call("POST", balance(NEW_A, "/add"), { amount: 20 })));
    assert.deepStrictEqual(results.map((r) => r.status), [200, 200, 200, 200, 200]);
    assert.strictEqual(h.db.users.get(NEW_A)!.credits, 5 * 19);
  }));

test("ensureUsers inserts only the missing ids and keeps a row someone else created first", async () => {
  const db = new FakePrisma();
  db.users.set(KNOWN, { id: KNOWN, credits: 300, blacklist: 0 });
  assert.strictEqual(await ensureUsers(db as unknown as PrismaClient, [KNOWN, NEW_A, NEW_A]), 1);
  assert.deepStrictEqual(db.createAttempts, [NEW_A], "duplicates in the request and existing rows are skipped");
  assert.strictEqual(db.users.get(KNOWN)!.credits, 300);
  assert.strictEqual(await ensureUsers(db as unknown as PrismaClient, [NEW_A]), 0);
});
