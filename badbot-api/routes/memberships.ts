import { prisma } from "../base/prisma";
import { newPendingBotid } from "../_utils/premiumState";
import { sendTelegram } from "../_utils/utils";
import { publishRestartPremium } from "../_utils/publishRestartPremium";

export async function getMemberships(req: any, res: any) {
  if (!req.headers.authorization) return res.status(404).json({ error: "Wrong Authorization" });

  const userIdQuery = await prisma.users_Tokens.findUnique({
    where: {
      id: req.headers.authorization,
    },
  });
  if (!userIdQuery) return res.status(401).json({ error: "wrong token" });

  const premiums = await prisma.premium.findMany({
    where: { billing: userIdQuery.user },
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
    },
  });

  return res.json({
    prime: await prisma.prime.findMany({ where: { user: userIdQuery.user } }),
    premium: premiums?.map((p) => ({
      ...p,
      discriminator: String(p.discriminator).padStart(4, "0"),
      status: { url: "http://twitch.tv/pg_ksa", ...JSON.parse(p.status || "{}") },
    })),
  });
}

export async function getMembershipByType(req: any, res: any) {
  if (!req.headers.authorization) return res.status(404).json({ error: "Wrong Authorization" });

  const userIdQuery = await prisma.users_Tokens.findUnique({
    where: {
      id: req.headers.authorization,
    },
  });
  if (!userIdQuery) return res.status(401).json({ error: "wrong token" });

  const user = await prisma.user.findUnique({ where: { id: userIdQuery.user } });
  const items = { premium: [9.99, 24.99, 79.99], prime: [2.5, 6.99, 24.99] };

  if (!user) return;

  if (req.params.type !== "prime" && req.params.type !== "premium")
    return res.json({ error: "You balance is lower than expected.2" });

  // @ts-ignore
  const item = items[req.params.type];

  if (!item[req.body.item] || user.balance < item[req.body.item])
    return res.json({ error: "You balance is lower than expected.2" });

  // const update = await db
  //   .collection("users")
  //   .updateOne(
  //     { _id: userIdQuery.user, balance: { $gte: item[req.body.item] } },
  //     { $inc: { balance: -item[req.body.item] }, $currentDate: { lastModified: true } }
  //   );
  // TODO: check if lastModified will update automatically
  const u = await prisma.user.findUnique({ where: { id: userIdQuery.user } });
  if (!u || u.balance < item[req.body.item]) return res.json({ error: "You balance is lower than expected.1" });

  // A renewal (req.body.n) must target a subscription the caller already owns. Verify BEFORE charging
  // the balance, so an attacker cannot pass an arbitrary bot number to hijack/extend someone else's
  // premium or prime (and reassign its billing owner to themselves).
  if (req.body.n) {
    const owned =
      req.params.type === "prime"
        ? await prisma.prime.findFirst({ where: { id: req.body.n, user: userIdQuery.user } })
        : await prisma.premium.findFirst({ where: { n: req.body.n, billing: userIdQuery.user } });
    if (!owned) return res.status(403).json({ error: "You do not own this subscription." });
  }

  const update = await prisma.user.update({
    where: { id: userIdQuery.user },
    data: { balance: { decrement: item[req.body.item] } },
  });

  if (!update) return;

  const months = req.body.item === 2 ? 12 : req.body.item === 1 ? 3 : 1;
  let now = new Date();
  let myDate = new Date();
  myDate.setMonth(myDate.getMonth() + months);

  if (req.params.type === "prime") {
    sendTelegram(
      `${user.name} (${user.id}) paid $${item[req.body.item]} for ${req.body.n ? "renew" : "new"} prime server ......`
    );

    if (req.body.n) {
      const prime = await prisma.prime.findUnique({ where: { id: req.body.n } });
      const endDate = prime?.end ? new Date(prime.end) : new Date();
      const primeDate = prime?.end ? new Date(prime.end) : new Date();
      primeDate.setMonth(primeDate.getMonth() + months);

      await prisma.prime.update({
        where: { id: req.body.n },
        data: { end: now < endDate ? new Date(primeDate) : new Date(myDate) },
      });
    } else {
      await prisma.prime.create({ data: { autorenew: true, user: user.id, end: new Date(myDate) } });
    }

    res.json({ status: "success" });
    return;
  }

  sendTelegram(`${user.name} (${user.id}) paid $${item[req.body.item]} for ${req.body.n ? "renew" : "new"} bot ......`);

  // A new subscription creates its own row; the customer links their bot token afterwards.
  const premium = req.body.n
    ? await prisma.premium.findUnique({ where: { n: req.body.n } })
    : await prisma.premium.create({
      data: { billing: user.id, end: new Date(myDate), botid: newPendingBotid(), enabled_intents: 0 },
    });
  if (!premium) return;

  if (req.body.n && premium.end && now < premium.end) {
    myDate = new Date(premium.end);
    myDate.setMonth(myDate.getMonth() + months);
  }

  await prisma.premium.update({ where: { n: premium.n }, data: { billing: user.id, end: new Date(myDate) } });

  res.json({ status: "success" });
  const username = `${user.name}#${user.discriminator} (${user.id})`;
  sendTelegram([
    " ( WEBSITE ) \n☀☀☀☀☀☀☀☀☀☀☀☀☀☀☀☀",
    "",
    `💉 TYPE: ${req.body.n ? "renew" : "new"} `,
    `📝 BOTNUMBER: ${premium.n}`,
    `😇 USER: ${username}`,
    `⏱ END: ${myDate}`,
  ]);

  await publishRestartPremium(premium.n, "membership change");

  return;
}
