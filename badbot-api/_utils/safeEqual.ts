import crypto from "crypto";

// Compares two secrets without revealing them. Hashing both sides to a fixed 32
// bytes makes the final timingSafeEqual comparison constant-time and sidesteps
// its equal-length requirement, so a length mismatch neither throws nor leaks the
// secret's length. (The hashing step itself is O(input), which only reflects the
// caller's own input.) Returns false for non-strings.
export function safeEqual(a?: string | null, b?: string | null): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}
