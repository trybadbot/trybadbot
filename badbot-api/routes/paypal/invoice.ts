import { Request, Response, Router } from "express";
import { fetchPaypal } from "../../services/paypal/utils";
import logger from "../../base/logger";
import { AxiosResponse } from "axios";

const PaypalInvoices = Router();

PaypalInvoices.get('/', async (_req: Request, res: Response) => {
    const payload = { reference: res.locals.user_id}
    let fetchInvoices: AxiosResponse;
    try {
        fetchInvoices = await fetchPaypal("/v2/invoicing/search-invoices", "post", JSON.stringify(payload));

        if (fetchInvoices.status >= 400)
            return res.status(500).json({error: "Error fetching invoices from paypal"});

    } catch (e) {
        logger.error(`Error fetching invoices from paypal: ${e}`);

        return res.status(500).json({error: "Internal error while fetching invoices from paypal"});
    }
    
    const invoices = fetchInvoices.data;

    let response = [];

    if(invoices.items) {
        response = invoices.items;
    }
    
    const processedInvoices: Paypal.ProcessedInvoice[] = response.map((invoice: Paypal.Invoice) => ({
        id: invoice.id,
        descriptions: `${invoice.detail.note}`,
        createdAt: invoice.detail.invoice_date,
        total: parseFloat(invoice.amount.value),
        status: "paid"
    }));

    return res.json(processedInvoices);
});

PaypalInvoices.get('/:invoiceId', async (req: Request, res: Response) => {
    const invoiceId = req.params.invoiceId;

    if (!invoiceId) {
        return res.status(400).json({error: "No invoice id has been specified"});
    }
    const invoice = await fetchPaypal(`/v2/invoicing/invoices/${invoiceId}`, "get");
    
    if (invoice.status !== 200) {
        return res.status(400).json({error: "No invoice found"});
    }
    
    const invoiceDetail: Paypal.Invoice = invoice.data;

    if(invoiceDetail.detail.reference !== res.locals.user_id) {
        return res.status(404).json({error: "Invoice not found for user"});
    }


    return res.json({ link: invoiceDetail.detail.metadata.recipient_view_url});
});

export default PaypalInvoices;