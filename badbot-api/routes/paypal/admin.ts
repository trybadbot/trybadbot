import { Request, Response, Router } from "express";
import { payOrderPaypal } from "../../_utils/subscriptions";
import { generateDryRunReport, runBaremetricsSync } from "../../services/paypal/baremetrics_sync";

const PaypalAdmin = Router();

PaypalAdmin.post('/create', async function (req: Request, res: Response) {

  const { user, itemId, recurring, subscriptionId, startDate, oldSubId, oldBotNumber } = req.body;

  try {
    await payOrderPaypal(user, itemId, recurring, subscriptionId, new Date(startDate || Date.now()), oldSubId, oldBotNumber);
  } catch (err) {
    return res.status(500).json({status: `Error while creating ${subscriptionId} for user ${user}`});
  }
  return res.json({status: `Created ${subscriptionId} for user ${user}`});
});

PaypalAdmin.post('/sync-baremetrics', async function (req: Request, res: Response) {
  const { startDate, endDate, dryRun, syncPlans, format, fullSync } = req.body;
  const { runAsync = "true" } = req.query;

  const executeSync = async () => {
    return await runBaremetricsSync({
      startDate,
      endDate,
      dryRun: JSON.parse(dryRun ?? "false"),
      syncPlans: JSON.parse(syncPlans ?? "true"),
      fullSync: JSON.parse(fullSync ?? "false")
    });
  };


  if (!JSON.parse(runAsync as string)) {
    executeSync().catch(err => res.json({ error: "Failed to start sync process", message: err.message }));

    return res.json({
      status: "Sync initiated"
    });
  }

  try {
    const stats = await executeSync();

    if (format === 'html') {
      const html = generateDryRunReport(stats);
      return res.header('Content-Type', 'text/html').send(html);
    }

    return res.json({
      status: 'Sync completed',
    })
  } catch (err: any) {
    return res.status(500).json({ error: 'Sync failed', message: err.message });
  }
});

export default PaypalAdmin;