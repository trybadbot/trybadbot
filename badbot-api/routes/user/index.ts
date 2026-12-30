import { redis } from "../../base/redis"
import { levels } from '../..';
import { fetchUser } from '../../_utils/users';
export default async function UserRoute(req:any, res:any){
    const user = await fetchUser(res.locals.user_id);
    if (!user) return res.status(403).json({ error: "user not found" });
    const {
        id, name, avatar, discriminator, blacklist, balance, current_bg, current_id_bg, current_badge, ownedbgs, ownedbadges, credits, next_daily, rep, streak_count, daily_last_claim, membership_end, membership_tier, membership_period, membership_autorenew, membership_sub_id,
        profile_noColor, id_noColor, stripe_customer_id
    } = user;
    const rank = Number((await redis.zrevrank(`users_text_xp`, id)) || 0) + 1;
    const user_xp = Number((await redis.zscore(`users_text_xp`, id)) || 0);
    return res.json({
        id, name, avatar, discriminator, blacklist, current_bg, current_id_bg, current_badge, ownedbgs, ownedbadges, credits, next_daily, rep, streak_count, daily_last_claim, membership_end, membership_tier, membership_period, membership_autorenew, membership_sub_id, profile_noColor, id_noColor, stripe_customer_id,
        rank: rank,
        level: levels
            .map((l: number, i: number) => ({ l, i }))
            .filter((c) => user_xp > c.l)
            .pop()?.i,
        country: req.headers["cf-ipcountry"] || "US",
        balance: Math.round((balance || 0) * 100)/100,
        ...(avatar ? {} : { avatar: "https://discordapp.com/assets/322c936a8c8be1b803cd94861bdfa868.png" })
    });
}
