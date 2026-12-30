import { Request, Response, Router } from 'express';
import configs from "../../configs";
import Stripe from 'stripe';
import { prisma } from '../../base/prisma';

const stripe = new Stripe(configs.stripe.secret_key);

const StripeSubscriptions = Router();

StripeSubscriptions.get("/", async function (_req: Request, res: Response) {
    const subscriptions = await stripe.subscriptions.list({
        customer: res.locals.stripe_customer_id
    });

    const response = subscriptions;

    return res.json(response);
});

StripeSubscriptions.patch("/:subscriptionId/cancel", async function (req: Request, res: Response) {
    const subscriptionId = req.params.subscriptionId;

    if(!subscriptionId) {
        return res.status(400).json({error: "No invoice id has been specified"});
    }

    const subscriptions = await stripe.subscriptions.list({
        customer: res.locals.stripe_customer_id
    });

    if(!subscriptions.data.some(sub => sub.id === subscriptionId)) {
        return res.status(404).json({ error: `${subscriptionId} not available for customer ${res.locals.stripe_customer_id}` });
    }

    const user = await prisma.user.findFirst({ where: { id: res.locals.user_id, membership_sub_id: subscriptionId }});

    const prime = !user ? await prisma.prime.findUnique({ where: { sub_id: subscriptionId } }) : null;
    
    const premium = (!user && !prime) ? await prisma.premium.findFirst({ where: { sub_id: subscriptionId } }) : null;

    if(user) {
        await prisma.user.update({ where: { id: res.locals.user_id }, data: { membership_autorenew: false} });
    }

    if(prime) {
        await prisma.prime.update({ where: { sub_id: subscriptionId }, data: { autorenew: false} });
    }

    if(premium) {
        await prisma.premium.update({ where: { sub_id: subscriptionId }, data: { autorenew: 0} });
    }
    
    const sub = await stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: true });

    const response = {
        id: sub.id,
        primeId: prime?.id,
        premiumId: premium?.n,
        userId: res.locals.user_id,
        sub_id: sub.id,
    };

    return res.json(response);
});

export default StripeSubscriptions;