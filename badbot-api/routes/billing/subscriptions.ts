import { prisma } from "../../base/prisma";
import { getTokenStatus, getTokenStatuses, isPendingBotid } from "../../_utils/premiumState";

const express = require("express");
const BillingSubscriptions = express.Router();


BillingSubscriptions.get("/", async function (_req: any, res: any) {
  let prime = await prisma.prime.findMany({ where: { user: res.locals.user_id } });

  const premiums = await prisma.premium.findMany({
    where: { billing: res.locals.user_id },
    select: {
      n: true,
      botid: true,
      name: true,
      end: true,
      serverid: true,
      avatar: true,
      discriminator: true,
      status: true,
      autorenew: true,
      period: true,
      billing: true,
      sub_id: true,
      paypal_sub_id: true,
      token: true
    },
  });

  // One MGET for the whole list rather than a Redis round-trip per subscription.
  const statuses = await getTokenStatuses(premiums);

  return res.json([
    ...prime.map((e) => ({ ...e, tier: 1, period: e.period || 1 })),
    // `token` is selected only to derive token_status and is stripped below — it must never be
    // serialised into a response. A pending row's sentinel botid is hidden the same way.
    ...premiums.map((e) => {
      const { token, ...rest } = e;
      const linked = !isPendingBotid(e.botid);
      return {
        ...rest,
        botid: linked ? e.botid : null,
        status: e.status ? JSON.parse(e.status) : undefined,
        tier: 2,
        user: e.billing,
        has_token: linked,
        token_status: statuses.get(e.n),
      };
    }),
  ].sort((a: any, b: any) => new Date(b.end).getTime() - new Date(a.end).getTime()));
});

BillingSubscriptions.get("/:id", async function (req: any, res: any) {
  try {
    let found =
      await prisma.prime.findFirst({ where: { user: res.locals.user_id, id: req.params.id } }) ||
      await prisma.premium.findFirst({
        where: { n: parseInt(req.params.id), billing: res.locals.user_id },
        select: {
          n: true,
          botid: true,
          name: true,
          end: true,
          serverid: true,
          avatar: true,
          discriminator: true,
          status: true,
          autorenew: true,
          period: true,
          token: true,
        },
      })

    if (!found) throw Error("404");
    if (!("botid" in found)) return res.json({ ...found, period: found.period || 1 });

    // `token` is selected only to derive token_status and is stripped here — it must never be
    // serialised into a response. A pending row's sentinel botid is hidden the same way.
    const { token, ...rest } = found;
    const linked = !isPendingBotid(found.botid);
    return res.json({
      ...rest,
      botid: linked ? found.botid : null,
      period: found.period || 1,
      has_token: linked,
      token_status: await getTokenStatus(found.n, found),
    });
  } catch (err: any) {
    res.status(err.message === "404" ? 404 : 500).json({ error: "error while getting subscriptions" });
  }
});

BillingSubscriptions.put("/", async function (req: any, res: any) {
  if (!res.locals.user_id || !req.body.id) return res.status(500).json({ success: false });
  if (req.body.tier === 1) {
    const prime = await prisma.prime.findUnique({ where: { id: req.body.id } });
    if (prime && prime.user === res.locals.user_id) await prisma.prime.update({
      where: { id: prime.id },
      data: {
        period: req.body.period,
        autorenew: req.body.autoRenew,
      },
    }
    );
  } else {
    const premium = await prisma.premium.findUnique({ where: { n: parseInt(req.body.id) } })
    if (premium && premium.billing === res.locals.user_id) await prisma.premium.update({
      where: { n: premium.n },
      data: {
        period: req.body.period,
        autorenew: req.body.autoRenew ? 1 : 0,
      },
    });
  }
  return res.json({ success: true });
});

export default BillingSubscriptions;
