import Stripe from 'stripe';
import configs from "../../configs";
import { redis } from "../../base/redis";

const stripe = new Stripe(configs.stripe.secret_key);

export async function getProducts() : Promise<Stripe.Product[]> {
    let products = await redis.get(`stripe_products`);
    if(!products) {
        // Read every page: the default page size (10) silently drops products.
        const fetchProducts = await stripe.products.list({ limit: 100 }).autoPagingToArray({ limit: 1000 });
        // make this cache expire every 2 days
        await redis.set(`stripe_products`, JSON.stringify(fetchProducts), "EX", 172800);
        return fetchProducts;
    }
    return JSON.parse(products);
}
