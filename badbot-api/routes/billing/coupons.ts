import { prisma } from '../../base/prisma';
export default async function BillingCoupons(req: any, res: any) {
    let coupon = await prisma.coupon.findUnique({
        where: {
          coupon: String(req.params.id),
        },
        select: {
          coupon: true,
        },
      });
    if(coupon) return res.json(coupon);
    return res.status(404).json({error: "not valid coupon"})
}