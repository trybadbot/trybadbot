import { test } from "node:test";
import assert from "node:assert";
import { Prisma } from "@prisma/client";
import { CreditsApiError, errorBody, toCreditsApiError } from "../_utils/creditsApiErrors";
import {
  AmountRequestSchema,
  MAX_CREDITS,
  parseIdempotencyKey,
  parseOrThrow,
  ResetBalanceQuerySchema,
  SetBalanceSchema,
  UserPathSchema,
} from "../validations/creditsApi";

// Code points are built at runtime so this file holds no invisible characters of its own.
const cp = (...points: number[]) => String.fromCodePoint(...points);

function rejects(fn: () => unknown, code: string) {
  assert.throws(fn, (err: unknown) => err instanceof CreditsApiError && err.code === code && err.status === 400);
}

const reasonOf = (reason: unknown) => parseOrThrow(AmountRequestSchema, { amount: 1, reason }, "body").reason;

test("amount accepts 1 through MAX_CREDITS", () => {
  assert.deepStrictEqual(parseOrThrow(AmountRequestSchema, { amount: 1 }, "body"), { amount: 1 });
  assert.deepStrictEqual(parseOrThrow(AmountRequestSchema, { amount: MAX_CREDITS }, "body"), { amount: MAX_CREDITS });
  assert.strictEqual(MAX_CREDITS, Number.MAX_SAFE_INTEGER);
  // The old int4 ceiling is an ordinary amount now.
  assert.deepStrictEqual(parseOrThrow(AmountRequestSchema, { amount: 2147483648 }, "body"), { amount: 2147483648 });
});

test("amount rejects zero, negatives, fractions, strings, overflow and absence", () => {
  for (const amount of [0, -1, 1.5, "100", MAX_CREDITS + 1, undefined, null, true]) {
    rejects(() => parseOrThrow(AmountRequestSchema, { amount }, "body"), "invalid_request");
  }
});

test("unknown fields are rejected so a typo cannot silently drop a value", () => {
  rejects(() => parseOrThrow(AmountRequestSchema, { amount: 5, amout: 5 }, "body"), "invalid_request");
});

test("a validation error names the offending field", () => {
  try {
    parseOrThrow(AmountRequestSchema, { amount: 0 }, "body");
    assert.fail("expected a throw");
  } catch (err) {
    assert.ok(err instanceof CreditsApiError);
    const details = err.extra.details as Array<{ field: string; issue: string }>;
    assert.strictEqual(details[0].field, "amount");
  }
});

test("reason is trimmed, bounded to 100 UTF-16 code units, and may be null or omitted", () => {
  assert.strictEqual(reasonOf("  Tournament prize  "), "Tournament prize");
  assert.strictEqual(reasonOf("x".repeat(100))?.length, 100);
  assert.strictEqual(reasonOf(null), null);
  assert.strictEqual(reasonOf(undefined), undefined);
  for (const reason of ["x".repeat(101), "   ", "", 5]) {
    rejects(() => reasonOf(reason), "invalid_request");
  }
});

test("reason refuses control, separator, invisible, private-use and unassigned characters", () => {
  const refused = [
    0x0000, 0x0007, 0x000a, 0x007f, // controls
    0x2028, 0x2029, // line and paragraph separators
    0x061c, 0x200e, 0x200f, 0x202a, 0x202e, 0x2066, 0x2069, // bidirectional controls
    0x200b, 0xfeff, 0x2060, 0x206a, 0x00ad, 0xe0041, // invisible format characters
    0x115f, 0x1160, 0x3164, 0xffa0, // Hangul fillers, which render as nothing
    0xe000, 0xf0000, // private use
    0x0378, // unassigned
  ];
  for (const point of refused) {
    rejects(() => reasonOf(`a${cp(point)}b`), "invalid_request");
  }
});

test("emoji keep working, including joiner sequences and variation selectors", () => {
  for (const reason of [
    `GG ${cp(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467)} ${cp(0x1f389)}`,
    `I ${cp(0x2764, 0xfe0f)} BadBot`,
    `${cp(0x1f1f8, 0x1f1e6)} Arabic: ${cp(0x0645, 0x0631, 0x062d, 0x0628, 0x0627)}`,
  ]) {
    assert.strictEqual(reasonOf(reason), reason);
  }
});

test("set balance takes credits and expected_credits, and zero is a valid value for both", () => {
  assert.deepStrictEqual(parseOrThrow(SetBalanceSchema, { credits: 0, expected_credits: 0 }, "body"), {
    credits: 0,
    expected_credits: 0,
  });
  rejects(() => parseOrThrow(SetBalanceSchema, { credits: 5 }, "body"), "invalid_request");
  rejects(() => parseOrThrow(SetBalanceSchema, { credits: MAX_CREDITS + 1, expected_credits: 0 }, "body"), "invalid_request");
  rejects(() => parseOrThrow(SetBalanceSchema, { credits: -1, expected_credits: 0 }, "body"), "invalid_request");
});

test("reset reads expected_credits from the query string as a plain whole number", () => {
  assert.deepStrictEqual(parseOrThrow(ResetBalanceQuerySchema, { expected_credits: "12" }, "query"), { expected_credits: 12 });
  assert.deepStrictEqual(parseOrThrow(ResetBalanceQuerySchema, { expected_credits: "0", reason: "Season reset" }, "query"), {
    expected_credits: 0,
    reason: "Season reset",
  });
  assert.deepStrictEqual(parseOrThrow(ResetBalanceQuerySchema, { expected_credits: "2147483648" }, "query"), { expected_credits: 2147483648 });
  assert.deepStrictEqual(parseOrThrow(ResetBalanceQuerySchema, { expected_credits: "9007199254740991" }, "query"), {
    expected_credits: MAX_CREDITS,
  });
  // 2^53 and 2^53 + 1 (which Number rounds down to 2^53) are past MAX_CREDITS; 17 digits fail the pattern.
  for (const expected_credits of [["1", "2"], "1e3", "-1", "", " 12", "12.0", "9007199254740992", "9007199254740993", "99999999999999999", undefined]) {
    rejects(() => parseOrThrow(ResetBalanceQuerySchema, { expected_credits }, "query"), "invalid_request");
  }
});

