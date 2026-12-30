import schedule from "node-schedule";
import cache from "../../base/cache";
import { database } from "../../base/prisma";
import moment from 'moment';
import bot from "../../base/bot";
import { TextChannel } from "eris";
const give = (uniq: string[] , roleId: string, text:string) => {
  const guild = bot.guilds.get("224308865427046402");
  if(!guild) return;
  for (const m of guild.members.values()) {
    if (!m.roles) continue;

    if (uniq.includes(m.id) && !m.roles.includes(roleId)) {
      cache.roleChanges.set(`${m.id}-${roleId}`, { user: bot.user, reason: `${text} started ..` });
      m.addRole(roleId, `${text} started ..`);
      if(text.includes("Membership")) (m.guild.channels.get("1101862008749572256") as TextChannel).createMessage({
        content: `<@!${m.id}> Welcome :wave:`,
        allowedMentions: { users: true }
      })
    }
    if (!uniq.includes(m.id) && m.roles.includes(roleId)) {
      cache.roleChanges.set(`${m.id}-${roleId}`, { user: bot.user, reason: `${text} ended!` });
      m.removeRole(roleId, `${text} ended!`);
    }
  }
};

export default async function badBotSupportCron(){
  if (global.botnumber !== 2) return;
  // every mintue
	const randomSecond = Math.floor(Math.random() * 60);
	const cronExpression = `${randomSecond} */2 * * * *`;
  schedule.scheduleJob(cronExpression, async () => {
    if (bot.guilds.has("224308865427046402")) {
      // premium
      let premiumArray: string[] = [];
      let premium = await database.premium.findMany({
        where: {
          end: {
            gte: moment().subtract(7, 'days').toDate(),
          }
        }
      })
      premium.forEach((p) => {
        if (p.billing && !premiumArray.includes(p.billing)) premiumArray.push(p.billing);
        if (p.serverowner && !premiumArray.includes(p.serverowner)) premiumArray.push(p.serverowner);
      });
      let uniq = [...new Set(premiumArray)];
      give(uniq, "399664004831903744", "Premium");
      //end premium
      // prime
      let primeArray: string[] = [];
      let date = new Date();
      date.setDate(date.getDate() - 7);
      let prime = await database.prime.findMany({where: {
          end: { gte: date },
        }});
      prime.forEach((p) => primeArray.push(p.user));
      let primeUniq = [...new Set(primeArray)];
      give(primeUniq, "590618861464715300", "Prime");
      // end prime
      // membership
      const users = await database.user.findMany({where: {membership_tier: {gt: 0}}, select: {id: true, membership_tier: true}});
      give(users.filter(u => u.membership_tier === 1001).map(u => u.id), "1101505553307541524", "Silver Membership");
      give(users.filter(u => u.membership_tier === 1002).map(u => u.id), "1101505316937552003", "Gold Membership");
      give(users.filter(u => u.membership_tier === 1003).map(u => u.id), "1101505207009022002", "Diamond Membership");

    }
  });
};
