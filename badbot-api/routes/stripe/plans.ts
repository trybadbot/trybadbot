import configs from "../../configs";
import Stripe from 'stripe';
import { Request, Response, Router } from 'express';
import { getProducts } from "./products";

const stripe = new Stripe(configs.stripe.secret_key);

const Plans = Router();

interface ProcessedPrice {
    id: string;
    product: string;
    unit_amount_decimal: string;
    unit_amount: number;
    recurring: any;
    product_name?: string;
    product_description?: string;
    metadata?: any
}


Plans.get("/", async function (_req: Request, res: Response) {
    // Stripe pages lists at 10 items by default; with the membership prices added
    // the yearly Tier 1 (prime) price fell off the first page, so read every page.
    const prices = await stripe.prices.list({ active: true, limit: 100 }).autoPagingToArray({ limit: 1000 });
    const products = await getProducts();
    const processedPlans: ProcessedPrice[] = prices
        .filter((price: Stripe.Price) => price.billing_scheme === 'per_unit')
        .map((price: Stripe.Price) => {
            const product = products.find(product => product.id === price.product);
            let bulletPoints: string[] = [];
            if(product?.metadata?.item === 'prime')
                bulletPoints = ['Advanced Protection','More Variables','Executioner in logs','Unban everyone'];
            if(product?.metadata?.item === 'premium')
                bulletPoints = ['Advanced Protection','More Variables','Custom Bot','Transfer Bot Ownership'];

            return {
                id: price.id,
                product: price.product,
                product_name: product ? product.name : null,
                product_description: product ? product.description : null,
                product_item: product ? product.metadata?.item : null,
                product_bullet_points: bulletPoints,
                unit_amount_decimal: price.unit_amount_decimal,
                unit_amount: price.unit_amount,
                recurring: price.recurring,
                metadata: price.metadata
            } as ProcessedPrice;
        });
    return res.json({ plans: processedPlans });
});

export default Plans;