test("the path's user_id must be a Discord user id of 17 to 20 digits", () => {
  for (const user_id of ["12345678901234567", "123456789012345678", "12345678901234567890"]) {
    assert.deepStrictEqual(parseOrThrow(UserPathSchema, { user_id }, "path"), { user_id });
  }
  for (const user_id of ["1234567890123456", "123456789012345678901", "12345678901234567x", " 123456789012345678", "", undefined, 42]) {
    rejects(() => parseOrThrow(UserPathSchema, { user_id }, "path"), "invalid_request");
  }
  assert.throws(
    () => parseOrThrow(UserPathSchema, { user_id: "abc" }, "path"),
    (err: unknown) =>
      err instanceof CreditsApiError &&
      err.message === "The request path is invalid." &&
      JSON.stringify(err.extra.details) === JSON.stringify([{ field: "user_id", issue: "must be a Discord user id" }]),
  );
});

test("idempotency key: missing and malformed are distinct errors, a uuid is accepted", () => {
  rejects(() => parseIdempotencyKey(undefined), "idempotency_key_required");
  rejects(() => parseIdempotencyKey(""), "idempotency_key_required");
  rejects(() => parseIdempotencyKey("abc"), "invalid_idempotency_key");
  rejects(() => parseIdempotencyKey("a b c d e f g h"), "invalid_idempotency_key");
  rejects(() => parseIdempotencyKey("x".repeat(129)), "invalid_idempotency_key");
  rejects(() => parseIdempotencyKey(["4f8a0c1e-6c51-4bd4-9d7e-0f6f1b0c2a77"]), "invalid_idempotency_key");
  assert.strictEqual(
    parseIdempotencyKey("4f8a0c1e-6c51-4bd4-9d7e-0f6f1b0c2a77"),
    "4f8a0c1e-6c51-4bd4-9d7e-0f6f1b0c2a77",
  );
});

test("an error body carries code, message, extra fields and the request id", () => {
  const err = new CreditsApiError(409, "insufficient_credits", "Not enough credits.", { credits: 120, required: 500 });
  assert.deepStrictEqual(errorBody(err, "req-1"), {
    error: { code: "insufficient_credits", message: "Not enough credits.", credits: 120, required: 500, request_id: "req-1" },
  });
});

test("unexpected failures map to the documented statuses without leaking their text", () => {
  const own = new CreditsApiError(409, "insufficient_credits", "x");
  assert.strictEqual(toCreditsApiError(own), own);

  const badJson = Object.assign(new Error("Unexpected token } in JSON"), { type: "entity.parse.failed", status: 400, expose: true });
  assert.deepStrictEqual([toCreditsApiError(badJson).status, toCreditsApiError(badJson).code], [400, "invalid_json"]);

  const tooLarge = Object.assign(new Error("request entity too large"), { type: "entity.too.large", status: 413, expose: true });
  assert.deepStrictEqual([toCreditsApiError(tooLarge).status, toCreditsApiError(tooLarge).code], [413, "payload_too_large"]);

  for (const code of ["P1001", "P2024", "P2028", "P2034"]) {
    const dbErr = new Prisma.PrismaClientKnownRequestError("Can't reach database server at db.internal:5432", {
      code,
      clientVersion: "4.16.2",
    });
    const mapped = toCreditsApiError(dbErr);
    assert.deepStrictEqual([mapped.status, mapped.code], [503, "service_unavailable"], code);
    assert.ok(!mapped.message.includes("db.internal"));
    assert.ok(mapped.headers["Retry-After"]);
  }

  const boom = toCreditsApiError(new Error("secret host db.internal:5432"));
  assert.deepStrictEqual([boom.status, boom.code], [500, "internal_error"]);
  assert.ok(!boom.message.includes("db.internal"));
});

test("a balance lock that cannot be taken in time answers 503, other raw query failures 500", () => {
  const lockTimeout = new Prisma.PrismaClientKnownRequestError(
    "Raw query failed. Code: `55P03`. Message: `canceling statement due to lock timeout`",
    { code: "P2010", clientVersion: "4.16.2", meta: { code: "55P03", message: "canceling statement due to lock timeout" } },
  );
  const mapped = toCreditsApiError(lockTimeout);
  assert.deepStrictEqual([mapped.status, mapped.code, mapped.headers["Retry-After"]], [503, "service_unavailable", "1"]);

  const syntax = new Prisma.PrismaClientKnownRequestError("Raw query failed. Code: `42601`.", {
    code: "P2010",
    clientVersion: "4.16.2",
    meta: { code: "42601", message: "syntax error" },
  });
  assert.strictEqual(toCreditsApiError(syntax).status, 500);
});

test("every 413 is payload_too_large, and other body-parser refusals keep their status", () => {
  const tooMany = Object.assign(new Error("too many parameters"), { type: "parameters.too.many", status: 413, expose: true });
  assert.deepStrictEqual([toCreditsApiError(tooMany).status, toCreditsApiError(tooMany).code], [413, "payload_too_large"]);

  const charset = Object.assign(new Error("unsupported charset"), { type: "charset.unsupported", status: 415, expose: true });
  assert.deepStrictEqual([toCreditsApiError(charset).status, toCreditsApiError(charset).code], [415, "invalid_request"]);
});
