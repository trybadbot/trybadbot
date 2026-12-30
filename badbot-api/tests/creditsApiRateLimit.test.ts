import { test } from "node:test";
import assert from "node:assert";
import type Redis from "ioredis";
import { FakeRedis } from "./fakes/fakeRedis";
import { DependencyUnavailableError, toCreditsApiError } from "../_utils/creditsApiErrors";
import { consume } from "../_utils/creditsApiRateLimit";

let now = Date.UTC(2026, 9, 31, 12, 0, 0);
const clock = () => now;
const asRedis = (fake: FakeRedis) => fake as unknown as Redis;

test("redis failures surface as a dependency error that answers 503", async () => {
  const fake = new FakeRedis(clock);
  fake.failing = true;

  await assert.rejects(consume(asRedis(fake), [{ key: "k", limit: 1 }], 60, now), (err: unknown) => err instanceof DependencyUnavailableError);

  const mapped = toCreditsApiError(new DependencyUnavailableError("redis", new Error("Command timed out")));
  assert.deepStrictEqual([mapped.status, mapped.code], [503, "service_unavailable"]);
});

test("consume counts each bucket independently and refuses past its limit", async () => {
  const fake = new FakeRedis(clock);
  const buckets = [
    { key: "credits_api:rl:a", limit: 2 },
    { key: "credits_api:rl:b", limit: 5 },
  ];

  await consume(asRedis(fake), buckets, 60, now);
  const second = await consume(asRedis(fake), buckets, 60, now);
  assert.deepStrictEqual(
    second.map((r) => [r.count, r.remaining, r.allowed]),
    [
      [2, 0, true],
      [2, 3, true],
    ],
  );

  const third = await consume(asRedis(fake), buckets, 60, now);
  assert.deepStrictEqual(
    third.map((r) => [r.count, r.remaining, r.allowed]),
    [
      [3, 0, false],
      [3, 2, true],
    ],
  );
  assert.ok(third.every((r) => r.resetSeconds >= 1 && r.resetSeconds <= 60));
});

test("a new window starts a fresh count", async () => {
  const fake = new FakeRedis(clock);
  const start = now;
  const bucket = [{ key: "credits_api:rl:w", limit: 1 }];

  assert.strictEqual((await consume(asRedis(fake), bucket, 60, now))[0].count, 1);
  now = start + 60_000;
  assert.strictEqual((await consume(asRedis(fake), bucket, 60, now))[0].count, 1);
  now = start;
});
