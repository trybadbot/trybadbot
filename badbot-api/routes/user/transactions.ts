import { prisma } from '../../base/prisma';
import { getUsersByIds } from '../../_utils/userCache';

export default async function UserTransactions(req: any, res: any) {
  let page =
    typeof req.query.page === "string" && req.query.page && req.query.page.match(/^[0-9]+$/) !== null
      ? Number(req.query.page)
      : 1;

  const allLogsCount = await prisma.transactions.count({
    where: {
      OR: [
        { from: res.locals.user_id },
        { to: res.locals.user_id }
      ]
    }
  });

  let pages = Math.ceil(allLogsCount / 20);
  if (pages === 0) pages = 1;
  if (page > pages) page = pages;

  const transactions = await prisma.transactions.findMany({
    where: {
      OR: [{ from: res.locals.user_id }, { to: res.locals.user_id }],
    },
    orderBy: {
      time: 'desc',
    },
    skip: (page - 1) * 20,
    take: 20,
  });

  const userIDS = [
    ...transactions.map((p: { to: string }) => p.to),
    ...transactions.map((p: { from: string }) => p.from),
  ] as string[];

  const uniq = [...new Set(userIDS)];

  const usersArrayRaw = await getUsersByIds(uniq);
  const usersArray = usersArrayRaw
  .filter(Boolean)
  .map(user => ({
    id: user.id,
    name: user.name || "unknown",
    avatar: user.avatar || "https://cdn.discordapp.com/embed/avatars/0.png",
    discriminator: user.discriminator ? String(user.discriminator).padStart(4, "0") : "0000",
  }));

  const users = usersArray.filter(Boolean);

  return res.json({
    page: page,
    pages: pages,
    users: users,
    transactions: transactions.map((t) => ({
      ...t,
      ...(t.from !== "282859044593598464"
        ? t.to === res.locals.user_id
          ? { credits: Number(t.credits) - (t.tax ? Number(t.tax) : Number(t.credits) * (5 / 100)) }
          : {}
        : {}),
      balance: t.from === res.locals.user_id ? t.balance : null,
      to_balance: t.to === res.locals.user_id ? t.to_balance : null,
    })),
  });
}
