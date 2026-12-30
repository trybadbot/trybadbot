import { Request, Response, Router } from 'express';
import configs from "../../configs";
import Stripe from 'stripe';
import { getProducts } from './products';

const stripe = new Stripe(configs.stripe.secret_key);

const Invoices = Router();

Invoices.get("/", async function (_req: Request, res: Response) {
    const invoices = await stripe.invoices.list({
        customer: res.locals.stripe_customer_id
    });

    const products = await getProducts();

    invoices.data.forEach(invoice => {
        invoice.lines.data.forEach(line_item => {
            const productId = line_item?.price?.product;
            const product = products.find(product => product.id === productId);
            line_item.description = product ? product.name : 'Description not found';
        });
    });


    const response = invoices.data.map((invoice) => ({
        id: invoice.id,
        total: invoice.total / 100,
        createdAt: new Date(invoice.created * 1000).toISOString(),
        status: invoice.status,
        currency: invoice.currency,
        invoice_pdf: invoice.invoice_pdf,
        descriptions: invoice.lines.data.map((line) => line.description)
    }));

    return res.json(response);
});

Invoices.delete("/:invoiceId/void", async function voidInvoice(req: Request, res: Response) {
    const invoiceId = req.params.invoiceId;

    if(!invoiceId) {
        return res.status(400).json({error: "No invoice id has been specified"});
    }

    let invoices = await stripe.invoices.list({
        customer: res.locals.stripe_customer_id,
        status: "open"
    });

    if(!invoices.data.some(invoice => invoice.id === invoiceId)) {
        return res.status(404).json({ error: `${invoiceId} not found as open invoice for customer ${res.locals.stripe_customer_id}` });
    }

    const invoice = await stripe.invoices.voidInvoice(invoiceId);

    const response = {
        id: invoice.id,
        total: invoice.total / 100,
        createdAt: new Date(invoice.created * 1000).toISOString(),
        status: invoice.status,
        currency: invoice.currency,
        invoice_pdf: invoice.invoice_pdf,
        descriptions: invoice.lines.data.map((line) => line.description)
    };

    return res.json(response);
});

export default Invoices;