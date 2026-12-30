import { Request, Response, Router } from 'express';
import { prisma } from '../../base/prisma';
import { setTokenStatus } from '../../_utils/premiumState';
const inviteSubscirption = Router();

inviteSubscirption.post("/", async (req: Request, res: Response) => {
    const n = Number(req.body.n);
    if (!Number.isInteger(n)) {
        return res.status(400).json({ error: true });
    }

    const premium = await prisma.premium.findFirst({
        where: { billing: res.locals.user_id, n }
    });
    if (!premium) {
        return res.status(404).json({ error: true });
    }

    // update serverid for premium and reset it after 10 mins. token_status 'rebinding' marks this as
    // an owner-initiated move so guildCreate accepts the re-point; without it an unbound bot still
    // sitting in its old guild would refuse to bind and sweep.
    await prisma.premium.update({
        where: { n: premium.n },
        data: { serverid: null }
    })
    await setTokenStatus(premium.n, "rebinding");

    setTimeout(async () => {
        await prisma.premium.updateMany({
            where: {
                AND: {
                    n: premium.n,
                    serverid: null
                }
            },
            data: { serverid: premium.serverid }
        })
    }, 1000 * 60 * 10);

    return res.json({ error: false });
})

export default inviteSubscirption;