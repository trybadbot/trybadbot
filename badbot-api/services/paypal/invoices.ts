import configs from "../../configs";
import { Logger } from "../../base/logger";

const logger = Logger.get('PaypalInvoices');
import { fetchPaypal } from "./utils";

export async function generatePaypalInvoice(subId: string, customerEmail: string, user: string, plan: Paypal.ProcessedPlan): Promise<any> {
    logger.info(`Trying to create paypal invoice for sub=${subId} user=${user} email=${customerEmail}`);

    const formattedDate = new Date().toISOString().split('T')[0];
    const payload = {
        detail: {
            currency_code: "USD",
            invoice_number: `${subId.slice(0, 10)}-${Date.now().toString().slice(-5)}`,
            reference: user,
            invoice_date: formattedDate,
            // used to display in FE listing, items not accessible on paypal search invoice
            note: plan?.name,
        },
        invoicer: {
            email_address: configs.paypal.merchant_email,
            website: configs.paypal.invoicer_url,
            logo_url: configs.paypal.invoicer_logo,
        },
        primary_recipients: [
            {
                billing_info: {
                    email_address: customerEmail,
                },
            }
        ],
        items: [
            {
            name: plan?.name,
            description: plan?.description,
            quantity: "1",
            unit_amount: {
                currency_code: "USD",
                value: Number(plan?.billing_cycles[0].pricing_scheme.fixed_price.value).toFixed(2)
            },
            unit_of_measure: "QUANTITY"
            }
        ]
    }
    logger.debug(`Creating invoice with payload: ${JSON.stringify(payload)}`);

    const invoice = await fetchPaypal("/v2/invoicing/invoices", "post", JSON.stringify(payload));

    const invoiceData = invoice.data;
    logger.info(`Generated invoice: ${JSON.stringify(invoiceData)}`);
    return invoiceData;
}