import { Router } from "..";
import { ensureActiveSubscription } from "../_utils/subscriptionGate";
import { redis } from "../base/redis"
import { getGuilds } from "../_utils/guilds"
import { prisma } from "../base/prisma";

Router.set("setUserXP", async function (req, res) {
  if (!req.headers.authorization) return res.status(404).json({ error: "No auth token specified." });

  const guilds = await getGuilds(req.headers.authorization);
  if (guilds.error) return res.status(403).json("NO_ACCESS");
  let guild = guilds.find((g: any) => g.id === req.params.guild_id);
  if(!guild?.owner) return res.status(404).json({ error: "No auth token specified." });
  if (!(await ensureActiveSubscription(req.params.guild_id, res))) return;


  if(req.params.guild_id && req.params.user_id){
    let actionType = req.body.type || "add";
    let whichXP = req.body.xpType || "text_xp";
    let xp = req.body.xp || 10;
  try {
    let user = req.body.user || await prisma.user.findUnique({where: {id: req.params.user_id}});
    console.log(user);

    type currentUserA = {
      [key: string]: number
    }

    let currentUser: currentUserA = {
      voice_xp : Number((await redis.zscore(`members_voice_xp_${req.params.guild_id}`, req.params.user_id)) || 0),
      text_xp : Number((await redis.zscore(`members_text_xp_${req.params.guild_id}`, req.params.user_id)) || 0)
    }

    var toadd = 0
    if(actionType == "add"){
      toadd = Number(xp + Number(currentUser[whichXP]));
    }else if(actionType == "subtract"){
      toadd = Number(Number(currentUser[whichXP]) - xp);
      if(toadd < 0) toadd = 0;
    }else if(actionType == "override"){
      toadd = Number(xp - Number(currentUser[whichXP]));
    }

    await redis.zadd(`members_${whichXP}_${req.params.guild_id}`, toadd, `${req.params.user_id}`);
    let newCurrentUser: currentUserA = {
      voice_xp : Number((await redis.zscore(`members_voice_xp_${req.params.guild_id}`, req.params.user_id)) || 0),
      text_xp : Number((await redis.zscore(`members_text_xp_${req.params.guild_id}`, req.params.user_id)) || 0)
    }

    return res.send(newCurrentUser)

  } catch (e) {
    console.warn("user_xp",e);
    return res.status(505).send({error: 500})
  }
}else{
  console.warn("user_xp");
  return res.status(505).send({error: "UserID or GuildID was not specified."})
}
});
