import crypto from "crypto";
import { Prisma } from "@prisma/client";
import type { PrismaClient, Transactions } from "@prisma/client";
import { MAX_CREDITS } from "../validations/creditsApi";

/** BadBot's own account: the other side of every system grant and debit (claim_daily.ts, method.ts). */
export const LEDGER_SYSTEM_ACCOUNT = "282859044593598464";

export type OperationKind = "add" | "deduct" | "set" | "reset" | "transfer";

/** Withheld from every user-to-user transfer: the sender pays the full amount, the recipient gets the rest. */
export const TRANSFER_TAX_PERCENT = 5;

/**
 * floor(amount * percent / 100), exactly. In floating point `amount * 95` passes 2^53 once amount is
 * above ~9.5e13 and the product starts rounding, so the arithmetic is done in BigInt.
 */
export function percentOfFloor(amount: number, percent: number): number {
  return Number((BigInt(amount) * BigInt(percent)) / 100n);
}

/** The recipient's share, rounded down; the tax is whatever is left of the amount. */
export function splitTransfer(amount: number): { tax: number; received: number } {
  const received = percentOfFloor(amount, 100 - TRANSFER_TAX_PERCENT);
  return { tax: amount - received, received };
}

export type CreditOperation =
  | { kind: "add"; amount: number }
  | { kind: "deduct"; amount: number }
  | { kind: "set"; credits: number; expected: number }
  | { kind: "reset"; expected: number };

export interface CreditMutation {
  userId: string;
  operation: CreditOperation;
}

/** `change` is signed: positive credited, negative debited, 0 when the balance already matched. */
export type MutationOutcome =
  | { status: "applied"; credits: number; change: number }
  | { status: "missing" }
  | { status: "insufficient" | "limit" | "conflict"; credits: number };

export type BalancePlan = { status: "ok"; after: number } | { status: "insufficient" | "limit" | "conflict" };

type LedgerRow = Pick<Transactions, "id" | "from" | "to" | "credits" | "balance" | "to_balance" | "reason" | "time">;

/**
 * The ledger row's primary key, derived from the caller's Idempotency-Key. The row *is* the
 * idempotency record: it commits in the same transaction as the balance change, so the change and the
 * record of it cannot exist without each other. Scoped by integration rather than by API key, so a
 * retry sent with a rotated key is still the same request while two integrators can never collide.
 * Formatted as a UUID (version 8, "custom") so it is valid whether the column is text or uuid.
 */
