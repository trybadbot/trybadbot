import { combineLatestWith, concatMap, delay, filter, from, iif, lastValueFrom, mergeMap, scan, tap } from "rxjs";
import logger from "../../base/logger";
import configs from "../../configs";
import { BaremetricsClient } from "../baremetrics/client";
import { PayPalReportingClient } from "./reporting";

export interface SyncStats {
  plans: { sent: number; created: number; updated: number; skipped: number; failed: number; details: any[] };
  customers: { sent: number; created: number; updated: number; skipped: number; failed: number; details: any[] };
  subscriptions: { sent: number; created: number; updated: number; skipped: number; failed: number };
  charges: {
    sent: number;
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    totalAmountCents: number;
    details: any[]
  };
  errors: string[];
}

export function createSyncStats(): SyncStats {
  return {
    plans: { sent: 0, created: 0, updated: 0, skipped: 0, failed: 0, details: [] },
    customers: { sent: 0, created: 0, updated: 0, skipped: 0, failed: 0, details: [] },
    subscriptions: { sent: 0, created: 0, updated: 0, skipped: 0, failed: 0 },
    charges: { sent: 0, created: 0, updated: 0, skipped: 0, failed: 0, totalAmountCents: 0, details: [] },
    errors: []
  };
}

function escapeHtml(unsafe: any): string {
  if (unsafe === null || unsafe === undefined) return "";
  const str = String(unsafe);
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function generateDryRunReport(stats: SyncStats): string {
  const now = new Date().toISOString();
  const totalRevenue = (stats.charges.totalAmountCents / 100).toFixed(2);
  const currencies = [...new Set(stats.charges.details.map((c) => c.currency))];
  const mode = configs.paypal.base.includes("sandbox") ? "sandbox" : "live";

  const planRows = stats.plans.details
    .map((p) => {
      const amountInfo = p.amounts?.[0];
      const amount = typeof amountInfo?.amount === "number" ? amountInfo.amount : 0;
      const currency = typeof amountInfo?.currency === "string" ? amountInfo.currency.toUpperCase() : "-";

      return `<tr><td>${escapeHtml(p.oid)}</td><td>${escapeHtml(p.name)}</td><td>$${(amount / 100).toFixed(2)}</td><td>${escapeHtml(currency)}</td></tr>`;
    })
    .join("");
  const chargeRows = stats.charges.details
    .slice(0, 100)
    .map(
      (c) =>
        `<tr><td>${escapeHtml(c.oid)}</td><td>$${(c.amount / 100).toFixed(2)}</td><td>${escapeHtml(c.currency.toUpperCase())}</td><td>${new Date(c.created * 1000).toLocaleDateString()}</td></tr>`
    )
    .join("");
  const customerRows = stats.customers.details
    .slice(0, 100)
    .map((c) => `<tr><td>${escapeHtml(c.oid)}</td><td>${escapeHtml(c.name || "-")}</td><td>${escapeHtml(c.email || "-")}</td></tr>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <title>Dry Run Report - PayPal to Baremetrics</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f0f2f5; color: #1a1a2e; padding: 24px; }
    .container { max-width: 1100px; margin: 0 auto; }
    h1 { font-size: 28px; margin-bottom: 8px; color: #5046e5; }
    .subtitle { color: #6b7280; margin-bottom: 32px; font-size: 14px; }
    .badge { display: inline-block; background: #fef3c7; color: #92400e; padding: 4px 12px; border-radius: 12px; font-size: 13px; font-weight: 600; margin-left: 12px; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; margin-bottom: 32px; }
    .card { background: white; border-radius: 12px; padding: 20px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
    .card .label { font-size: 13px; color: #6b7280; margin-bottom: 4px; }
    .card .value { font-size: 28px; font-weight: 700; color: #1a1a2e; }
    .card .value.revenue { color: #059669; }
    .section { background: white; border-radius: 12px; padding: 24px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); margin-bottom: 24px; }
    .section h2 { font-size: 18px; margin-bottom: 16px; color: #1a1a2e; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th { background: #f8f9fa; text-align: left; padding: 10px 12px; color: #6b7280; font-weight: 600; border-bottom: 2px solid #e5e7eb; }
    td { padding: 10px 12px; border-bottom: 1px solid #f0f0f0; }
    tr:hover td { background: #f8f9fa; }
    .warn-box { background: #fef3c7; border-left: 4px solid #f59e0b; padding: 16px; border-radius: 8px; margin-bottom: 24px; }
    .warn-box strong { color: #92400e; }
    .errors-list { list-style: none; padding: 0; }
    .errors-list li { padding: 8px 12px; background: #fef2f2; border-left: 3px solid #ef4444; margin-bottom: 6px; border-radius: 4px; font-size: 13px; color: #991b1b; }
    .empty { text-align: center; padding: 40px; color: #9ca3af; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Sync Report <span class="badge">BADBOT API</span></h1>
    <p class="subtitle">Generated: ${escapeHtml(now)} | Mode: ${escapeHtml(mode)} | PayPal → Baremetrics</p>

    <div class="cards">
      <div class="card">
        <div class="label">Plans (C/U/S)</div>
        <div class="value">${escapeHtml(stats.plans.created)}/${escapeHtml(stats.plans.updated)}/${escapeHtml(stats.plans.skipped)}</div>
      </div>
      <div class="card">
        <div class="label">Customers (C/U/S)</div>
        <div class="value">${escapeHtml(stats.customers.created)}/${escapeHtml(stats.customers.updated)}/${escapeHtml(stats.customers.skipped)}</div>
      </div>
      <div class="card">
        <div class="label">Charges (C/U/S)</div>
        <div class="value">${escapeHtml(stats.charges.created)}/${escapeHtml(stats.charges.updated)}/${escapeHtml(stats.charges.skipped)}</div>
      </div>
      <div class="card">
        <div class="label">Total Revenue</div>
        <div class="value revenue">$${escapeHtml(totalRevenue)}</div>
      </div>
      <div class="card">
        <div class="label">Currencies</div>
        <div class="value">${currencies.length > 0 ? currencies.map((c) => escapeHtml(c.toUpperCase())).join(", ") : "-"}</div>
      </div>
      <div class="card">
        <div class="label">Errors</div>
        <div class="value" style="color: ${stats.errors.length > 0 ? "#ef4444" : "#059669"}">${escapeHtml(stats.errors.length)}</div>
      </div>
    </div>

    <div class="section">
      <h2>Plans (${escapeHtml(stats.plans.details.length)})</h2>
      ${
        stats.plans.details.length > 0
          ? `<table><thead><tr><th>Plan ID</th><th>Name</th><th>Amount</th><th>Currency</th></tr></thead><tbody>${planRows}</tbody></table>`
          : `<div class="empty">No plans found in PayPal</div>`
      }
    </div>

    <div class="section">
      <h2>Customers (${escapeHtml(stats.customers.details.length)})</h2>
      ${
        stats.customers.details.length > 0
          ? `<table><thead><tr><th>Customer ID</th><th>Name</th><th>Email</th></tr></thead><tbody>${customerRows}</tbody></table>`
          : `<div class="empty">No customers found</div>`
      }
      ${stats.customers.details.length > 100 ? `<p style="color:#6b7280;margin-top:12px;">Showing first 100 of ${escapeHtml(stats.customers.details.length)}</p>` : ""}
    </div>

    <div class="section">
      <h2>Charges (${escapeHtml(stats.charges.details.length)})</h2>
      ${
        stats.charges.details.length > 0
          ? `<table><thead><tr><th>Transaction ID</th><th>Amount</th><th>Currency</th><th>Date</th></tr></thead><tbody>${chargeRows}</tbody></table>`
          : `<div class="empty">No charges found in the synced date range</div>`
      }
      ${stats.charges.details.length > 100 ? `<p style="color:#6b7280;margin-top:12px;">Showing first 100 of ${escapeHtml(stats.charges.details.length)}</p>` : ""}
    </div>

    ${
      stats.errors.length > 0
        ? `<div class="section">
        <h2>Errors (${escapeHtml(stats.errors.length)})</h2>
        <ul class="errors-list">${stats.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul>
      </div>`
        : ""
    }
  </div>
</body>
</html>`;
}

function amountToCents(amountStr: string): number {
  const val = parseFloat(amountStr);
  return isNaN(val) ? 0 : Math.round(val * 100);
}

function parsePayPalInterval(frequency: any): { interval: string; intervalCount: number } {
  const unit = (frequency?.interval_unit || "MONTH").toUpperCase();
  let count = frequency?.interval_count || 1;

  const mapping: Record<string, string> = {
    DAY: "day",
    WEEK: "day",
    MONTH: "month",
    YEAR: "year"
  };

  const interval = mapping[unit] || "month";
  if (unit === "WEEK") count *= 7;

  return { interval, intervalCount: count };
}

export function validateSyncCron(cron: string): void {
  const allowed = [
    "0 2 * * *",    // Every day at 2 AM
    "0 2 */2 * *",  // Every other day at 2 AM
    "0 2 * * 0",    // Weekly at Sunday 2 AM
    "0 2 1 * *",    // First of the month at 2 AM
  ];

  if (!allowed.includes(cron)) {
    throw new Error(`Invalid cron expression: "${cron}". Allowed expressions: ${allowed.join(", ")}`);
  }
}

export async function syncPlans(
  paypal: PayPalReportingClient,
  baremetrics: BaremetricsClient,
  stats: SyncStats,
  dryRun = false
): Promise<void> {
  logger.info("Syncing Plans from PayPal to Baremetrics...");


  const [paypalPlans, baremetricsPlans] = await Promise.all([
    lastValueFrom(paypal.listBillingPlans()),
    baremetrics.listPlans()
  ]);


  logger.info(`Found ${paypalPlans.length} plans in PayPal and ${baremetricsPlans.length} in Baremetrics.`);

  const baremetricsPlansByOid = new Map(
    baremetricsPlans.map((baremetricsPlan: any) => [baremetricsPlan.oid, baremetricsPlan])
  );

  let processed = 0;

  for (const plan of paypalPlans) {
    processed++;
    const planId = plan.id;
    const planName = plan.name || `Plan ${planId}`;

    logger.info(`[${processed}/${paypalPlans.length}] Checking PayPal plan: ${planName} (${planId})...`);

    let details: any;
    try {
      details = await paypal.getPlanDetails(planId);
    } catch (e: any) {
      logger.warn(`Could not get details for PayPal plan ${planId}: ${e.message}`);
      continue;
    }

    const billingCycles = details.billing_cycles || [];
    let currency = "usd";
    let amountCents = 0;
    let interval = "month";
    let intervalCount = 1;

    for (const cycle of billingCycles) {
      if (cycle.tenure_type === "REGULAR") {
        const fixedPrice = cycle.pricing_scheme?.fixed_price || {};
        currency = (fixedPrice.currency_code || "USD").toLowerCase();
        amountCents = amountToCents(fixedPrice.value || "0");
        const parsed = parsePayPalInterval(cycle.frequency);
        interval = parsed.interval;
        intervalCount = parsed.intervalCount;
        break;
      }
    }

    const existingPlan = baremetricsPlansByOid.get(planId)
    const planParams = { oid: planId, name: planName, interval, intervalCount, amounts: [{ currency, symbol: '$', symbol_right: false, amount: amountCents }] };

    stats.plans.sent++;

    try {
      if (!existingPlan) {
        logger.info(`Plan ${planId} not found in Baremetrics. Creating...`);
        await baremetrics.upsertPlan(planParams, dryRun);
        stats.plans.created++;
      } else {
        const hasChanges =
          existingPlan.name !== planName ||
          existingPlan.amounts.at(0)?.amount !== amountCents ||
          existingPlan.amounts.at(0)?.currency?.toLowerCase() !== currency.toLowerCase();

        if (hasChanges) {
          logger.info(`Plan ${planId} has changes (Name: ${existingPlan.name} -> ${planName}, Amount: ${existingPlan.amount} -> ${amountCents}). Updating...`);
          await baremetrics.updatePlan(planId, planParams, dryRun);
          stats.plans.updated++;
        } else {
          logger.info(`Plan ${planId} is up-to-date. Skipping.`);
          stats.plans.skipped++;
        }
      }
      stats.plans.details.push(planParams);
    } catch (e: any) {
      logger.error(`Failed to sync plan ${planId}: ${e.message}`);
      stats.plans.failed++;
      stats.errors.push(`Plan ${planId}: ${e.message}`);
    }
  }

  logger.info(`Plans sync complete. Processed ${paypalPlans.length} plans.`);
}

export function syncFromTransactions(
  paypal: PayPalReportingClient,
  baremetrics: BaremetricsClient,
  startDate: string,
  endDate: string,
  dryRun = false,
  fullSync = false
) {
  logger.info(`Syncing from PayPal transactions: ${fullSync ? "FULL SYNC (all dates)" : `${startDate} to ${endDate}`}`);

  return paypal.listSubscriptionsWithDetails$(startDate, endDate).pipe(
    tap((subs) => logger.info(`Received ${subs.length} subscriptions`)),
    mergeMap(subscriptions => from(subscriptions)),
    combineLatestWith(baremetrics.listCustomersByOid$()),
    mergeMap(([paypalSubscription, bareMetricsCustomers]) => {

        const customer = bareMetricsCustomers.get(paypalSubscription.subscriber.payer_id);
        customer ? logger.info(`Processing subscription ${paypalSubscription.id} for customer with OID: ` + customer.oid) : logger.info(`Customer not found for id ${paypalSubscription.subscriber.payer_id}`);
        return iif(
          () => !!customer,
          baremetrics.upsertSubscriptionByCustomerOid$(customer!, paypalSubscription, dryRun),
          baremetrics.createOrGetCustomer$({
              name: `${paypalSubscription.subscriber.name.given_name} ${paypalSubscription.subscriber.name.surname}`,
              email: paypalSubscription.subscriber.email_address,
              oid: paypalSubscription.subscriber.payer_id
            }, dryRun
          ).pipe(
            delay(1000),
            filter(val => !!val),
            concatMap(customer =>
              baremetrics.upsertSubscriptionByCustomerOid$(customer, paypalSubscription, dryRun)
            )
          ));
      }
      , 3),
    delay(1000),
    scan((acc) => acc + 1, 0),
    tap((total) => logger.info(`Processed ${total} subscriptions`))
  )
}

export async function runBaremetricsSync(options: {
  startDate?: string;
  endDate?: string;
  dryRun?: boolean;
  syncPlans?: boolean;
  fullSync?: boolean;
} = {}): Promise<any> {
  const { dryRun = false, syncPlans: shouldSyncPlans = true, fullSync = false } = options;
  const stats = createSyncStats();

  const paypal = new PayPalReportingClient();
  const baremetrics = new BaremetricsClient();

  const FIRST_JANARARY_2015_UNIX = 1420070400;
  try {
    // 1. Sync Plans
    if (shouldSyncPlans) {
      await syncPlans(paypal, baremetrics, stats, dryRun);
    }


    // 2. Sync Transactions
    const now = new Date();
    const endDate = options.endDate || now.toISOString().replace(/\.\d{3}Z/, "Z");
    let startDate = options.startDate || new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z/, "Z");

    if (fullSync) {
      startDate = new Date(FIRST_JANARARY_2015_UNIX * 1000).toISOString().replace(/\.\d{3}Z/, "Z");
    }
    logger.info(`m=runBaremetricsSync, msg=Filtering dates between ${startDate} and ${endDate}`);

    await lastValueFrom(syncFromTransactions(paypal, baremetrics, startDate, endDate, dryRun, fullSync));

  } catch (error: any) {
    logger.error(`Baremetrics sync failed: ${error.message}`);
    stats.errors.push(`Sync failed: ${error.message}`);
  }

  return stats;
}
