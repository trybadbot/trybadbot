import { NextFunction, Request, Response } from 'express';
import { prisma } from '../base/prisma';
import { createStripeCustomer } from '../services/stripe/users';
import { redis } from '../base/redis';
import { createLock } from 'ioredis-lock';

export default async function stripeCustomerAuth(_req: Request, res: Response, next: NextFunction) {
    let user = await prisma.user.findUnique({
        where: { id: res.locals.user_id }
    });

    if (!user) {
        return res.status(401).json({ error: 'User not found' });
    }

    let customerId: string | null | undefined = user.stripe_customer_id;

    if (!customerId) {
        const lock = createLock(redis, { timeout: 5000, retries: 10 });

        const key = `stripe_customer_${res.locals.user_id}`;

        try {
            await lock.acquire(key);	
        } catch (err) {
            throw err;
        }

        const response = await createStripeCustomer(user);
        if (response.error) {
            return res.status(response.status).json({ error: response.error });
        }
        
        customerId = response.stripe_customer_id;
        
        await lock.release();

    }

    res.locals.stripe_customer_id = customerId;

    if (!res.locals.stripe_customer_id) {
        return res.status(403).json({ error: true, message: "Error fetching Stripe customer id" });   
    }

    return next();
}