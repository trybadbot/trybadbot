import { test } from "node:test";
import assert from "node:assert";
import { redactBody, redactHeaders } from "../base/logRedaction";

test("credential headers are redacted and every other header is kept", () => {
  const headers = {
    authorization: "Bearer dashboard-secret",
    "x-api-token": "bot-secret",
    "x-api-key": "pck_secret",
    "content-type": "application/json",
    "idempotency-key": "4f8a0c1e-6c51-4bd4-9d7e-0f6f1b0c2a77",
  };

  assert.deepStrictEqual(redactHeaders(headers), {
    authorization: "[REDACTED]",
    "x-api-token": "[REDACTED]",
    "x-api-key": "[REDACTED]",
    "content-type": "application/json",
    "idempotency-key": "4f8a0c1e-6c51-4bd4-9d7e-0f6f1b0c2a77",
  });
  assert.strictEqual(headers["x-api-key"], "pck_secret", "the request's own headers must not be mutated");
});

test("credential body fields are redacted and every other field is kept", () => {
  const body = { token: "t", password: "p", secret: "s", access_token: "a", refresh_token: "r", client_secret: "c", amount: 5 };
  assert.deepStrictEqual(redactBody(body), {
    token: "[REDACTED]",
    password: "[REDACTED]",
    secret: "[REDACTED]",
    access_token: "[REDACTED]",
    refresh_token: "[REDACTED]",
    client_secret: "[REDACTED]",
    amount: 5,
  });
  assert.strictEqual(body.token, "t", "the request's own body must not be mutated");
});

test("bodies that are not plain objects pass through untouched", () => {
  const buf = Buffer.from("raw");
  assert.strictEqual(redactBody(buf), buf);
  assert.deepStrictEqual(redactBody(["a"]), ["a"]);
  assert.strictEqual(redactBody(undefined), undefined);
  assert.strictEqual(redactBody("text"), "text");
});
