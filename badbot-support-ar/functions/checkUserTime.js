const humanizeDuration = require('humanize-duration');
const moment = require('moment');

const checkUserTime = async (client, user_id) => {
  try {
    if (!RegExp(/^(\d{17,20})$/gs).test(user_id)) return ':x: Invalid user ID';
    const user = await client.users.fetch(user_id).catch(() => {});

    if (!user) return ':x: User not found';
    const created_at = moment(user?.createdAt);
    const thirtyDaysDate = moment().subtract(30, 'days');

    if (created_at.isBefore(thirtyDaysDate))
      return `✅ This user can send credits`;

    const time_left = created_at.diff(thirtyDaysDate, 'milliseconds');
    const humanized_time = humanizeDuration(time_left, {
      round: !0,
      largest: 4,
      language: 'en',
      units: ['y', 'mo', 'w', 'd', 'h', 'm'],
    });

    return `👋 Hey, **${user.username}**, You can send credits after: **${humanized_time}**`;
  } catch (e) {
    console.log(e);
    return ':x: An error occurred while checking the user!';
  }
};

module.exports = checkUserTime;
