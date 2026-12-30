import { Request, Response, Router } from "express";
import { redis } from "../../base/redis";
import { Discounts } from "@prisma/client";
import { prisma } from "../../base/prisma";
import { getCoupons } from "../stripe/coupons";

const DiscountsHandler = Router();

const FIVE_MINS_IN_MILLISECONDS = 5 * 60 * 1000;
export const GetActiveCoupons = async (_: Request, res: Response) => {
  try {
    const dbActiveCouponsKey = `db:active_coupons`;
    const rawActiveCoupons = await redis.get(dbActiveCouponsKey);

    let activeCoupons: Array<Discounts> = [];

    try {
      if (rawActiveCoupons) {
        activeCoupons = JSON.parse(rawActiveCoupons);
      }
    } catch {
      activeCoupons = [];
    }

    if (!activeCoupons.length) {
      try {
        const dbActiveCoupons = await prisma.discounts.findMany({
          where: {
            AND: [
              { active: true },
              {
                OR: [
                  { endingDate: null },
                  { endingDate: { gte: new Date() } }
                ]
              }
            ]
          }
        });

        activeCoupons = dbActiveCoupons;

        try {
          await redis.set(dbActiveCouponsKey, JSON.stringify(dbActiveCoupons), "EX", FIVE_MINS_IN_MILLISECONDS);
        } catch {
        }

      } catch (e) {
        console.error('Error fetching database discounts:', e);
      }
    }

    // Also fetch Stripe coupons and merge them
    let stripeCoupons: any[] = [];
    try {
      const stripeCouponsList = await getCoupons();
      // Filter active Stripe coupons (valid and not expired)
      const now = Math.floor(Date.now() / 1000);
      stripeCoupons = stripeCouponsList
        .filter(coupon => {
          // Check if coupon is valid
          if (coupon.valid === false) return false;
          // Check if coupon has expired
          if (coupon.redeem_by && coupon.redeem_by < now) return false;
          return true;
        })
        .map(coupon => ({
          id: coupon.id,
          stripeId: coupon.id,
          code: coupon.id, // Stripe coupon ID is the coupon code
          percentOff: coupon.percent_off,
          amountOff: coupon.amount_off ? (coupon.amount_off / 100).toString() : null,
          duration: coupon.duration === 'once' ? 1 : coupon.duration === 'repeating' ? 2 : 0,
          active: true,
          type: coupon.percent_off ? 'percentage' : 'amount',
          startingDate: coupon.created ? new Date(coupon.created * 1000) : null,
          endingDate: coupon.redeem_by ? new Date(coupon.redeem_by * 1000) : null,
          planBillingCycle: 0,
          productsToApply: null
        }));
    } catch (e) {
      console.error('Error fetching Stripe coupons:', e);
    }

    // Merge database discounts and Stripe coupons
    const allActiveCoupons = [...activeCoupons, ...stripeCoupons];

    return res.json({ activeCoupons: allActiveCoupons });
  } catch (error) {
    console.error('Error in GetActiveCoupons:', error);
    return res.status(500).json({ error: "Unable to retrieve currently active coupons" });
  }
};

DiscountsHandler.get("/active", GetActiveCoupons);

export default DiscountsHandler;