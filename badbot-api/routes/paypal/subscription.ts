import { Request, Response, Router } from 'express';
import { fetchPaypal } from '../../services/paypal/utils';
import configs from '../../configs';
import { prisma } from '../../base/prisma';
import { BaremetricsClient } from '../../services/baremetrics/client';

const PaypalSubscriptions = Router();
const baremetrics = new BaremetricsClient();

PaypalSubscriptions.patch('/:subscriptionId/cancel', async (req: Request, res: Response) => {
    const subscriptionId = req.params.subscriptionId;

    if(!subscriptionId) {
        return res.status(400).json({error: "No subscription id has been specified"});
    }

    const subscriptionResponse = await fetchPaypal(`/v1/billing/subscriptions/${subscriptionId}`, "get");
    const subscription: Paypal.Subscription = subscriptionResponse.data;
    const subscriptionData: Paypal.CustomSubData = JSON.parse(subscription.custom_id);

    if(subscriptionData.user !== res.locals.user_id) {
        return res.status(404).json({ error: `${subscriptionId} not available for customer ${res.locals.user_id}` });
    }

    const user = await prisma.user.findFirst({ where: { id: res.locals.user_id, paypal_membership_sub_id: subscriptionId }});

    const prime = !user ? await prisma.prime.findUnique({ where: { paypal_sub_id: subscriptionId } }) : null;
    
    const premium = (!user && !prime) ? await prisma.premium.findFirst({ where: { paypal_sub_id: subscriptionId } }) : null;

    if (user) {
        await prisma.user.update({ where: { id: res.locals.user_id }, data: { membership_autorenew: false} });
    }

    if (prime) {
        await prisma.prime.update({ where: { id: prime.id }, data: { autorenew: false} });
    }

    if (premium) {
        await prisma.premium.update({ where: { n: premium.n }, data: { autorenew: 0} });
    }
    
    await fetchPaypal(`/v1/billing/subscriptions/${subscriptionId}/cancel`, "post");

    // report to baremetrics but dont wait for it
    baremetrics.updateSubscription(subscriptionId, {
        canceled_at: Math.floor(Date.now() / 1000)
    }).catch(error => {
        console.warn("Failed to update Baremetrics subscription:", error);
    });

    const response = {
        id: subscriptionId,
        primeId: prime?.id,
        premiumId: premium?.n,
        userId: res.locals.user_id,
        paypal_sub_id: subscriptionId,
    };

    return res.json(response);
});

PaypalSubscriptions.post('/', async (req: Request, res: Response) => {
    const planId = req.body.planId;

    const customData = req.body.customData || {};

    customData.user = res.locals.user_id;

    if(customData.subId && customData.n) {
        return res.status(400).json({error: "You can't pass both legacy sub id and n."});
    }

    if(!planId) {
        return res.status(400).json({error: "No Paypal plan id has been specified"});
    }

    const paypalSubPayload = {
        "plan_id": planId,
        "custom_id": JSON.stringify(customData),
        "application_context": {
            "brand_name": "Badbot",
            "locale": "en-US",
            "user_action": "SUBSCRIBE_NOW",
            "payment_method": {
                "payer_selected": "PAYPAL",
                "payee_preferred": "IMMEDIATE_PAYMENT_REQUIRED"
            },
            "return_url": configs.paypal.return_url,
            "cancel_url": configs.paypal.cancel_url
        }
    };
    
    let paypalSession: any = null;
    try {
        const response = await fetchPaypal("/v1/billing/subscriptions", "post", JSON.stringify(paypalSubPayload));
        paypalSession = response.data;
    } catch (error) {
        console.error("Error creating PayPal subscription:", error);
        return res.status(500).json({ error: "Failed to create subscription. Please try again later." });
    }

    // report to baremetrics but dont wait for it.
    baremetrics.createSubscription({
        oid: paypalSession.id,
        startedAt: Math.floor(Date.now() / 1000),
        planOid: planId,
        customerOid: res.locals.user_id.toString()
    }).catch(error => {
        console.warn(`Failed to report paypal txn ${paypalSession.id} to Baremetrics:`, error);
    });

    return res.json(paypalSession);

});

export default PaypalSubscriptions;
