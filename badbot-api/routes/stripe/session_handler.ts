import configs from "../../configs";
import Stripe from "stripe";
import { Request, Response, Router } from "express";
import { prisma } from "../../base/prisma";
import { getProducts } from "./products";
import { getCoupons } from "./coupons";
import moment from "moment";
import { trackExpectedWebhook, generateCheckoutId } from "../../cron/webhookMonitoring";

const stripe = new Stripe(configs.stripe.secret_key);

const StripeSessionHandler = Router();

StripeSessionHandler.post("/create-checkout-session", async (req: Request, res: Response) => {
  const { priceId, paymentMode, subId, n, couponId } = req.body;
  const mode = paymentMode === 2 ? 'subscription' : 'payment';
  const stripeCustomerId = res.locals.stripe_customer_id;

  if (!priceId) {
    return res.status(400).send({ error: "priceId is required" });
  }
  try {

    const priceData = await stripe.prices.retrieve(priceId);
    const products = await getProducts();

    const targetProduct = products.find(product => product.id === priceData.product);
    const productItem = targetProduct?.metadata?.item || 'no_item';

    if (['silver', 'gold', 'diamond'].includes(productItem)) {
      const user = await prisma.user.findUnique({ where: { id: res.locals.user_id } });
      if (user && moment(user.membership_end).isAfter()) {
        return res.status(400).send({ error: "This customer already has an active membership" });
      }
    }

    // Generate unique checkout ID for webhook tracking
    const checkoutId = generateCheckoutId(res.locals.user_id, productItem || 'unknown');

    const metadata: Record<string, string | number> = {
      checkout_id: checkoutId  // Store in subscription metadata for webhook correlation
    };

    let existingPrime = null;
    let existingPremium = null;
    let primeOwnershipConflict = null;
    let premiumOwnershipConflict = null;

    if (subId) {
      metadata.old_sub_id = subId;
      existingPrime = await prisma.prime.findUnique({ where: { id: subId } });
      existingPremium = await prisma.premium.findFirst({ where: { sub_id: subId } });
    }

    if (n) {
      metadata.old_bot_number = n;

      if (!existingPremium)
        existingPremium = await prisma.premium.findFirst({ where: { n: n } });
    }

    primeOwnershipConflict = (existingPrime && existingPrime.user !== res.locals.user_id);
    premiumOwnershipConflict = (existingPremium && existingPremium.billing !== res.locals.user_id)

    if (primeOwnershipConflict || premiumOwnershipConflict)
      return res.status(400).send({ error: `Sub id ${subId} is attached to a bot that does not belong to user ${res.locals.user_id}` });

    let create: Stripe.Checkout.SessionCreateParams = {
      ui_mode: 'embedded',
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      mode: mode,
      subscription_data: { metadata: { ...metadata } },  // Will add checkout_session_id after session creation
      customer: stripeCustomerId,
      return_url: `${configs.stripe.authorized_domain}/return?session_id={CHECKOUT_SESSION_ID}`,
    };

    const existingSubscription = existingPrime || existingPremium;
    const existingSubEndDate = existingSubscription?.end ? new Date(existingSubscription.end) : null

    if (existingSubEndDate && existingSubEndDate > new Date()) {
      const newEndTimestamp = Math.floor(existingSubEndDate.getTime() / 1000);
      create = { ...create, subscription_data: { ...create.subscription_data, trial_end: newEndTimestamp } };
    }

    // Add coupon code
    if (couponId) {
      // verify valid coupon coade
      const coupons = await getCoupons();
      if (coupons.map(c => c.id).includes(couponId)) {
        create.discounts = [{
          coupon: couponId,
        }];
      }
      if (!coupons.length) {
        create.discounts = [{ coupon: couponId }];
      }
    }

    const session = await stripe.checkout.sessions.create(create);

    // Track expected webhook for monitoring
    // Uses unique checkoutId stored in subscription metadata for exact matching
    await trackExpectedWebhook({
      userId: res.locals.user_id,
      provider: 'stripe',
      itemType: productItem || 'unknown',
      sessionId: session.id,
      checkoutId: checkoutId,  // Unique ID for correlation with webhook
      initiatedAt: Date.now()
    });

    return res.send({ clientSecret: session.client_secret });
  } catch (err) {
    console.log(err);
    return res.status(500).send({ error: "Generic error fetching from Stripe" });
  }
});

StripeSessionHandler.get("/session-status", async (req: any, res: Response) => {
  const session = await stripe.checkout.sessions.retrieve(req.query.session_id);

  res.send({
    status: session.status,
    customer_email: session.customer_details?.email
  });
});

export default StripeSessionHandler;