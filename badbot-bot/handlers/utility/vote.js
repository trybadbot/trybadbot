const checkAllow = require('../../assets/command_allow');
const humanizeDuration = require('humanize-duration');
const moment = require('moment');
const { default: databaseService } = require('../../services/database');

module.exports = async (msg, result, __) => {
  if (!checkAllow(msg, result, undefined, 'vote', undefined, 'utility')) return;
  const user = await databaseService.users.get(msg.author.id, msg.author);
  if (!user || !user.id) return;

  const isTimeInPast = new Date(user.next_vote_topgg).getTime() < Date.now();
  const isEligibleDaily = new Date(user.next_daily).getTime() < Date.now();
  if (isTimeInPast || !user.next_vote_topgg) {
    return msg.reply({
      content: __('vote_success'),
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 5,
              label: __('vote_link_label'),
              url: 'https://top.gg/bot/282859044593598464/vote?utm_campaign=probot&utm_medium=vote-command&utm_source=probot',
              emoji: { name: '🤗', id: null },
            },
          ],
        },
      ],
      flags: 64,
    });
  }

  msg.reply({
    content:
      __(
        'vote_wait_time',
        humanizeDuration(moment().diff(user.next_vote_topgg, 'milliseconds'), {
          round: true,
          language: result.language,
        }),
      ) + `${isEligibleDaily ? `\n${__('vote_daily_tip', 3000)}` : ''}`,
    components: isEligibleDaily
      ? [
          {
            type: 1,
            components: [
              {
                type: 2,
                style: 5,
                label: 'Get Daily Now',
                url: 'https://probot.io/daily?utm_campaign=probot&utm_medium=daily-command&utm_source=probot',
                emoji: { name: '🤗', id: null },
              },
            ],
          },
        ]
      : [],
    flags: 64,
  });
};
