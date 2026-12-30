import { Router } from "..";
import { prisma } from "../base/prisma";

Router.set("getStats", async function (_req, res) {
  const shardsArray = await prisma.proShards.findMany();

  const guilds = Math.floor(shardsArray
    .filter((sh) => sh.guild_count)
    .reduce((accumulator, currentValue) => accumulator + currentValue.guild_count, 0) /100000)*100000 || 0;

  const members = Math.floor(shardsArray
      .filter((sh) => sh.member_count)
      .reduce((accumulator, currentValue) => accumulator + currentValue.member_count, 0)/100000)*100000 || 0;

  res.json({ guilds, members });
});
