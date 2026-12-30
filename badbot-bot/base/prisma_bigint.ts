import type { Prisma } from '@prisma/client';

/**
 * `users.credits` and the `transactions` amounts are BigInt in the Prisma schema, so the client hands
 * them back as JS `bigint`. Nothing downstream is written for that: `JSON.stringify` throws on a
 * bigint (every `res.json` and Redis cache write), and `bigint + number` throws at runtime in every
 * untyped handler. Balances are capped at Number.MAX_SAFE_INTEGER (MAX_CREDITS in
 * handlers/utility/credits_amount.ts), so they convert to `number` without loss. This middleware does
 * that once, for every model query.
 *
 * The generated types still say `bigint`. Wrap a typed read in Number() — a no-op on what actually
 * arrives — and never do bigint arithmetic (`x + 1n`) on a model result.
 *
 * Raw queries are left alone: their bigints (`count(*)`, int8 columns) are converted where they are read.
 */
export function bigIntToNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    // A figure past 2^53 cannot be a number without silently changing it, and a changed balance is
    // money. Refuse loudly instead: no write path here can produce one.
    throw new RangeError(`Integer ${value} from the database is outside the safe Number range`);
  }
  return Number(value);
}

export function convertBigInts<T>(value: T): T {
  if (typeof value === 'bigint') return bigIntToNumber(value) as unknown as T;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) value[i] = convertBigInts(value[i]);
    return value;
  }
  // Plain objects only: Date, Buffer and Prisma.Decimal keep their own shape.
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) record[key] = convertBigInts(record[key]);
  }
  return value;
}

export const bigIntToNumberMiddleware: Prisma.Middleware = async (params, next) => {
  const result = await next(params);
  return params.model ? convertBigInts(result) : result;
};
