import Logger from '@ayanaware/logger';
import bot from '../base/bot';
import { database } from '../base/prisma';

import { redis } from '../base/redis';
import { invalidateUser } from '../base/cache_keys';
import databaseService from '../services/database';

const logger = Logger.get();
export default async function handleVotes(vote: { user: string }) {
  if (!bot || !bot.user) return;

  const doc = await databaseService.users.get(vote.user);
  if (!doc || doc.blacklist) return;

  const voteCredits = Math.floor(Math.random() * 800) + 1500;
  const dt = new Date();
  dt.setHours(dt.getHours() + 11);

  // The cooldown is enforced by the write, not by a read. `doc` comes from a cache with a 30 minute
  // TTL and both list sites retry their webhook on any non-2xx, so two deliveries of the same vote
  // otherwise both read a stale `next_vote_topgg`, both pass, and both pay out.
  const granted = await database.user.updateMany({
    where: {
      id: vote.user,
      OR: [{ next_vote_topgg: null }, { next_vote_topgg: { lte: new Date() } }],
    },
    data: {
      next_vote_topgg: dt,
      lastModified: new Date(),
      credits: { increment: voteCredits },
    },
  });
  if (granted.count === 0) return;

  await invalidateUser(vote.user);

  const updated = await database.user.findUnique({ where: { id: vote.user }, select: { credits: true } });

  await database.transactions
    .create({
      data: {
        from: bot.user.id,
        to: vote.user,
        credits: voteCredits,
        balance: 0,
        to_balance: updated?.credits ?? 0,
        time: new Date(),
        reason: 'Thanks for your vote ❤️',
      },
    })
    .catch((err) => logger.error(`db error in votes file: ${err}`));

  const xp = Number((await redis.zscore(`users_text_xp`, doc.id)) || 0);

  logger.info(`[VOTES] SEND A DM ${vote.user} (${doc.name}) XP(${xp})`);

  // Sent only once the grant has landed. The old order thanked the user for credits that a duplicate
  // delivery, or a write that failed, meant they never received.
  const DM = await bot.getDMChannel(doc.id).catch(() => undefined);
  DM?.createMessage(`:white_check_mark: ** Thanks for your vote, we have given you $${voteCredits} credits.**`).catch(
    () => undefined,
  );
}
