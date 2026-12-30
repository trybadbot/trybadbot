import { redis } from "../../base/redis";
import configs from "../../configs";
import { getPaypalProducts } from "./products";
import { fetchPaypal } from "./utils";

export async function getPaypalPlans() : Promise<Paypal.ProcessedPlan[]> {
    let existingPlans = await redis.get(configs.paypal.redis_paypal_plans_key);
    if(!existingPlans) {
        const products = await getPaypalProducts();

        const response =  await fetchPaypal("/v1/billing/plans", "get");
        const rawPaypalPlans = response.data;
        const getPlanDetails = async (): Promise<Paypal.Plan[]> => {
        try {
            const plans = await Promise.all(
            rawPaypalPlans.plans.map(async (p: Paypal.ShortPlan) => {
                const response = await fetchPaypal(`/v1/billing/plans/${p.id}`, "get");
                if (response.status >= 400) {
                    throw new Error(`Failed to fetch plan details for plan ID: ${p.id}`);
                }
                return response.data;
            }));
            return plans;
        } catch (error) {
            console.error("Error fetching plan details:", error);
            throw error;
        }
        };
        const planDetails = await getPlanDetails();
        const plans = planDetails.map((plan: Paypal.Plan) => {
            const product = products.find(product => product.id === plan.product_id);
            return {
                ... plan,
                product_name: product ? product.name : null,
                product_description: product ? product.description : null,
            };
        }) as Array<Paypal.ProcessedPlan>;
        // make this cache expire every 2 days
        await redis.set(configs.paypal.redis_paypal_plans_key, JSON.stringify(plans), "EX", 172800);
        return plans;
    }
    return JSON.parse(existingPlans);
}