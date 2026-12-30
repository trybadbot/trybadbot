import { NextFunction, Request, Response } from "express";
import { prisma } from "../base/prisma";

export async function isMembership(_req: Request, res: Response, next: NextFunction) {
    const user = await prisma.user.findUnique({
        where: { id: res.locals.user_id, }
    });

    if (!user || !user.membership_tier) {
        return res.status(403).json({ error: true, message: "You need to have active membership subscription" });
    }

    // Check if membership has expired (immediate enforcement)
    if (user.membership_end && new Date(user.membership_end) < new Date()) {
        // Revoke immediately - don't wait for cron
        await prisma.user.update({
            where: { id: user.id },
            data: { membership_tier: 0, membership_end: null, membership_period: 0 }
        });
        return res.status(403).json({ error: true, message: "Your membership has expired" });
    }

    res.locals.membership = user;
    return next();
}