import { Router } from "..";
import { prisma } from "../base/prisma";

// @ts-ignore
import { redis } from "../base/redis"

Router.set("userXP", async function (req, res) {
  try {

    let user = req.body.user || await prisma.user.findUnique({where: {id: req.params.user_id}});
    console.log(user);
    let doc = {
      voice_xp : Number((await redis.zscore(`members_voice_xp_${req.params.guild_id}`, req.params.user_id)) || 0),
      text_xp : Number((await redis.zscore(`members_text_xp_${req.params.guild_id}`, req.params.user_id)) || 0)
      // rank : {
      //   xp: Number((await redis.zrevrank(`members_text_xp_${req.params.guild_id}`, req.params.user_id)) || 0),
      //   voice_xp: Number((await redis.zrevrank(`members_voice_xp_${req.params.guild_id}`, req.params.user_id)) || 0)
      // }
    }
    return res.send(doc)

  } catch (e) {
    console.warn("user_xp",e);
    return res.status(505).send({error: 500})
  }
});
