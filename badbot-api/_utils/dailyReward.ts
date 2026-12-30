import moment from "moment";
import { streak_list } from "../routes/user/streaks";

// Reward arithmetic for the daily claim. Pure apart from Math.random, so the bounds it is supposed to
// enforce can actually be checked.

export const BASE_MIN = 2000;
export const BASE_SPREAD = 1000;

/** Ceiling per membership tier. A tier absent from this map gets no bonus rather than an undefined one. */
export const CREDITS_PER_TIER: Record<number, number> = {
  1001: 7000,
  1002: 10000,
  1003: 20000,
};

function randomRange(min: number, max: number) {
  return Math.floor(Math.random() * (max - min)) + min;
}

export type DailyRewardInput = {
  next_daily: Date | string | null;
  streak_count: number | null;
  membership_tier: number | null;
};

export type DailyReward = { dailyCredit: number; streak_count: number };

/**
 * Works out the reward and the resulting streak.
 *
 * Two things this exists to stop. `membership_tier` is a plain nullable Int, so a legacy or mistyped
 * value used to index the tier map to `undefined`, and `randomRange(x, undefined)` is NaN — which then
 * flowed into `credits: { increment: … }`. And a streak could push twice the base past the tier
 * ceiling, inverting randomRange's arguments so it returned a figure *above* the cap it exists to
 * enforce.
 */
export function computeDailyReward(doc: DailyRewardInput): DailyReward {
  let dailyCredit = BASE_MIN + Math.floor(Math.random() * BASE_SPREAD);
  let streak_count = 0;

  if (doc.next_daily && moment(doc.next_daily).isAfter(moment().subtract(1, "days"))) {
    streak_count = (doc.streak_count ?? 0) + 1;
    if (streak_list[streak_count - 1]) {
      dailyCredit += streak_list[streak_count - 1];
    } else {
      streak_count = 0;
    }
  }

  if (doc.membership_tier) {
    const ceiling = CREDITS_PER_TIER[doc.membership_tier];
    if (ceiling !== undefined) {
      const floor = Math.min(dailyCredit * 2, ceiling);
      dailyCredit = randomRange(floor, ceiling);
    }
  }

  return { dailyCredit, streak_count };
}

/** Nothing may write a non-integer to an Int column or hand out a non-positive reward. */
export function isGrantableReward(amount: number): boolean {
  return Number.isSafeInteger(amount) && amount >= 1;
}
