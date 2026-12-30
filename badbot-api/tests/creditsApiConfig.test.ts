import { test } from "node:test";
import assert from "node:assert";
import { describeCreditsApiSettings, keyFingerprint, matchApiKey, parseCreditsApiSettings } from "../_utils/creditsApiConfig";

const KEY_A = `pck_${"a".repeat(43)}`;
const KEY_B = `pck_${"b".repeat(43)}`;
const KEY_C = `pck_${"c".repeat(43)}`;
const ALL = ["read", "add", "deduct", "set", "reset", "transfer"];

const arena = (extra: Record<string, unknown> = {}) => ({ name: "arena", keys: [KEY_A], operations: ALL, ...extra });
const shop = (extra: Record<string, unknown> = {}) => ({ name: "shop", keys: [KEY_B], operations: ["read", "deduct"], ...extra });

function parse(integrations: unknown, extra: Record<string, string> = {}) {
  const raw = typeof integrations === "string" ? integrations : JSON.stringify(integrations);
  return parseCreditsApiSettings({ integrations: raw, ...extra });
}

test("credits api is disabled while CREDITS_API_INTEGRATIONS is unset or blank", () => {
  for (const integrations of [undefined, "", "   "]) {
    const settings = parseCreditsApiSettings({ integrations });
    assert.strictEqual(settings.enabled, false, `integrations=${JSON.stringify(integrations)}`);
    assert.deepStrictEqual(settings.keys, []);
    assert.ok(settings.problems.length > 0);
  }
});

test("one valid integration enables the api with the documented defaults", () => {
  const settings = parse([arena()]);
  assert.strictEqual(settings.enabled, true, settings.problems.join("; "));
  assert.deepStrictEqual(
    settings.keys.map((key) => [key.kid, key.secret, key.integration.name]),
    [[keyFingerprint(KEY_A), KEY_A, "arena"]],
  );
  assert.deepStrictEqual(settings.integrations, [{ name: "arena", operations: ALL }]);
  assert.strictEqual(settings.rateLimitPerUser, 60);
  assert.strictEqual(settings.rateLimitPerKey, 600);
  assert.deepStrictEqual(settings.problems, []);
});

test("several keys of one integration share it, which is how a key is rotated", () => {
  const settings = parse([arena({ keys: [KEY_A, KEY_B] })]);
  assert.strictEqual(settings.enabled, true, settings.problems.join("; "));
  assert.deepStrictEqual(
    settings.keys.map((key) => key.integration.name),
    ["arena", "arena"],
  );
  assert.strictEqual(settings.keys[0].integration, settings.keys[1].integration);
});

test("malformed JSON disables the api and the problem never quotes the input", () => {
  const settings = parse(`[{"name":"arena","keys":["${KEY_A}"]`);
  assert.strictEqual(settings.enabled, false);
  assert.ok(settings.problems.every((problem) => !problem.includes(KEY_A) && !problem.includes("pck_a")), settings.problems.join("; "));
});

test("the value must be a non-empty array of objects", () => {
  for (const value of [{}, [], [null], ["arena"], 5]) {
    assert.strictEqual(parse(value).enabled, false, JSON.stringify(value));
  }
});

test("a key that is not a generated pck_ key disables the api and is never echoed", () => {
  for (const bad of ["x".repeat(47), `pck_${"a".repeat(42)}`, `pck_${"a".repeat(42)}!`, `pck_${"a".repeat(44)}`, 42]) {
    const settings = parse([arena({ keys: [bad] })]);
    assert.strictEqual(settings.enabled, false, String(bad));
    assert.ok(settings.problems.some((problem) => problem.includes('integration "arena" key #1')), settings.problems.join("; "));
    assert.ok(settings.problems.every((problem) => !problem.includes(String(bad))));
  }
  assert.strictEqual(parse([arena({ keys: [] })]).enabled, false);
  assert.strictEqual(parse([arena({ keys: [KEY_A, KEY_B, KEY_C, `pck_${"d".repeat(43)}`, `pck_${"e".repeat(43)}`, `pck_${"f".repeat(43)}`] })]).enabled, false);
});

test("operations must be a non-empty subset of read, add, deduct, set, reset and transfer", () => {
  for (const operations of [undefined, [], ["mint"], ["read", "burn"], "read"]) {
    assert.strictEqual(parse([arena({ operations })]).enabled, false, JSON.stringify(operations));
  }
  const limited = parse([arena({ operations: ["read", "deduct", "read"] })]);
  assert.strictEqual(limited.enabled, true, limited.problems.join("; "));
  assert.deepStrictEqual(limited.integrations[0].operations, ["read", "deduct"]);
});

test("names must be valid and unique, and a key may belong to one integration only", () => {
  assert.strictEqual(parse([arena({ name: "Arena!" })]).enabled, false);
  assert.strictEqual(parse([arena({ name: "" })]).enabled, false);
  assert.strictEqual(parse([arena(), arena({ keys: [KEY_B] })]).enabled, false);
  assert.strictEqual(parse([arena(), shop({ keys: [KEY_A] })]).enabled, false);
  assert.strictEqual(parse([arena(), shop()]).enabled, true);
});

test("unknown fields are refused, and a field name that looks like a key is not echoed", () => {
  const extra = parse([arena({ scopes: ["all"] })]);
  assert.strictEqual(extra.enabled, false);
  assert.ok(extra.problems.some((problem) => problem.includes("scopes")), extra.problems.join("; "));

  const leaked = parse([arena({ [KEY_C]: true })]);
  assert.strictEqual(leaked.enabled, false);
  assert.ok(leaked.problems.every((problem) => !problem.includes(KEY_C)), leaked.problems.join("; "));
});

