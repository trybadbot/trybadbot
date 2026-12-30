import { GuildResult } from './../../types/guild_result.d';
import checkAllow from '../../assets/command_allow';
import humanizeDuration from 'humanize-duration';
import { default as databaseService } from '../../services/database';
import { CommandInteraction, Message, TextChannel } from 'eris';
import cooldownCheck from '../../assets/spam_protection';

const activeUsers = new Set<string>();

export default async function dailyCommand(
  msg: CommandInteraction<TextChannel> | Message<TextChannel>,
  result: GuildResult,
  __: Function
) {
  const userId = msg.member?.id;
  if (!checkAllow(msg, result, undefined, 'daily', undefined, 'utility')) return;
  if (!userId) return;

  if (activeUsers.has(userId)) return;
  if (cooldownCheck(`daily_${userId}`, 72000, msg, __, result)) return;

  activeUsers.add(userId);
  try {
    const user = msg.member ? await databaseService.users.get(msg.member.id, msg.member.user) : undefined;
    if (!msg.member || !user || !user.id) return;
    const now = Date.now();
    const nextDaily = user.next_daily ? new Date(user.next_daily).getTime() : 0;
    const nextVote = user.next_vote_topgg ? new Date(user.next_vote_topgg).getTime() : 0;
    // A missing or past next_daily means the daily can be claimed right now.
    const isDailyReady = nextDaily <= now;

    const hasMembership = [1002, 1003].includes(user.membership_tier);
    if (hasMembership) {
      if (!isDailyReady) {
        return msg.reply?.({
          content: __(
            'daily_credits_refreshes_description',
            msg.member.username,
            humanizeDuration(nextDaily - now, { round: true, language: result.language || 'en' })
          )
        });
      }
      let redirectMessage = __('daily_credits_redirect', msg.member.username, 'https://probot.io/daily');
      if (
        redirectMessage === 'daily_credits_redirect' ||
        !redirectMessage.includes(msg.member.username)
      ) {
        redirectMessage = `Hey ${msg.member.username}, to claim your daily reward, visit https://probot.io/daily`;
      }
      return msg.reply?.({
        content: redirectMessage
      });
    }

    if (isDailyReady) {
      return msg.reply?.({
        content: __('daily_success'),
        components: [
          {
            type: 1,
            components: [
              {
                type: 2,
                style: 5,
                label: __('daily_link_label'),
                url: 'https://probot.io/daily?utm_campaign=probot&utm_medium=daily-command&utm_source=probot',
                emoji: { name: '🤗', id: null }
              }
            ]
          }
        ],
        flags: 64
      });
    }

    // Only reached while waiting, so nextDaily - now is positive. (humanizeDuration drops the
    // sign, so calling it with a past next_daily would print the time *since* the last daily.)
    const isEligibleVote = nextVote < now;
    return msg.reply?.({
      content:
        __(
          'daily_wait_time',
          humanizeDuration(nextDaily - now, { round: true, language: result.language || 'en' })
        ) + (isEligibleVote ? `\n${__('daily_vote_tip', 2600)}` : ''),
      components: isEligibleVote
        ? [
            {
              type: 1,
              components: [
                {
                  type: 2,
                  style: 5,
                  label: __('vote_link_label'),
                  url: 'https://top.gg/bot/282859044593598464/vote?utm_campaign=probot&utm_medium=vote-command&utm_source=probot',
                  emoji: { name: '🤗', id: null }
                }
              ]
            }
          ]
        : [],
      flags: 64
    });
  } catch (err) {
    console.error('[dailyCommand]', err);
  } finally {
    activeUsers.delete(userId);
  }
}
