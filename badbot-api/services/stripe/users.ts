import { prisma } from "../../base/prisma";
import Stripe from 'stripe';
import configs from "../../configs";
import { User } from "@prisma/client";
const stripe = new Stripe(configs.stripe.secret_key);

export async function createStripeCustomer(user: User) {
    if (!user.email) {
        return { error: "user email not found", status: 400 };
    }

    let stripe_customer_id = user.stripe_customer_id;
    if (!stripe_customer_id) {
        const customer = await stripe.customers.create({
            email: user.email,
            name: user.name ?? "unknown",
            metadata: {
                userId: user.id
            }
        });

        await prisma.user.update({
            where: { id: user.id },
            data: {
                stripe_customer_id: customer.id
            }
        });
        stripe_customer_id = customer.id;
    }

    return { stripe_customer_id, name: user.name };
}

export async function getStripeCustomer(userId: string): Promise<string> {
    const user = await prisma.user.findUnique({
      where: { id: userId }
    });
    if(!user || !user.stripe_customer_id)
      return '';
    return user.stripe_customer_id;
  }