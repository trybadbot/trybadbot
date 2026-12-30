# BadBot Credits API — Developer Reference (v1)

The Credits API lets a trusted server read and change BadBot users' **credits** balances. Every call
carries one credential — an **API key** that BadBot issues to your **integration** — and names the user
it acts on by Discord user id, in the path. The key acts for every BadBot user, limited only by the
operations your integration is granted: there is no per-user login or consent step (see
[3.5](#35-security-model)).

This document is the complete contract. Field names, formats, limits, status codes and error codes are
exactly what the server implements.

---

## Contents

1. [Overview](#1-overview)
2. [Quick start](#2-quick-start)
3. [Authentication and permissions](#3-authentication-and-permissions)
4. [Conventions](#4-conventions)
5. [Endpoints](#5-endpoints)
6. [Data structures](#6-data-structures)
7. [Errors](#7-errors)
8. [Concurrency, consistency and thread-safety guarantees](#8-concurrency-consistency-and-thread-safety-guarantees)
9. [Integration guide and examples](#9-integration-guide-and-examples)
10. [Operator guide (BadBot staff)](#10-operator-guide-badbot-staff)
11. [Changelog](#11-changelog)

---

## 1. Overview

| | |
|---|---|
| Base URL — production | `https://probot.io/api/credits/v1` |
| Base URL — staging | `https://api-staging.probot.io/credits/v1` |
| Protocol | HTTPS, JSON (UTF-8) |
| Audience | Server-to-server only. Browsers cannot call it (see [4.10](#410-cors-and-browsers)). |
| Currency unit | BadBot credits, whole numbers only |

**What you can do** (each operation must be granted to your integration — see [3.1](#31-integrations-and-api-keys))

| Operation | Grant | Endpoint |
|---|---|---|
| Read a user's balance | `read` | `GET /users/{user_id}/balance` |
| Add credits | `add` | `POST /users/{user_id}/balance/add` |
| Deduct credits (never below 0) | `deduct` | `POST /users/{user_id}/balance/deduct` |
| Set the balance to an exact value (compare-and-set) | `set` | `PUT /users/{user_id}/balance` |
| Reset the balance to 0 (compare-and-set) | `reset` | `DELETE /users/{user_id}/balance` |

**The user is named in the path.** `{user_id}` is the user's Discord user id. An operation acts on
exactly the user its path names, and only if that user already has a BadBot account: the API never
creates one (see [3.2](#32-naming-the-user)).

**Every change is visible to the user.** Each change is written to the user's BadBot credit history
(the ledger the dashboard shows), labelled `Credits API (<operation>, <your integration>)` plus your
optional reason.

---

## 2. Quick start

```bash
API=https://probot.io/api/credits/v1
KEY=pck_...                       # your API key — server-side secret
USER_ID=123456789012345678        # the user's Discord user id

# 1. Read the balance
curl -s "$API/users/$USER_ID/balance" -H "X-API-Key: $KEY"
# → 200 {"user_id":"123456789012345678","credits":1000}

# 2. Add 500 credits (retry-safe: reuse the same Idempotency-Key on every retry)
curl -s -X POST "$API/users/$USER_ID/balance/add" \
  -H "X-API-Key: $KEY" \
  -H "Idempotency-Key: 4f8a0c1e-6c51-4bd4-9d7e-0f6f1b0c2a77" \
  -H "Content-Type: application/json" \
  -d '{"amount": 500, "reason": "Tournament prize"}'
# → 200 {"user_id":"…","credits":1475,"transaction":{…},"idempotent_replay":false}
```

---

## 3. Authentication and permissions

### 3.1 Integrations and API keys

BadBot registers each integrator as an **integration** with:

- a **name** (for example `arena`), shown to users in their credit history next to every change you make;
- one or more **API keys** (several only while a key is being rotated);
- the **operations** you are granted: any of `read`, `add`, `deduct`, `set`, `reset`, `transfer`.

An integration can also be configured from nothing but its API key. It is then named `default` and is
granted every operation.

| Credential | Header | Identifies | Issued by | Lifetime |
|---|---|---|---|---|
| API key | `X-API-Key: <key>` | Your integration | BadBot staff, out of band | Until BadBot removes it (3.4) |

- **Every** request needs the API key, and it is checked on every request. It is the only credential:
  there is no user token and no login step.
- An operation your integration was not granted answers `403 operation_not_allowed`.
- API keys have one format: `pck_` followed by 43 base64url characters (47 characters in total).

### 3.2 Naming the user

Every endpoint acts on the user named by `{user_id}` in its path: that user's Discord user id, a
snowflake of 17–20 decimal digits.

- A `user_id` that is not 17–20 digits answers `400 invalid_request` with the message
  `The request path is invalid.` and `"details": [{ "field": "user_id", "issue": "must be a Discord user id" }]`.
  A path that is not valid percent-encoding answers the same code and message, without `details`.
- `282859044593598464` is BadBot's own account, the other side of every ledger row (10.6). It is refused
  for every operation, reads included, with the same message and
  `"details": [{ "field": "user_id", "issue": "must not be BadBot's own account" }]`; the request never
  reaches the per-user rate limit or the database.
- The user does not need a BadBot account yet. When the id has none, the API creates the account with a
  balance of 0 and carries on: a read answers `0`, an add credits the new account, a deduct answers
  `409 insufficient_credits`, and so on. A transfer creates whichever of its two users is missing.
- The id is **not** checked with Discord: any `user_id` that passes the format check above gets an
  account. Establishing that it belongs to a real user is your responsibility (3.5).
- A restricted (blacklisted) account answers `403 account_restricted` on reads (5.1) and transfers (5.6).
  Administrative changes (add, deduct, set, reset) still apply to it.
- Every success response echoes the `user_id` the path named.

### 3.3 Order of checks

The API checks every request in this order and answers with the first check that fails, so a request
with several problems gets the error of the earliest one:

1. The API is enabled on this server — otherwise `503 credits_api_disabled`.
2. `X-API-Key` is a valid key — otherwise `401 invalid_api_key`.
3. The key is within its per-key rate limit — otherwise `429 rate_limited` with `"limit": "key"`.
4. The path is a Credits API endpoint and accepts the method — otherwise `404 not_found` or
   `405 method_not_allowed`.
5. Your integration is granted the operation — otherwise `403 operation_not_allowed`.
6. `{user_id}` is a Discord user id other than BadBot's own account — otherwise `400 invalid_request` (3.2).
7. The user is within the per-user rate limit — otherwise `429 rate_limited` with `"limit": "user"`.
   From this step on, every response carries the `X-RateLimit-*` headers (4.3).
8. The endpoint itself: the `Idempotency-Key` (changes only), then the body or query string, then the
   user's account — created first if the id has none (3.2) — then `403 account_restricted` on reads and
   transfers, and the balance.

A body that cannot be parsed is refused before any of these (4.1).

### 3.4 Revocation

| How | Effect |
|---|---|
| BadBot removes your API key | The key stops working: every request with it answers `401 invalid_api_key`. |
| BadBot rotates your API key | The old and new keys both work until BadBot removes the old one (10.4). |
| BadBot withdraws an operation from your integration | Requests for that operation answer `403 operation_not_allowed`. |
| BadBot restricts a user's account | Reads and new transfers for that user answer `403 account_restricted`; add, deduct, set and reset still apply. |

Changes to an integration's keys and operations take effect when BadBot restarts the API. Removing a key
is the only way to revoke it: no request revokes a key, and keys do not expire.

### 3.5 Security model

- **The API key acts for every BadBot user.** A request names its user in the path, and the API acts on
  whichever user it names: nothing ties a key to particular users, and no user consents to an
  integration. Whoever holds a key can perform every operation its integration is granted (3.1) on any
  user's balance, and those operations are the only limit on a key.
- **You vouch for every `user_id` you send.** The API cannot tell whether the user you name is the one
  you are acting for. Establishing that — signing your users in, mapping your accounts to Discord user
  ids — is your integration's job, and a mistake there moves the wrong user's credits.
- **Keys belong on your server.** Never put a key in a browser, a mobile app, a game client, a Discord bot
  shipped to others, or a repository. Protect it like a payment credential, ask BadBot to grant only the
  operations you need, and report a leak immediately: BadBot removing the key (3.4) is the only way to
  stop it.
- **At rest.** BadBot stores no credential for this API: API keys exist only in the API's configuration,
  are compared in constant time, and appear in BadBot's logs only as a 16-character fingerprint.
- **In logs.** `X-API-Key` is redacted from BadBot's request logs.
- **Responses** carry `Cache-Control: no-store`.

---

## 4. Conventions

### 4.1 Requests

- Request bodies are JSON with `Content-Type: application/json`, at most **1 MB**.
- Bodies are **strict**: an unknown field is rejected with `400 invalid_request`, so a typo such as
  `"amout"` can never be silently ignored.
- Numbers must be JSON numbers, not strings (`"amount": 100`, not `"amount": "100"`).
- `DELETE /users/{user_id}/balance` takes its parameters in the **query string**; a body is ignored.
- A body that cannot be parsed is refused before the API key is checked (`400 invalid_json`,
  `413 payload_too_large`, `415 invalid_request`).

### 4.2 Request headers

| Header | Required on | Value |
|---|---|---|
| `X-API-Key` | every request | your API key |
| `Idempotency-Key` | every change: `POST /users/{user_id}/balance/add` and `/deduct`, `PUT` and `DELETE /users/{user_id}/balance` | 8–128 characters from `A–Z a–z 0–9 . _ : -` |
| `Content-Type` | requests with a body | `application/json` |

### 4.3 Response headers

| Header | When | Meaning |
|---|---|---|
| `X-Request-Id` | every response | UUID of this request; also `request_id` in every error body. Quote it to BadBot support. |
| `Cache-Control: no-store` | every response | Never cache responses. |
| `X-RateLimit-Limit` | requests that reach the per-user limit (3.3, step 7) | Your per-user budget for the current window. |
| `X-RateLimit-Remaining` | requests that reach the per-user limit | Requests left in the current window for this user. |
| `X-RateLimit-Reset` | requests that reach the per-user limit | Seconds until the current window ends. |
| `Retry-After` | `429`, and `503 service_unavailable` | Seconds to wait before retrying. |
| `Idempotent-Replayed: true` | a replayed change | This response repeats an earlier request's result (4.5). |
| `Allow` | `405` | The methods the path accepts. |

### 4.4 Amounts and limits

| Rule | Value |
|---|---|
| Credits are | whole numbers (integers) |
| `amount` (add, deduct) | 1 … 9,007,199,254,740,991 |
| `credits`, `expected_credits` (set, reset) | 0 … 9,007,199,254,740,991 |
| Maximum balance | 9,007,199,254,740,991 (`409 balance_limit_exceeded` beyond it) |

The ceiling is 2^53 − 1 (`Number.MAX_SAFE_INTEGER`), the largest whole number a JSON parser that reads
numbers as doubles keeps exact. Balances can pass 2,147,483,647, so store them in a 64-bit integer
(`bigint`/`int64`/`long`), not a 32-bit one.
| Minimum balance | 0 — a deduction is refused (`409 insufficient_credits`) rather than going below it |

A few old accounts hold a negative balance from historical data. `GET /users/{user_id}/balance` reports
it as it is; such a balance cannot be set or reset through this API (`expected_credits` cannot be negative).

### 4.5 Idempotency (safe retries)

Every operation that changes a balance requires an `Idempotency-Key`. It is what makes retries safe:

- **Same key, same request → applied once.** Repeating a request whose key already succeeded does not
  change the balance again. You get `200` with the **original** `transaction`, the header
  `Idempotent-Replayed: true`, `"idempotent_replay": true`, and `credits` set to the balance **now**.
- **Same key, different request → `409 idempotency_key_reused`.** "Different" means any difference in
  operation, `amount`, `credits`, `expected_credits` or `reason`.
- **Concurrent duplicates are safe.** If the same request arrives several times at once, exactly one
  applies and the others are answered as replays.
- **Scope: your integration and the user, for good.** A key is remembered permanently for the user it was
  used for, within your integration — across all of your integration's API keys, so a retry still
  deduplicates after a key rotation. Other integrations' keys never collide with yours.
- **Only successful changes are recorded.** A request that failed (any `4xx`, or a `5xx`/timeout before
  it committed) recorded nothing: retrying with the same key evaluates it afresh.
- **No-op changes are not recorded.** A `PUT` or `DELETE` on `/users/{user_id}/balance` whose target
  equals the current balance changes nothing, returns `"transaction": null`, and records nothing; a retry
  re-checks `expected_credits`.
- **A replay always tells you what happened**, even if the account was restricted after the change applied.
- **Rule of thumb:** create the key once per *business operation* and store it with that operation (a
  UUID v4, or an id of your own such as `match-81723-entry-fee`), then reuse it for every retry —
  including retries after your own process restarts. On a network error, timeout, `429` or `5xx`,
  retry with the **same** key.

### 4.6 Reasons

Changes accept an optional `reason`, shown to the user in their BadBot credit history.

| Rule | Value |
|---|---|
| Type | string or `null` (or omitted) |
| Length | 1–100 UTF-16 code units after trimming surrounding whitespace (most characters count 1; an emoji counts 2 or more) |
| Refused | control characters; line and paragraph separators; invisible formatting characters (bidirectional overrides, zero-width spaces, Hangul fillers and other default-ignorable characters); private-use and unassigned code points |
| Allowed | any other Unicode, including emoji with joiners and variation selectors |
| Stored as | `Credits API (<operation>, <integration>): <reason>` — or without `: <reason>` when omitted |

### 4.7 Rate limits

Windows are fixed 60-second windows aligned to the clock.

| Limit | Counts | Default | On exceeding |
|---|---|---|---|
| Per API key | every request with a valid key | 600 / minute | `429`, `"limit": "key"` |
| Per user | requests that pass the `user_id` check (3.3), per user within your integration | 60 / minute | `429`, `"limit": "user"` |
BadBot may change the per-key and per-user limits; the `X-RateLimit-*` headers always show the per-user
budget in force. Every `429` carries `Retry-After` and names the exhausted budget in `error.limit`.

### 4.8 Errors

Every error has this shape ([section 7](#7-errors) lists every code):

```json
{
  "error": {
    "code": "insufficient_credits",
    "message": "The balance does not cover this deduction.",
    "credits": 120,
    "required": 500,
    "request_id": "0b8e9a4e-3f0c-4a1e-9f0e-6d3c1f2a7b55"
  }
}
```

Branch on `code`, never on `message` (developer-facing English that may change). Errors from proxies in
front of BadBot (for example an HTML `502`) do not have this shape; treat any `5xx` as retryable.

### 4.9 Responses are never cached

Every response from the API, success or error, carries `Cache-Control: no-store`.

### 4.10 CORS and browsers

The API is server-to-server only. Browsers cannot send `X-API-Key` cross-origin to it (their CORS
preflight `OPTIONS` requests are answered without data), and you must never ship an API key to a browser
or client application: it acts for every BadBot user (3.5).

---

## 5. Endpoints

All paths are relative to the base URL, and `{user_id}` is the Discord user id of the user the request
acts on (3.2). Unknown paths answer `404 not_found`; a known path with the wrong method answers
`405 method_not_allowed` with an `Allow` header. The errors listed per endpoint are in addition to these,
which every endpoint can answer: `400 invalid_request` (a `user_id` that is not a Discord user id, or is
BadBot's own account), `401 invalid_api_key`, `429 rate_limited`, `503 service_unavailable`,
`503 credits_api_disabled`, `500 internal_error`. Section 3.3 gives the order in which they are checked.

### 5.1 `GET /users/{user_id}/balance` — read the balance

Requires the `read` grant. Reads the balance directly from BadBot's database (never a cache), so it
reflects every committed change, including ones made a moment ago. Takes no parameters besides
`{user_id}`; any query string is ignored.

**Headers:** `X-API-Key`. **Success — `200 OK`:** a [`Balance`](#61-balance).

```bash
curl -s "$API/users/$USER_ID/balance" -H "X-API-Key: $KEY"
```

```json
{ "user_id": "123456789012345678", "credits": 1500 }
```

**Errors:** `403 operation_not_allowed`, `403 account_restricted`, `404 user_not_found`.

### 5.2 `POST /users/{user_id}/balance/add` — add credits

Requires the `add` grant.

**Headers:** `X-API-Key`, `Idempotency-Key`, `Content-Type: application/json`.

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `amount` | integer | yes | 1 … 9,007,199,254,740,991 |
| `reason` | string \| null | no | See 4.6 |

A **5% tax is withheld** from every add: the user receives `amount` × 95%, rounded down (so `amount: 500`
credits 475 and `amount: 1` credits nothing and records no transaction). `transaction.change` is what
the user actually received.

**Success — `200 OK`:** a [`MutationResponse`](#62-mutationresponse).

```bash
curl -s -X POST "$API/users/$USER_ID/balance/add" \
  -H "X-API-Key: $KEY" \
  -H "Idempotency-Key: 7d9b3c1a-1f2e-4c5d-8a9b-0c1d2e3f4a5b" \
  -H "Content-Type: application/json" \
  -d '{"amount": 500, "reason": "Tournament prize"}'
```

```json
{
  "user_id": "123456789012345678",
  "credits": 1475,
  "transaction": {
    "id": "5b2f1c9e-8a7d-8e3f-9c1b-4d6e8f0a2b3c",
    "operation": "add",
    "change": 475,
    "balance_before": 1000,
    "balance_after": 1475,
    "reason": "Tournament prize",
    "created_at": "2026-10-31T16:00:00.123Z"
  },
  "idempotent_replay": false
}
```

**Errors:** `400 invalid_request` / `invalid_json` / `idempotency_key_required` / `invalid_idempotency_key`,
`403 operation_not_allowed`, `404 user_not_found`,
`409 balance_limit_exceeded` (the result would exceed 9,007,199,254,740,991; body carries `credits` and
`max_credits`), `409 idempotency_key_reused`, `413 payload_too_large`.

### 5.3 `POST /users/{user_id}/balance/deduct` — deduct credits

Requires the `deduct` grant. Deducts `amount` only if the balance covers it; it never goes below 0.

**Headers and body:** as `POST /users/{user_id}/balance/add`. **Success — `200 OK`:** a
[`MutationResponse`](#62-mutationresponse) (`change` is negative).

```bash
curl -s -X POST "$API/users/$USER_ID/balance/deduct" \
  -H "X-API-Key: $KEY" \
  -H "Idempotency-Key: match-81723-entry-fee" \
  -H "Content-Type: application/json" \
  -d '{"amount": 200, "reason": "Arena entry fee"}'
```

```json
{
  "user_id": "123456789012345678",
  "credits": 1300,
  "transaction": {
    "id": "0e4b8f1a-2c3d-8e5f-a6b7-c8d9e0f1a2b3",
    "operation": "deduct",
    "change": -200,
    "balance_before": 1500,
    "balance_after": 1300,
    "reason": "Arena entry fee",
    "created_at": "2026-10-31T16:01:10.456Z"
  },
  "idempotent_replay": false
}
```

**Errors:** as add, plus **`409 insufficient_credits`** — the balance does not cover `amount`; nothing
changed. The body carries `credits` (the balance it was judged against) and `required`.

### 5.4 `PUT /users/{user_id}/balance` — set an exact balance (compare-and-set)

Requires the `set` grant. Sets the balance to `credits`, but only if it currently equals
`expected_credits`. If anything changed the balance since you read it, nothing is written and you get
`409 balance_conflict` with the current balance — a concurrent change is never silently overwritten.

**Headers:** `X-API-Key`, `Idempotency-Key`, `Content-Type: application/json`.

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `credits` | integer | yes | 0 … 9,007,199,254,740,991 — the new balance |
| `expected_credits` | integer | yes | 0 … 9,007,199,254,740,991 — the balance you believe it has now |
| `reason` | string \| null | no | See 4.6 |

**Success — `200 OK`:** a [`MutationResponse`](#62-mutationresponse); `transaction.change` is
`credits − expected_credits`. If `credits` equals the current balance nothing is written and
`transaction` is `null`.

```bash
curl -s -X PUT "$API/users/$USER_ID/balance" \
  -H "X-API-Key: $KEY" \
  -H "Idempotency-Key: season-7-migration-123456789012345678" \
  -H "Content-Type: application/json" \
  -d '{"credits": 2000, "expected_credits": 1300, "reason": "Season 7 migration"}'
```

**Errors:** `400`, `403 operation_not_allowed`, `404 user_not_found`,
**`409 balance_conflict`** (body carries `credits`, the current balance), `409 idempotency_key_reused`, `413`.

### 5.5 `DELETE /users/{user_id}/balance` — reset the balance to 0 (compare-and-set)

Requires the `reset` grant. Sets the balance to 0, but only if it currently equals `expected_credits`.

**Headers:** `X-API-Key`, `Idempotency-Key`. No body.

**Query parameters** (each at most once; unknown parameters are rejected)

| Parameter | Required | Rules |
|---|---|---|
| `expected_credits` | yes | Decimal digits only, 0 … 9,007,199,254,740,991 |
| `reason` | no | URL-encoded; see 4.6 |

**Success — `200 OK`:** a [`MutationResponse`](#62-mutationresponse) with `operation: "reset"`.

```bash
curl -s -X DELETE "$API/users/$USER_ID/balance?expected_credits=2000&reason=Season%20reset" \
  -H "X-API-Key: $KEY" \
  -H "Idempotency-Key: season-8-reset-123456789012345678"
```

**Errors:** as `PUT /users/{user_id}/balance`.

### 5.6 `POST /transfers` — transfer credits between two users

Requires the `transfer` grant. Moves credits from one user to another and withholds a **5% tax**
automatically: the sender is debited the full `amount`, the recipient receives `amount` minus the tax
(the recipient's share is rounded down, so the tax is rounded up), and the tax is removed from circulation.
Both balances change in one database transaction, so a transfer either happens completely or not at all.

**Headers:** `X-API-Key`, `Idempotency-Key`, `Content-Type: application/json`. The key is scoped to the
integration and the sender, as in 4.5.

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `from_user_id` | string | yes | A Discord user id (the sender) |
| `to_user_id` | string | yes | A Discord user id (the recipient); must differ from `from_user_id` |
| `amount` | integer | yes | 2 … 9,007,199,254,740,991; what the sender pays, tax included. Below 2 nothing would be left after the tax |
| `reason` | string \| null | no | See 4.6 |

Neither user may be BadBot's own account `282859044593598464`. Unknown fields are rejected.

**Success — `200 OK`**

```bash
curl -s -X POST "$API/transfers" \
  -H "X-API-Key: $KEY" \
  -H "Idempotency-Key: trade-8812-settlement" \
  -H "Content-Type: application/json" \
  -d '{"from_user_id": "123456789012345678", "to_user_id": "223456789012345678", "amount": 200, "reason": "Trade"}'
```

```json
{
  "transaction": {
    "id": "5b2f1c9e-8a7d-8e3f-9c1b-4d6e8f0a2b3c",
    "operation": "transfer",
    "from_user_id": "123456789012345678",
    "to_user_id": "223456789012345678",
    "amount": 200,
    "tax": 10,
    "received": 190,
    "reason": "Trade",
    "created_at": "2026-11-18T16:00:00.123Z"
  },
  "from": { "user_id": "123456789012345678", "credits": 800 },
  "to": { "user_id": "223456789012345678", "credits": 240 },
  "idempotent_replay": false
}
```

A replay answers with the original `transaction` and both users' balances as they are now, and the
`Idempotent-Replayed: true` header. The ledger row is `from` sender, `to` recipient, `credits` = `amount`,
`tax` = the tax, so the dashboard shows the recipient `credits - tax`. The request counts against the
per-user rate limit (4.7) of **both** users.

**Errors:** `400 invalid_request` / `invalid_json` / `idempotency_key_required` / `invalid_idempotency_key`,
`403 operation_not_allowed`, `403 account_restricted` and `404 user_not_found` (either user; the body
carries the `user_id` concerned), `409 insufficient_credits` (the sender's balance is below `amount`; body
carries `credits` and `required`), `409 balance_limit_exceeded` (the recipient would exceed
9,007,199,254,740,991), `409 idempotency_key_reused`, `413 payload_too_large`, `429 rate_limited`.

---

## 6. Data structures

All ids (`user_id`) are Discord snowflakes **as strings** (they exceed JavaScript's safe integer range).
All timestamps are ISO 8601 in UTC with milliseconds (`2026-10-31T16:00:00.000Z`).

### 6.1 `Balance`

| Field | Type | Description |
|---|---|---|
| `user_id` | string | The user the path names |
| `credits` | integer | Current balance |

### 6.2 `MutationResponse`

| Field | Type | Description |
|---|---|---|
| `user_id` | string | The user the path names |
| `credits` | integer | The balance **at the time of this response** (on a replay: the balance now, not after the original request) |
| `transaction` | [`Transaction`](#63-transaction) \| null | The change applied, or `null` when nothing changed (a `set`/`reset` to the current value) |
| `idempotent_replay` | boolean | `true` if this response repeats an earlier request with the same `Idempotency-Key` |

### 6.3 `Transaction`

| Field | Type | Description |
|---|---|---|
| `id` | string | UUID of the ledger entry; a replay returns the same id |
| `operation` | string | `"add"`, `"deduct"`, `"set"` or `"reset"` |
| `change` | integer | Signed change: positive credited, negative debited (never 0) |
| `balance_before` | integer | Balance immediately before this change |
| `balance_after` | integer | Balance immediately after this change |
| `reason` | string \| null | The reason you supplied |
| `created_at` | string | When the change was committed |

### 6.4 `Error`

| Field | Type | Present | Description |
|---|---|---|---|
| `error.code` | string | always | Machine-readable code (section 7) |
| `error.message` | string | always | Developer-facing English description |
| `error.request_id` | string | always | Same as the `X-Request-Id` header |
| `error.details` | array of `{ field, issue }` | `invalid_request` from validation | One entry per problem; `field` is the offending field (`user_id` for the path), or `"body"`/`"query"` for the whole input |
| `error.credits` | integer | `insufficient_credits`, `balance_conflict`, `balance_limit_exceeded` | The balance the request was judged against |
| `error.required` | integer | `insufficient_credits` | The amount requested |
| `error.max_credits` | integer | `balance_limit_exceeded` | 9007199254740991 |
| `error.operation` | string | `operation_not_allowed` | The operation your integration lacks |
| `error.limit` | string | `rate_limited` | `key` or `user` |
| `error.retry_after` | integer | `rate_limited` | Same as the `Retry-After` header |

---

## 7. Errors

| HTTP | `code` | Meaning | What to do |
|---|---|---|---|
| 400 | `invalid_request` | The path's `user_id` is not a Discord user id or is BadBot's own account, or the body/query failed validation or has unknown fields. See `details`. | Fix the request. |
| 400 | `invalid_json` | The body is not valid JSON. | Fix the request. |
| 400 | `idempotency_key_required` | A change without `Idempotency-Key`. | Add the header. |
| 400 | `invalid_idempotency_key` | `Idempotency-Key` is not 8–128 of `A–Z a–z 0–9 . _ : -`. | Fix the key. |
| 401 | `invalid_api_key` | `X-API-Key` missing or not a valid key. | Check your configuration. |
| 403 | `operation_not_allowed` | Your integration is not granted this operation. | Ask BadBot for the grant. |
| 403 | `account_restricted` | The user's BadBot account is restricted (reads and transfers only). | Do not retry. |
| 404 | `user_not_found` | The account disappeared between being created and being used (3.2); not expected in practice. | Retry once. |
| 404 | `not_found` | No such endpoint, including the paths removed on 2026-11-05 (section 11). | Check the path. |
| 405 | `method_not_allowed` | Wrong method for the path; see `Allow`. | Use an allowed method. |
| 409 | `insufficient_credits` | A deduction exceeds the balance; nothing changed. | Do not repeat the same request; act on `credits`. |
| 409 | `balance_conflict` | `expected_credits` is not the current balance; nothing changed. | Read the balance and decide again (new `Idempotency-Key`). |
| 409 | `balance_limit_exceeded` | The result would exceed 9,007,199,254,740,991; nothing changed. | Do not repeat the same request. |
| 409 | `idempotency_key_reused` | The `Idempotency-Key` was already used for a different request. | Use a new key for a new request. |
| 413 | `payload_too_large` | Body over 1 MB. | Send a smaller body. |
| 415 | `invalid_request` | Unsupported body encoding or charset. | Send UTF-8 JSON. |
| 429 | `rate_limited` | A budget is exhausted; see `limit`. | Wait `Retry-After` seconds, then retry (same `Idempotency-Key`). |
| 500 | `internal_error` | Unexpected server failure. | Retry with the same `Idempotency-Key`; report `request_id` if it persists. |
| 503 | `service_unavailable` | A dependency (database, Redis) is unavailable, or the balance was locked too long. Nothing was left half-applied. | Wait `Retry-After` seconds, retry with the same `Idempotency-Key`. |
| 503 | `credits_api_disabled` | The API is switched off on this server. No `Retry-After`. | Contact BadBot. |

**Never** repeat a `4xx` other than `429` without changing the request. **Always** retry `429`, any
`5xx` (including proxy errors that are not JSON) and network errors with the **same** `Idempotency-Key`:
the key guarantees the change applies at most once, whether or not the first attempt reached the database.

---

## 8. Concurrency, consistency and thread-safety guarantees

The API runs on many server processes at once, and the same balance is also changed by BadBot itself
(transfers between users, store purchases, daily rewards). These guarantees hold:

1. **Atomicity.** Each change and its ledger entry commit in one database transaction: both are recorded
   or neither is. A failure at any point leaves the balance untouched.
2. **Per-user serialization.** Every Credits API change takes an exclusive lock on the user's account row,
   and BadBot's own transfers, store purchases and daily rewards change balances with conditional writes
   on that same row. Changes to one balance therefore apply one at a time, each against the latest
   committed balance, with no lost updates between them. Two staff-only paths are not covered: a BadBot
   moderator setting a balance by hand, and moving a membership account to another user; either may
   overwrite a concurrent change.
3. **No overdraft.** A deduction is checked and applied under the lock; if the balance does not cover it,
   nothing changes (`409 insufficient_credits`). No number of concurrent deductions takes a balance below 0.
4. **No overflow.** `add` and `set` never take a balance above 9,007,199,254,740,991.
5. **Compare-and-set.** `PUT` and `DELETE /users/{user_id}/balance` apply only if the balance equals
   `expected_credits` at the moment of writing. Of several concurrent compare-and-set requests made from the same reading,
   exactly one succeeds; the rest get `409 balance_conflict` with the new value.
6. **Exactly-once with idempotency keys.** A change is recorded at most once per (integration, user,
   `Idempotency-Key`), including when duplicates arrive concurrently on different servers. The
   idempotency record *is* the ledger entry, committed with the balance change, so the two never disagree.
7. **Bounded waiting.** A change waits at most 3 seconds for the user's balance lock; past that it is
   abandoned with `503 service_unavailable` and nothing is written.
8. **Read-your-writes.** `GET /users/{user_id}/balance` reads the database directly: after a change
   returns, every later read of that balance from any server reflects it. BadBot's own caches are cleared
   after each change on a best-effort basis (and again when the change is replayed); if that fails,
   BadBot's Discord commands and dashboard may show the old balance for up to an hour, while this API
   never does.
9. **Accurate history.** Each ledger entry records the exact balance before and after its change, read
   under the lock.

**Not provided:** operations spanning several users other than `POST /transfers` (e.g. escrow/holds), and any ordering between
requests for different users. Within one user, concurrent requests apply in the order they acquire the
lock, which is not necessarily the order you sent them.

These guarantees are verified by an automated suite against a real PostgreSQL database and Redis: 100
concurrent deductions across 4 server processes, concurrent duplicate idempotency keys within and across
integrations, concurrent compare-and-set, concurrent adds at the ceiling, API changes interleaved with
BadBot's own transfers on the same accounts, and a held lock timing out.

---

## 9. Integration guide and examples

### 9.1 Recommended flow

1. Know which BadBot user each operation is for, by Discord user id. The API acts on whatever `user_id`
   you send, so establish on your side that it belongs to the user you are serving — for example with a
   Discord sign-in of your own (3.5).
2. Call the balance endpoints with `X-API-Key` and that id in the path.
3. A user with no BadBot account yet is created with 0 credits on first use (3.2), so make sure every
   `user_id` you send is right: a mistyped id gets an account of its own.
4. Give every change an `Idempotency-Key` stored with your own operation, and retry `429`, `5xx` and
   network failures with the same key.

### 9.2 Node.js / TypeScript client (Node 18+, no dependencies)

```ts
import { randomUUID } from "node:crypto";

const BASE_URL = "https://probot.io/api/credits/v1";
const API_KEY = process.env.BADBOT_CREDITS_API_KEY!; // server-side secret

export interface Transaction {
  id: string;
  operation: "add" | "deduct" | "set" | "reset";
  change: number;
  balance_before: number;
  balance_after: number;
  reason: string | null;
  created_at: string;
}
export interface MutationResponse {
  user_id: string;
  credits: number;
  transaction: Transaction | null;
  idempotent_replay: boolean; // true: an earlier request with this key already did this
}

export class CreditsApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly body: any) {
    super(`${status} ${code}: ${message}`);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const retryable = (status: number) => status === 429 || status >= 500;

// The id becomes part of the path, so nothing but a Discord user id may reach it.
function balancePath(userId: string): string {
  if (!/^[0-9]{17,20}$/.test(userId)) throw new TypeError("userId must be a Discord user id (17-20 digits)");
  return `/users/${userId}/balance`;
}

async function request<T>(
  method: string,
  path: string,
  options: { body?: unknown; idempotencyKey?: string; maxAttempts?: number } = {},
): Promise<T> {
  const headers: Record<string, string> = { "X-API-Key": API_KEY };
  if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const maxAttempts = options.maxAttempts ?? 4;

  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(BASE_URL + path, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (networkError) {
      // The request may or may not have reached BadBot: retrying with the SAME Idempotency-Key is safe.
      if (attempt >= maxAttempts) throw networkError;
      await sleep(250 * 2 ** attempt);
      continue;
    }

    const text = await res.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      // A proxy in front of BadBot (for example an HTML 502 during a restart): not the API's error shape.
    }
    if (res.ok) return body as T;

    if (retryable(res.status) && attempt < maxAttempts) {
      const retryAfter = Number(res.headers.get("Retry-After"));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 250 * 2 ** attempt);
      continue;
    }
    throw new CreditsApiError(res.status, body?.error?.code ?? "http_error", body?.error?.message ?? text.slice(0, 200), body);
  }
}

export const creditsApi = {
  balance: (userId: string) => request<{ user_id: string; credits: number }>("GET", balancePath(userId)),

  add: (userId: string, amount: number, reason?: string, idempotencyKey: string = randomUUID()) =>
    request<MutationResponse>("POST", `${balancePath(userId)}/add`, { body: { amount, reason }, idempotencyKey }),

  deduct: (userId: string, amount: number, reason?: string, idempotencyKey: string = randomUUID()) =>
    request<MutationResponse>("POST", `${balancePath(userId)}/deduct`, { body: { amount, reason }, idempotencyKey }),

  set: (userId: string, credits: number, expectedCredits: number, reason?: string, idempotencyKey: string = randomUUID()) =>
    request<MutationResponse>("PUT", balancePath(userId), {
      body: { credits, expected_credits: expectedCredits, reason },
      idempotencyKey,
    }),

  reset: (userId: string, expectedCredits: number, reason?: string, idempotencyKey: string = randomUUID()) => {
    const query = new URLSearchParams({ expected_credits: String(expectedCredits) });
    if (reason) query.set("reason", reason);
    return request<MutationResponse>("DELETE", `${balancePath(userId)}?${query}`, { idempotencyKey });
  },
};
```

### 9.3 Charging an entry fee and paying a prize

Keys come from your own ids, so a crash-and-retry of the same step reuses its key:

```ts
async function enterMatch(userId: string, matchId: string) {
  try {
    const result = await creditsApi.deduct(userId, 100, "Arena entry fee", `match-${matchId}-entry-${userId}`);
    return result.transaction !== null; // also true for a replay: the fee was taken by the first attempt
  } catch (err) {
    if (err instanceof CreditsApiError && err.code === "insufficient_credits") return false;
    throw err;
  }
}

async function payPrize(userId: string, matchId: string, prize: number) {
  // Safe to call any number of times: the prize is paid once.
  await creditsApi.add(userId, prize, "Arena prize", `match-${matchId}-prize-${userId}`);
}
```

### 9.4 Setting an exact balance safely (compare-and-set loop)

```ts
async function applyMultiplier(userId: string, multiplier: number) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { credits } = await creditsApi.balance(userId);
    const target = Math.min(Math.floor(credits * multiplier), Number.MAX_SAFE_INTEGER);
    try {
      // A new key per attempt: each attempt is a different request (its expected_credits differs).
      return await creditsApi.set(userId, target, credits, `x${multiplier} event`);
    } catch (err) {
      if (!(err instanceof CreditsApiError) || err.code !== "balance_conflict") throw err;
      // The balance moved between the read and the write; read again and recompute.
    }
  }
  throw new Error("balance kept changing; try later");
}
```

### 9.5 Checklist

- [ ] API key stored as a server-side secret; never in a browser, mobile app, game client, Discord bot
      shipped to others, or repository.
- [ ] Only the operations you need were granted to your integration.
- [ ] Every `user_id` you send is one your own system has established belongs to the user you act for.
- [ ] Every change sends an `Idempotency-Key` stored with your operation.
- [ ] Retries (`429`, any `5xx`, network errors) reuse the same `Idempotency-Key` and honour `Retry-After`.
- [ ] `401 invalid_api_key` alerts
      your operators.
- [ ] Error handling branches on `error.code`, never on `error.message`, and survives non-JSON error bodies.
- [ ] `request_id` is logged with every failure.

---

## 10. Operator guide (BadBot staff)

### 10.1 Enabling the API

The API is part of `badbot-api` and answers `503 credits_api_disabled` until it has at least one valid
integration.

1. Generate a key for the integration (256 bits; never reuse another secret):

   ```bash
   node -e "console.log('pck_' + require('crypto').randomBytes(32).toString('base64url'))"
   ```

2. Set `CREDITS_API_INTEGRATIONS` to that key in the API's Doppler config (production and staging
   separately) and restart the API pods. The value is the key itself — no quotes, no JSON:

   ```env
   CREDITS_API_INTEGRATIONS=pck_…
   ```

   That is a complete integration: named `default` and granted every operation. The startup log names the
   key's fingerprint, never the key:

   ```
   Credits API enabled: default (keys d64d207b1933d1a7; operations read, add, deduct, set, reset). Rate limits 60/min per user and 600/min per key.
   ```

3. To name the integration, narrow its operations, or configure several integrators, use the JSON form
   instead (10.2):

   ```json
   [
     {
       "name": "arena",
       "keys": ["pck_…"],
       "operations": ["read", "add", "deduct"]
     }
   ]
   ```

   which logs:

   ```
   Credits API enabled: arena (keys d64d207b1933d1a7; operations read, add, deduct). Rate limits 60/min per user and 600/min per key.
   ```

4. Give the key to the integrator over a secure channel, with this document. Whoever holds it can act on
   every BadBot user's balance within its operations (3.5), so grant only what the integration needs (10.3).

### 10.2 Configuration

| Variable | Default | Format | Effect |
|---|---|---|---|
| `CREDITS_API_INTEGRATIONS` | unset (API disabled) | An API key (`pck_…`, or several comma-separated during a rotation), or a JSON array of `{ name, keys, operations }` entries — see below | The integrations, their keys and grants |
| `CREDITS_API_RATE_LIMIT_PER_USER` | `60` | 1 … 100000 per minute (clamped; non-integers fall back to the default) | Per user, within an integration |
| `CREDITS_API_RATE_LIMIT_PER_KEY` | `600` | 1 … 100000 per minute (clamped; non-integers fall back to the default) | Per API key, all requests |

A value starting with `pck_` is the bare form: one integration named `default`, granted every operation.
Any other value is read as the JSON array, where each integration entry is:

| Field | Rules |
|---|---|
| `name` | 1–32 characters from `a–z 0–9 _ -`, starting with a letter or digit; unique. Shown to users in their credit history; keep it stable — idempotency is scoped by it. |
| `keys` | 1–5 keys, each `pck_` + 43 base64url characters, unique across all integrations |
| `operations` | non-empty subset of `read`, `add`, `deduct`, `set`, `reset`, `transfer` |

An entry carries these three fields and no other. **Fail-closed:** any malformed entry disables the whole
API, and the startup log names the problem (by integration name and position, never a key) at `ERROR`. A
field outside the three is refused as `integration #N has unknown fields: <field>`; entries written before
2026-11-05 carry one that no longer exists, and keep the API disabled until it is deleted (section 11).

### 10.3 Granting operations

`add` and `set` create credits. Grant them only to integrations that pay out, and prefer `read` +
`deduct` for integrations that only charge. Every key acts for every BadBot user (see 3.5): until it is
removed, a leaked key with `add` lets its holder credit any account, and one with `deduct`, `set` or
`reset` lets them drain any account. Every grant discloses balances — `read` directly, the others through
the `credits` their responses carry, refusals included — so withholding `read` hides nothing from a key
granted `deduct`, `set` or `reset`. The API has no per-integration mint budget or alerting; watch the
`Credits API add`/`set` log lines (10.7) for unusual volume. A bare key is granted all six operations;
narrowing them takes the JSON form (10.2).

### 10.4 Rotating a key

1. Generate a new key and add it next to the old one — `pck_new,pck_old` for a bare key, otherwise in the
   integration's `keys` — and restart.
2. Hand the integrator the new key; they switch every request to it.
3. Remove the old key; restart. The old key stops working.

Idempotency is scoped by integration name, so an integrator's in-flight retries stay deduplicated across
a rotation. Changing an integration's `name` breaks that, and starts a new attribution in users' histories.
A bare key's integration is named `default`: keep that name when moving it to the JSON form.

### 10.5 Emergency response

| Situation | Action |
|---|---|
| API key leaked | Remove it from its integration and restart. Until then it can read, and within its operations change, any user's balance. |
| An integration must stop now | Remove the integration and restart. |
| Stop all changes for one user now | Restricting (blacklisting) the user blocks only reads and transfers; add, deduct, set and reset still apply. To stop those, withdraw the operations from the integration or turn the API off. |
| Turn the API off | Unset `CREDITS_API_INTEGRATIONS` and restart. |

### 10.6 What the API stores

| Store | Key / table | Content |
|---|---|---|
| Postgres | `users.credits` | The balance (int8; BigInt in the Prisma schema). `base/prisma.ts` converts every model result to a number (`_utils/prismaBigInt.ts`); raw queries skip that, so raw reads convert with `Number()` — never compare it to a number as a BigInt |
| Postgres | `transactions` | One row per change: `from`/`to` are the user and BadBot's account `282859044593598464` (incoming changes come *from* BadBot, outgoing go *to* it); `credits` = absolute change; `balance`/`to_balance` = the user's balance after; `tax` = 0; `reason` = `Credits API (<op>, <integration>)[: <reason>]`; `id` = UUID derived from SHA-256 of the integration, the user and the `Idempotency-Key`. **Never rewrite or delete these rows: they are the idempotency record.** |
| Redis (primary) | `credits_api:rl:key:<kid>:<window>`, `credits_api:rl:user:<integration>:<user_id>:<window>` | Rate-limit counters, self-expiring |

No schema change was made: the API uses the existing `users` and `transactions` tables, and never creates
a `users` row. Nothing is written to Redis for a request without a valid API key, and no credential is
stored anywhere: API keys live only in `CREDITS_API_INTEGRATIONS`.

### 10.7 Observability

Lines come from the `CreditsApi` logger and carry `request_id`, matching the integrator's `X-Request-Id`,
except where noted.

| Log line (prefix) | Level | Meaning |
|---|---|---|
| `Credits API enabled: …` / `Credits API disabled: …` | INFO / ERROR | Startup configuration (ERROR when a `CREDITS_API_*` variable is set but the API is disabled) |
| `Credits API <add\|deduct\|set\|reset> user=… integration=… kid=… change=… balance=… transaction=…` | INFO | Every applied change |
| `Rejected N request(s) with a missing or invalid API key since the last report` | WARN | At most once a minute per process; no `request_id` of its own beyond the latest |
| `Cache invalidation failed user=…` | WARN | BadBot's caches may show the old balance for up to an hour |
| `Credits API created N user(s) among … integration=… kid=…` | INFO | Accounts were created for ids that had none (3.2) |
| `[credits-api:redis] …` / `[credits-api] database unreachable …` | ERROR | Dependency outages (answered 503); logged by the `HttpErrors` logger |

### 10.8 Verifying concurrency locally

`npm test` covers the API offline (fakes for Postgres and Redis). The concurrency guarantees are
verified against real services with a separate suite, which refuses any host but localhost and skips when
its variables are unset:

```bash
docker run -d --rm --name credits-api-it-pg -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=creditsit \
  -p 127.0.0.1:55432:5432 postgres:16-alpine
docker run -d --rm --name credits-api-it-redis -p 127.0.0.1:56379:6379 redis:7-alpine
npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > /tmp/credits-it.sql
docker exec -i credits-api-it-pg psql -U postgres -d creditsit -v ON_ERROR_STOP=1 -q < /tmp/credits-it.sql
npx tsc
CREDITS_API_IT_PG_URL=postgresql://postgres@127.0.0.1:55432/creditsit \
CREDITS_API_IT_REDIS_URL=redis://127.0.0.1:56379 \
  node dist/tests/creditsApiConcurrency.test.js
docker stop credits-api-it-pg credits-api-it-redis
```

---

## 11. Changelog

| Version | Date | Change |
|---|---|---|
| v1 | 2026-10-31 | Initial release: integrations with operation grants; token exchange and revocation; read, add, deduct, set, reset. |
| v1 | 2026-11-03 | `CREDITS_API_INTEGRATIONS` also accepts a bare API key (or several, comma-separated): one integration, `default`, granted every operation and accepting Discord tokens from any application except BadBot's own. The JSON form is unchanged. |
| v1 | 2026-11-05 | **Breaking: the API key is the only credential.** Requests carry `X-API-Key` alone and name their user in the path: `GET`, `PUT` and `DELETE /users/{user_id}/balance` and `POST /users/{user_id}/balance/add` and `/deduct` replace the `/balance` paths; `user_id` `282859044593598464`, BadBot's own ledger account, is refused for every operation with `400 invalid_request`. The old paths now answer `404 not_found`, as do the removed Discord access-token exchange and revocation (`POST`/`DELETE /auth/token`). Per-user Credits API tokens and the header that carried them are gone, and with them the error codes `invalid_token`, `invalid_discord_token`, `discord_scope_missing` and `discord_application_not_allowed`, the `429` limits `token_issuance` and `discord_rejections`, and the Discord-side `503`. The API no longer creates BadBot accounts: a user without one answers `404 user_not_found`. Every key now acts for every BadBot user within its operations (3.5). Operators: delete `discord_app_ids` from every JSON integration entry before deploying — the API refuses it as an unknown field and stays disabled while it is there; `CREDITS_API_TOKEN_TTL_SECONDS` is no longer read and can be removed. Bodies, idempotency, reasons and rate-limit defaults are unchanged. |
| v1 | 2026-11-18 | **Added `POST /transfers`** (new `transfer` grant): moves credits between two users in one transaction and withholds a 5% tax automatically. **Changed: `add` now withholds a 5% tax** — the user receives `amount` × 95%, rounded down. A bare key is granted `transfer` along with the other operations; JSON integrations must list `transfer` to use it. |
| v1 | 2026-11-27 | **Changed: accounts are created on first use.** Every endpoint, reads included, now creates the account (balance 0) for an id with none, instead of answering `404 user_not_found`. The id is not checked with Discord. No new configuration. |