export function ledgerIdFor(integration: string, userId: string, idempotencyKey: string): string {
  const bytes = crypto
    .createHash("sha256")
    .update(`credits-api:v1:${integration}:${userId}:${idempotencyKey}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The ledger's `reason` column, which the dashboard shows the user verbatim in their credit history —
 * naming the integration, so a user can tell which service moved their credits.
 */
export function composeReason(operation: OperationKind, integration: string, reason: string | null): string {
  const label = `Credits API (${operation}, ${integration})`;
  return reason ? `${label}: ${reason}` : label;
}

const STORED_REASON = /^Credits API \((add|deduct|set|reset|transfer), ([a-z0-9][a-z0-9_-]{0,31})\)(?:: ([\s\S]+))?$/;

export function parseReason(stored: string | null): { operation: OperationKind; integration: string; reason: string | null } | null {
  const match = stored === null ? null : STORED_REASON.exec(stored);
  return match ? { operation: match[1] as OperationKind, integration: match[2], reason: match[3] ?? null } : null;
}

export function planBalance(operation: CreditOperation, before: number): BalancePlan {
  switch (operation.kind) {
    case "add":
      return before > MAX_CREDITS - operation.amount ? { status: "limit" } : { status: "ok", after: before + operation.amount };
    case "deduct":
      return before < operation.amount ? { status: "insufficient" } : { status: "ok", after: before - operation.amount };
    case "set":
      return before !== operation.expected ? { status: "conflict" } : { status: "ok", after: operation.credits };
    case "reset":
      return before !== operation.expected ? { status: "conflict" } : { status: "ok", after: 0 };
  }
}

type LockedBalance = { credits: number; blacklist: number };

/**
 * Locks one user's row until commit and returns its balance and restriction as plain numbers.
 * Raw queries return the database's own column types, not the Prisma schema's: production's `users`
 * has `credits` and `blacklist` as int8, which arrive as BigInt (0n). Left as BigInt, `0n !== 0` marks
 * every account restricted and `0n + 47` throws, so both are converted here, once, for every caller.
 */
async function lockBalanceRow(tx: Prisma.TransactionClient, userId: string): Promise<LockedBalance | null> {
  const [row] = await tx.$queryRaw<Array<{ credits: number | bigint; blacklist: number | bigint }>>`
    SELECT credits, blacklist FROM users WHERE id = ${userId} FOR UPDATE`;
  return row ? { credits: Number(row.credits), blacklist: Number(row.blacklist) } : null;
}

async function mutateInTransaction(tx: Prisma.TransactionClient, mutation: CreditMutation): Promise<MutationOutcome> {
  // Bounds the wait for the lock below. Without it a row held by a stuck transaction parks this request
  // and its pooled connection indefinitely, and enough of them starve every route on the worker.
  await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;

  // Locks the row until commit. Every other writer of this balance — this API on any pod, the bot's
  // transfers, store purchases, the daily claim — queues behind it, so the balance read here is the
  // one the write below replaces.
  const row = await lockBalanceRow(tx, mutation.userId);
  if (!row) return { status: "missing" };

  // A restricted (blacklisted) account is deliberately not checked here: administrative changes apply to
  // it like to any other. Reads and transfers still refuse it (readBalance, transferInTransaction).

  const before = row.credits;
  const plan = planBalance(mutation.operation, before);
  if (plan.status !== "ok") return { status: plan.status, credits: before };
  if (plan.after === before) return { status: "applied", credits: before, change: 0 };

  // Conditional on the balance read under the lock. It always matches while the lock holds; if the
  // lock were ever lost, this fails closed rather than overwriting a change made in between.
  const written = await tx.user.updateMany({
    where: { id: mutation.userId, credits: before },
    data: { credits: plan.after },
  });
  if (written.count !== 1) throw new Error(`credits row for ${mutation.userId} changed under its lock`);

  return { status: "applied", credits: plan.after, change: plan.after - before };
}

/**
 * Applies one administrative balance change atomically. Writes nothing but the balance: there is no
 * ledger row and therefore no idempotency record, so a repeated request is applied again.
 */
export function applyCreditMutation(prisma: PrismaClient, mutation: CreditMutation): Promise<MutationOutcome> {
  return prisma.$transaction((tx) => mutateInTransaction(tx, mutation));
}

export interface TransferRequest {
  fromUserId: string;
  toUserId: string;
  /** What the sender pays, tax included. */
  amount: number;
  integration: string;
  reason: string | null;
  idempotencyKey: string;
}

export interface TransferView {
  id: string;
  operation: "transfer";
  from_user_id: string;
  to_user_id: string;
  amount: number;
  tax: number;
  received: number;
  reason: string | null;
  created_at: string;
}

export type TransferOutcome =
  | { status: "applied"; transfer: TransferView; fromCredits: number; toCredits: number; replayed: boolean }
  | { status: "missing" | "restricted"; userId: string }
  | { status: "insufficient" | "limit"; credits: number }
  | { status: "idempotency_mismatch" };

const transferView = (row: LedgerRow & Pick<Transactions, "tax">): TransferView => ({
  id: row.id,
  operation: "transfer",
  from_user_id: row.from,
  to_user_id: row.to,
  amount: Number(row.credits),
  tax: Number(row.tax),
  received: Number(row.credits) - Number(row.tax),
  reason: parseReason(row.reason)?.reason ?? null,
  created_at: row.time.toISOString(),
});

async function transferInTransaction(tx: Prisma.TransactionClient, request: TransferRequest, ledgerId: string): Promise<TransferOutcome> {
  await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;

  // Both balances are locked in id order, whichever way the money flows: two opposite transfers between
  // the same pair would otherwise each hold one row and wait on the other.
  const rows = new Map<string, LockedBalance>();
  for (const id of [request.fromUserId, request.toUserId].sort()) {
    const row = await lockBalanceRow(tx, id);
    if (!row) return { status: "missing", userId: id };
    rows.set(id, row);
  }
  const from = rows.get(request.fromUserId)!;
  const to = rows.get(request.toUserId)!;
  const { tax, received } = splitTransfer(request.amount);

  // Before the restriction check, as in mutateInTransaction: a retry asks what became of a transfer.
  const existing = await tx.transactions.findUnique({ where: { id: ledgerId } });
  if (existing) {
    const view = transferView(existing);
    const same =
      parseReason(existing.reason)?.operation === "transfer" &&
      view.from_user_id === request.fromUserId &&
      view.to_user_id === request.toUserId &&
      view.amount === request.amount &&
      view.tax === tax &&
      view.reason === request.reason;
    if (!same) return { status: "idempotency_mismatch" };
    return { status: "applied", transfer: view, fromCredits: from.credits, toCredits: to.credits, replayed: true };
  }

  if (from.blacklist !== 0) return { status: "restricted", userId: request.fromUserId };
  if (to.blacklist !== 0) return { status: "restricted", userId: request.toUserId };
  if (from.credits < request.amount) return { status: "insufficient", credits: from.credits };
  if (to.credits > MAX_CREDITS - received) return { status: "limit", credits: to.credits };

  const fromAfter = from.credits - request.amount;
  const toAfter = to.credits + received;

  // Conditional on the balances read under the locks; fails closed if a lock were ever lost.
  const debited = await tx.user.updateMany({ where: { id: request.fromUserId, credits: from.credits }, data: { credits: fromAfter } });
  const credited = await tx.user.updateMany({ where: { id: request.toUserId, credits: to.credits }, data: { credits: toAfter } });
  if (debited.count !== 1 || credited.count !== 1) {
    throw new Error(`credits rows for ${request.fromUserId} -> ${request.toUserId} changed under their locks`);
  }

  // `credits` is the full amount and `tax` the part withheld, the shape the dashboard's transaction
  // list already reads: the recipient sees credits - tax.
  const ledgerRow = await tx.transactions.create({
    data: {
      id: ledgerId,
      from: request.fromUserId,
      to: request.toUserId,
      credits: request.amount,
      balance: fromAfter,
      to_balance: toAfter,
      tax,
      time: new Date(),
      reason: composeReason("transfer", request.integration, request.reason),
    },
  });

  return { status: "applied", transfer: transferView(ledgerRow), fromCredits: fromAfter, toCredits: toAfter, replayed: false };
}

/** Moves credits between two users atomically, at most once per (sender, Idempotency-Key). */
export async function applyCreditTransfer(prisma: PrismaClient, request: TransferRequest): Promise<TransferOutcome> {
  const ledgerId = ledgerIdFor(request.integration, request.fromUserId, request.idempotencyKey);
  const attempt = () => prisma.$transaction((tx) => transferInTransaction(tx, request, ledgerId));

  try {
    return await attempt();
  } catch (err) {
    // Same recovery as applyCreditMutation: a concurrent request with this key committed first.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return attempt();
    throw err;
  }
}

export type BalanceOutcome = { status: "ok"; credits: number } | { status: "missing" } | { status: "restricted" };

/** Read from Postgres, never a cache: the API and bot caches can trail a write by up to an hour. */
export async function readBalance(prisma: PrismaClient, userId: string): Promise<BalanceOutcome> {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { credits: true, blacklist: true } });
  if (!row) return { status: "missing" };
  if (row.blacklist !== 0) return { status: "restricted" };
  return { status: "ok", credits: Number(row.credits) };
}
