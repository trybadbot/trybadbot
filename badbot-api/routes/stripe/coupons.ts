import Stripe from "stripe";
import configs from "../../configs";
import { Request, Response, Router } from "express";
import { redis } from "../../base/redis";
import { prisma } from "../../base/prisma";

const stripe = new Stripe(configs.stripe.secret_key);


export const getCoupons = async () => {
    let couponsRaw = await redis.get('stripe_coupons');

    let coupons: Array<Stripe.Coupon> = [];
    try {
        if (couponsRaw) {
            coupons = JSON.parse(couponsRaw);
        }
    } catch {}

    if (!coupons || coupons.length === 0) {
        const fetchCoupons = await stripe.coupons.list({ limit: 100 });
        // expire coupons every 2 days
        await redis.set('stripe_coupons', JSON.stringify(fetchCoupons.data), "EX", 172800);
        coupons = fetchCoupons.data;
    }

    return coupons;
}

const retrieveCoupons = async (req: Request, res: Response) => {
    const { id, n } = req.query;
    const oldSubid = id?.toString() ?? null;
    const botNumber = Number(n);

    let allowCoupons = false;

    if (!allowCoupons && oldSubid) {
        const existingPrime = await prisma.prime.findUnique({ where: { id: oldSubid } });
        if (existingPrime) {
            allowCoupons = true;
        }
    }

    if (!allowCoupons && botNumber) {
        const existingPremium = await prisma.premium.findFirst({ where: { n: botNumber, billing: res.locals.user_id } });
        if (existingPremium) {
            allowCoupons = true;
        }
    }

    if (!allowCoupons) {
        return res.json([]);
    }

    try {
        const coupons = await getCoupons();
        return res.json(coupons);
    } catch (error) {
        console.error('Error fetching coupons:', error);
        return res.status(500).json({ error: 'Failed to fetch coupons' });
    }
};

const CouponHandler = Router();

CouponHandler.get("/g", retrieveCoupons);
export default CouponHandler;
