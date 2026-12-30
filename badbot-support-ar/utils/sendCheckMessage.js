const { client } = require('../client');
const checkStillSupport = require('./checkStillSupport');
const config = require('../config.json');

const sendCheckMessage = async (message) => {
  // return console.log("Must send private message to user to check if they are still active in support channel.");
  const userId = message.author.id;
  await process.activeSupports.delete(userId);
  const user = await client.users.fetch(userId);
  const guild = client.guilds.cache.get(config.supportServerId);

  if (!user) return console.log(`User with ID \`${userId}\` not found!`);
  const checkSupport = await checkStillSupport(client, userId);
  if (checkSupport == -1)
    return console.log(`User with ID \`${userId}\` not found as support!`);
  const info = config.supportChannels[checkSupport];
  console.log('info', !!info, checkSupport, userId);
  const embed = {
    title: `${info.embed.title}`,
    description: `${info.embed.description.replace('{username}', message.author.username)}`,
    color: 0x5865f2,
    timestamp: new Date(),
    footer: {
      text: 'Support System',
      icon_url: client.user.displayAvatarURL({ dynamic: false }),
    },
    thumbnail: {
      url: guild.iconURL({ dynamic: false }),
    },
  };

  const components = [
    {
      type: 1,
      components: info.reasons
        .filter((r) => r.disabled === false)
        .map((r, i) => {
          return {
            type: 2,
            style: 2,
            custom_id: `check-support_${userId}_active_${i}_${checkSupport}`,
            label: r.reason,
          };
        }),
    },
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 1,
          custom_id: `check-support_${userId}_active__${checkSupport}`,
          label: 'اسباب اخرى',
        },
      ],
    },
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 4,
          custom_id: `check-support_${userId}_inactive`,
          label: 'غير متواجد',
        },
      ],
    },
  ];
  user
    .send({
      embeds: [embed],
      components,
    })
    .then((msg) => {
      setTimeout(async () => {
        if (
          msg?.reactions?.message?.components[0]?.components[0]?.customId?.includes(
            'check-support'
          )
        ) {
          await msg?.edit({
            content: `انتهى الوقت المحدد للرد على الرسالة.`,
            components: [],
          });
          console.log('Time ended.', userId);
        }
      }, 60000 * 5); // 5 minutes
    });
};

module.exports = sendCheckMessage;
