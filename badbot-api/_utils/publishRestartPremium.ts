import { redis } from "../base/redis";
import { signPublish } from "./internalSign";
import { Logger } from "../base/logger";
import { sendAlert, AlertColors } from "./alerts";

const logger = Logger.get("RestartPremium");

/**
 * Publishes the one signal that applies a premium/billing change on the bot.
 *
 * It must be awaited. Both Redis clients carry a ~2s commandTimeout that REJECTS rather than queueing,
 * so a fire-and-forget publish turns an ordinary cache blip into a silent divergence: on a purchase or
 * renewal the customer pays and their bot never starts; on a revoke or expiry the bot keeps running
 * with a live, decrypted customer token while the dashboard shows the subscription as gone. Several
 * call sites already awaited this and alerted on zero subscribers — this is that same handling, in one
 * place, so no new call site can quietly skip it.
 *
 * Never throws: the caller has already committed a database change, and failing the request afterwards
 * would leave the operator with a worse story than an alert.
 */
export async function publishRestartPremium(botnumber: number, context: string): Promise<void> {
  try {
    const subscribers = await redis.publish(
      "restart_premium",
      signPublish(JSON.stringify({ botnumber })),
    );

    if (subscribers === 0) {
      logger.error(`[CRITICAL] restart_premium published but 0 subscribers for bot #${botnumber} (${context})`);
      await sendAlert({
        title: "CRITICAL: No Bot Restart Handler",
        description:
          `Premium bot #${botnumber} signal sent during ${context} but no handler received it. ` +
          `Manual start may be needed.`,
        color: AlertColors.ERROR,
      }).catch(() => undefined);
    }
  } catch (err) {
    logger.error(`[CRITICAL] Failed to publish restart_premium for bot #${botnumber} (${context}): ${err}`);
    await sendAlert({
      title: "CRITICAL: restart_premium Publish Failed",
      description:
        `Could not signal premium bot #${botnumber} during ${context}. The database change is committed ` +
        `but the bot has not been told — it may still be running on stale state.`,
      color: AlertColors.ERROR,
    }).catch(() => undefined);
  }
}
