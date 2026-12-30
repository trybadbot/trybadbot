import { Router, levels } from "..";
import { prisma } from "../base/prisma";
import { redis } from "../base/redis"

Router.set("topCredits", async function (_req, res) {
  const getMine = await prisma.user.findMany({
    where: { blacklist: 0 }, // any non-zero value is a blacklist reason code
    take: 100, orderBy: {credits: "desc"},
    select: {
      name: true,
      discriminator: true,
      credits: true,
      avatar: true,
      membership_tier: true
    }
  });
  res.json(getMine);
});


Router.set("topReputation", async function (_req, res) {
  try {
    // Get top 100 users by reputation - all filtering at DB level
    const users = await prisma.user.findMany({
      where: {
        rep: { gt: 0 }
      },
      orderBy: {
        rep: 'desc'
      },
      take: 100,
      select: {
        name: true,
        rep: true,
        avatar: true,
        membership_tier: true
      }
    });

    const topReputation = users.map(user => ({
      name: user.name ?? "",
      reputation: user.rep ?? 0,
      avatar: user.avatar,
      membership_tier: user.membership_tier ?? 0,
    }));

    res.json(topReputation);
  } catch (err) {
    console.error("[topReputation] Error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});


Router.set("topXP", async function (_req, res) {
  let top = await redis.zrevrange("users_text_xp",0,99, "WITHSCORES");
  let top_members = top.filter((_x,i) => i % 2 === 0);
  let top_scores = top.filter((_x,i) => i % 2 !== 0);
  const users = await prisma.user.findMany({
    where: {
      id: { in: top_members }
    }
  });
  let getMine = top_members.map((u,i) => ({...users.find(user => user.id === u),xp: Number(top_scores[i])}));
  res.json(
    getMine.map((user) => ({
      id: user.id,
      name: user.name,
      discriminator: user.discriminator,
      xp: user.xp,
      level: levels.map((l:number,i:number) => ({l, i})).filter(c => user.xp > c.l).pop()?.i,
      avatar: user.avatar,
      membership_tier: user.membership_tier
    }))
  );
});