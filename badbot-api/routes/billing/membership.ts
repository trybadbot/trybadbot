import { prisma } from "../../base/prisma";
import { User } from '@prisma/client';

import { Router, Request, Response } from "express";
const BillingMembership = Router();

BillingMembership.put("/", async function (req: Request, res: Response) {
    const user: User = res.locals.membership;
    if (req.body.autorenew !== user.membership_autorenew) {
        await prisma.user.update({
            where: { id: user.id },
            data: { membership_autorenew: req.body.autorenew }
        })
    }
    return res.json({ error: false, message: "success" });
});

export default BillingMembership;
