import { z } from "zod";
import { CreditsApiError } from "../_utils/creditsApiErrors";
import { isSnowflake } from "../_utils/snowflake";

/**
 * The largest balance, and so the largest amount. `users.credits` is int8 (BigInt in both Prisma
 * schemas), but the code carries balances as JS numbers, which stay exact only up to 2^53 - 1. Past
 * this, arithmetic on a balance would silently round, so this is the ceiling rather than the int8 max.
 */
export const MAX_CREDITS = Number.MAX_SAFE_INTEGER;
export const REASON_MAX_LENGTH = 100;

// Refused in a reason, which the dashboard shows the user verbatim: control characters and line or
// paragraph separators break the one-line history row and forge log lines; format and other
// default-ignorable characters (bidirectional overrides, zero-width spaces, Hangul fillers) render as
// nothing and let a reason read as something other than what it says; private-use and unassigned
// code points have no agreed rendering. Joiners and variation selectors stay, or emoji break.
const UNSAFE_REASON_CHARACTERS =
  /[\p{Cc}\p{Zl}\p{Zp}\p{Co}\p{Cn}]|(?![\p{Join_Control}\p{Variation_Selector}])[\p{Cf}\p{Default_Ignorable_Code_Point}]/u;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,128}$/;

const credits = (min: number) =>
  z
    .number({ required_error: "is required", invalid_type_error: "must be a number" })
    .int("must be a whole number")
    .min(min, `must be at least ${min}`)
    .max(MAX_CREDITS, `must be at most ${MAX_CREDITS}`);

const reason = z
  .string({ invalid_type_error: "must be a string" })
  .trim()
  .min(1, "must not be empty")
  .max(REASON_MAX_LENGTH, `must be at most ${REASON_MAX_LENGTH} characters`)
  .refine((value) => !UNSAFE_REASON_CHARACTERS.test(value), "must not contain control, separator, invisible, private-use or unassigned characters")
  .nullish();

// Query values arrive as strings, so this cannot be z.number(). A plain digit run only: z.coerce would
// also accept "1e3", " 12" and "0x10".
const queryCredits = z
  .string({ required_error: "is required", invalid_type_error: "must be given once, as a whole number" })
  .regex(/^\d{1,16}$/, "must be a whole number")
  .transform(Number)
  .refine((value) => value <= MAX_CREDITS, `must be at most ${MAX_CREDITS}`);

export const UserPathSchema = z.object({
  user_id: z.string().refine(isSnowflake, "must be a Discord user id"),
});

export const AmountRequestSchema = z.object({ amount: credits(1), reason }).strict();

const userId = z.string({ required_error: "is required", invalid_type_error: "must be a string" }).refine(isSnowflake, "must be a Discord user id");

export const TransferRequestSchema = z
  .object({ from_user_id: userId, to_user_id: userId, amount: credits(1), reason })
  .strict()
  .refine((body) => body.from_user_id !== body.to_user_id, { path: ["to_user_id"], message: "must differ from from_user_id" });

export const SetBalanceSchema = z
  .object({ credits: credits(0), expected_credits: credits(0), reason })
  .strict();

export const ResetBalanceQuerySchema = z.object({ expected_credits: queryCredits, reason }).strict();

export function parseOrThrow<S extends z.ZodTypeAny>(schema: S, value: unknown, where: "path" | "body" | "query"): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;

  throw new CreditsApiError(400, "invalid_request", `The request ${where} is invalid.`, {
    details: result.error.issues.map((issue) => ({ field: issue.path.join(".") || where, issue: issue.message })),
  });
}

export function parseIdempotencyKey(value: unknown): string {
  if (value === undefined || value === "") {
    throw new CreditsApiError(400, "idempotency_key_required", "This operation requires an Idempotency-Key header.");
  }
  if (typeof value !== "string" || !IDEMPOTENCY_KEY.test(value)) {
    throw new CreditsApiError(
      400,
      "invalid_idempotency_key",
      "Idempotency-Key must be 8-128 characters from A-Z, a-z, 0-9, '.', '_', ':' and '-'.",
    );
  }
  return value;
}
