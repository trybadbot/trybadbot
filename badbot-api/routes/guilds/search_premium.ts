import { prisma } from '../../base/prisma';
import { getTokenStatuses, isPendingBotid } from '../../_utils/premiumState';

export default async function GuildSearchForPremium(req: any, res: any) {
    // find premium by server id
    let premiums: any = await prisma.premium.findMany({
        where: { serverid: req.params.guild_id }
    })

    const primes: any = await prisma.prime.findMany({
        where: {
            OR: [{ guild: req.params.guild_id }]
        }
    })

    const ownersIDs = [...new Set([
        ...premiums.map((premium: any) => premium.billing),
        ...primes.map((prime: any) => prime.user)
    ])];

    // const users = await db
    //     .collection("users")
    //     .find({ _id: { $in: ownersIDs } })
    //     .toArray();
    const users = await prisma.user.findMany({ where: { id: { in: ownersIDs } } });

    const premiumStatuses = await getTokenStatuses(premiums);

    const activePremium = premiums.filter((premium: any) => new Date(premium.end).getTime() > Date.now());
    const activePrime = primes.filter((prime: any) => new Date(prime.end).getTime() > Date.now());

    return res.json({
        premium: activePremium.map((premium: any) => ({
            id: isPendingBotid(premium.botid) ? null : premium.botid,
            botid: isPendingBotid(premium.botid) ? null : premium.botid,
            name: premium.name,
            discriminator: String(premium.discriminator).padStart(4, '0'),
            avatar: premium.avatar,
            end: premium.end,
            autorenew: premium.autorenew,
            user: premium.billing,
            guild: premium.serverid,
            n: premium.n,
            period: premium.period,
            status: premium.status ? JSON.parse(premium.status) : undefined,
            token_status: premiumStatuses.get(premium.n),
            has_token: !isPendingBotid(premium.botid)
        })),
        prime: activePrime,
        users: users.map((user) => ({
            id: user.id,
            name: user.name,
            discriminator: String(user.discriminator).padStart(4, '0'),
            avatar: user.avatar
        }))
    })
}