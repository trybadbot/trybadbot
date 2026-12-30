import { Request, Response, Router } from 'express';
import configs from "../../configs";
import Stripe from 'stripe';

const stripe = new Stripe(configs.stripe.secret_key);

const Payments = Router();

Payments.get("/", async function (_req: Request, res: Response) {
    const payments = await stripe.paymentMethods.list({ customer: res.locals.stripe_customer_id, type: 'card' });
    const response = payments.data.map((payment) => ({
        id: payment.id,
        brand: payment.card?.brand || 'no brand',
        exp_month: payment.card?.exp_month || 'no exp month',
        exp_year: payment.card?.exp_year || 'no exp year',
        last4: payment.card?.last4 || 'no last 4',
    }));

    return res.json(response);
});

Payments.delete("/:paymentMethodId/dettach", async function (req: Request, res: Response) {
    const paymentMethodId = req.params.paymentMethodId;

    if(!paymentMethodId) {        
        return res.status(400).json({error: "No invoice id has been specified"});
    }

    const payments = await stripe.customers.listPaymentMethods(res.locals.stripe_customer_id);

    if(!payments.data.some(paymentMethod => paymentMethod.id === paymentMethodId)) {
        return res.status(404).json({ error: `${paymentMethodId} not available to customer ${res.locals.stripe_customer_id}` });
    }

    const removedPayment = await stripe.paymentMethods.detach(paymentMethodId);

    return res.json({paymentMethodId: removedPayment.id});
});

export default Payments;