test("an entry still listing discord_app_ids disables the api instead of being read without its allowlist", () => {
  const settings = parse([arena({ discord_app_ids: ["111111111111111111"] })]);
  assert.strictEqual(settings.enabled, false);
  assert.ok(
    settings.problems.some((problem) => problem.includes("integration #1 has unknown fields: discord_app_ids")),
    settings.problems.join("; "),
  );
});

test("rate limits parse as integers, clamped to their documented ranges", () => {
  const settings = parse([arena()], { rateLimitPerUser: "120", rateLimitPerKey: "0" });
  assert.strictEqual(settings.rateLimitPerUser, 120);
  assert.strictEqual(settings.rateLimitPerKey, 1);
  assert.strictEqual(parse([arena()], { rateLimitPerUser: "x" }).rateLimitPerUser, 60);
});

test("matchApiKey finds the presented key and its integration, and rejects everything else", () => {
  const settings = parse([arena(), shop()]);
  assert.strictEqual(matchApiKey(settings, KEY_B)?.integration.name, "shop");
  assert.strictEqual(matchApiKey(settings, KEY_A)?.kid, keyFingerprint(KEY_A));
  assert.strictEqual(matchApiKey(settings, KEY_A.slice(0, -1)), null);
  assert.strictEqual(matchApiKey(settings, `${KEY_A}x`), null);
  assert.strictEqual(matchApiKey(settings, KEY_C), null);
  assert.strictEqual(matchApiKey(settings, ""), null);
  assert.strictEqual(matchApiKey(settings, undefined), null);
  assert.strictEqual(matchApiKey(settings, [KEY_A]), null);
});

test("matchApiKey never matches when the api is disabled", () => {
  const settings = parse([arena(), shop({ operations: ["mint"] })]);
  assert.strictEqual(settings.enabled, false);
  assert.strictEqual(matchApiKey(settings, KEY_A), null);
});

test("fingerprints are 16 lowercase hex characters, stable, and distinct per key", () => {
  assert.match(keyFingerprint(KEY_A), /^[0-9a-f]{16}$/);
  assert.strictEqual(keyFingerprint(KEY_A), keyFingerprint(KEY_A));
  assert.notStrictEqual(keyFingerprint(KEY_A), keyFingerprint(KEY_B));
});

test("the startup description names integrations, fingerprints, operations and rate limits, never a key", () => {
  const text = describeCreditsApiSettings(parse([arena({ keys: [KEY_A, KEY_C] }), shop()]));
  for (const expected of [
    "arena",
    "shop",
    keyFingerprint(KEY_A),
    keyFingerprint(KEY_B),
    keyFingerprint(KEY_C),
    "read, deduct",
    "60/min per user and 600/min per key",
  ]) {
    assert.ok(text.includes(expected), `${expected} missing from: ${text}`);
  }
  assert.ok(![KEY_A, KEY_B, KEY_C].some((key) => text.includes(key)));

  const disabled = describeCreditsApiSettings(parse([arena({ keys: ["weak"] })]));
  assert.ok(disabled.includes("disabled"), disabled);
});

test("a bare key is a complete configuration: one integration, named default, allowed every operation", () => {
  const settings = parse(KEY_A);
  assert.strictEqual(settings.enabled, true, settings.problems.join("; "));
  assert.deepStrictEqual(settings.integrations, [{ name: "default", operations: ALL }]);
  assert.deepStrictEqual(
    settings.keys.map((key) => [key.kid, key.secret, key.integration.name]),
    [[keyFingerprint(KEY_A), KEY_A, "default"]],
  );
  assert.strictEqual(parse(`  ${KEY_A}  `).enabled, true);
});

test("comma-separated bare keys share the one integration, which is how a bare key is rotated", () => {
  const settings = parse(`${KEY_A}, ${KEY_B}`);
  assert.strictEqual(settings.enabled, true, settings.problems.join("; "));
  assert.deepStrictEqual(settings.keys.map((key) => key.secret), [KEY_A, KEY_B]);
  assert.strictEqual(settings.keys[0].integration, settings.keys[1].integration);
});

test("a malformed, repeated or sixth bare key disables the api and is never echoed", () => {
  const six = [KEY_A, KEY_B, KEY_C, `pck_${"d".repeat(43)}`, `pck_${"e".repeat(43)}`, `pck_${"f".repeat(43)}`];
  const cases: Array<[string, string]> = [
    [`pck_${"a".repeat(42)}`, "CREDITS_API_INTEGRATIONS key #1 is not a generated key"],
    [`${KEY_A},pck_short!`, "CREDITS_API_INTEGRATIONS key #2 is not a generated key"],
    [`${KEY_A},${KEY_A}`, "CREDITS_API_INTEGRATIONS key #2 is already configured"],
    [six.join(","), "CREDITS_API_INTEGRATIONS needs 1-5 keys"],
  ];
  for (const [value, expected] of cases) {
    const settings = parse(value);
    assert.strictEqual(settings.enabled, false, value);
    assert.ok(settings.problems.some((problem) => problem.includes(expected)), settings.problems.join("; "));
    assert.ok(value.split(",").every((secret) => settings.problems.every((problem) => !problem.includes(secret))));
  }
});

test("the startup description of a bare key names its fingerprint and every operation, never the key", () => {
  const text = describeCreditsApiSettings(parse(KEY_A));
  for (const expected of ["default", keyFingerprint(KEY_A), ALL.join(", ")]) {
    assert.ok(text.includes(expected), `${expected} missing from: ${text}`);
  }
  assert.ok(!text.includes(KEY_A), text);
});
