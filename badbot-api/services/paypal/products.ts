import configs from "../../configs";
import { redis } from "../../base/redis";
import { fetchPaypal } from "./utils";

export async function getPaypalProducts() : Promise<Paypal.Product[]> {
    let existingProducts = await redis.get(configs.paypal.redis_paypal_products_key);
    if(!existingProducts) {
        const response =  await fetchPaypal("/v1/catalogs/products", "get");
        const rawPaypalProducts = response.data;
        const products = rawPaypalProducts.products.map(({ links, ...rest }: Paypal.Product) => rest);;
        // make this cache expire every 2 days
        await redis.set(configs.paypal.redis_paypal_products_key, JSON.stringify(products), "EX", 172800);
        return products;
    }
    return JSON.parse(existingProducts);
}
