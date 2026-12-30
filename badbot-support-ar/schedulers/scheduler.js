const cron = require('node-cron');
const ms = require('ms');
const config = require('../config.json');
const { client } = require('../client');
const Reports = require('../utils/generateReports');
const {
  getMessagesReport,
  getActiveReport,
  getTopReport,
} = require('../utils/getReportEmbed');

const cronOption = {
  scheduled: true,
  timezone: 'Asia/Riyadh',
};

/**
 * Generate and send reports for support members
 * @param {Object} params - Parameters for report generation
 * @param {Date} params.startTime - Start date for the report
 * @param {Date} params.endTime - End date for the report
 * @param {string} params.reportType - Type of report ('weekly' or 'monthly')
 * @param {number} params.days - Number of days for the report period
 */
async function generateAndSendReports({ startTime, endTime, reportType, days }) {
  const { supportServerId, logsServerId, supportChannels } = config;
  const supportServer = client.guilds.cache.get(supportServerId);
  const logsServer = client.guilds.cache.get(logsServerId);

  console.log(
    `${reportType.charAt(0).toUpperCase() + reportType.slice(1)} report from`,
    startTime.toDateString(),
    'to',
    endTime.toDateString()
  );

  /* 
   get all server members then check for every support if has been inactive
   because support will not be included in the data if he/she is not active in the server
  */
  const serverMembers = await supportServer.members.fetch();
  const supportMembers = serverMembers.filter((member) =>
    supportChannels.some((s) => member.roles.cache.has(s.roleId))
  );
  console.log(supportMembers.size);

  // generate reports
  const reports = new Reports({ startTime, endTime });
  const messages = await reports.generate({ type: 'messages' });
  const activeTime = await reports.generate({ type: 'activeTime' });

  // get messages report
  const sendPromises = supportMembers.map(async (member) => {
    const messages_embed = getMessagesReport(messages, member.id, days);
    messages_embed.thumbnail = {
      url: `${supportServer.iconURL({ dynamic: false, extention: 'jpg' })}`,
    };
    const active_embed = getActiveReport(activeTime, member.id, days);
    active_embed.thumbnail = {
      url: `${supportServer.iconURL({ dynamic: false, extention: 'jpg' })}`,
    };
    active_embed.footer = {
      text: `${member.id}`,
      iconURL: `${member.displayAvatarURL({ dynamic: false, extention: 'jpg' })}`,
    };
    let channel = await logsServer.channels.cache.find(
      (c) => c.topic && c.topic.includes(member.id)
    );
    if (!channel) {
      const category = await logsServer.channels.create({
        name: member.user.username,
        type: 4,
      });
      channel = await logsServer.channels.create({
        name: member.user.username,
        parent: category.id,
        topic: member.id,
      });
    }
    return channel.send({
      content: `**${member.user.username}**'s ${reportType} report is ready.\n**${startTime.toDateString()}** => **${endTime.toDateString()}**`,
      embeds: [messages_embed, active_embed],
    });
  });

  await Promise.all(sendPromises);

  // Send top supports report
  await sendTopSupportsReport({
    logsServer,
    reportType,
    startTime,
    endTime,
    messages
  });
}

/**
 * Send top supports report to the appropriate channel
 */
async function sendTopSupportsReport({ logsServer, reportType, startTime, endTime, messages }) {
  const channelName = reportType === 'weekly' ? 'top-week' : 'top-month';
  const topChannel = await logsServer.channels.cache.find(
    (c) => c.name === channelName
  );

  if (!topChannel) {
    console.info(`${reportType.charAt(0).toUpperCase() + reportType.slice(1)} top channel not found!`);
    return;
  }

  // get top supports
  const formattedDate = `${startTime.toLocaleDateString('en-US', { month: 'long' })} ${String(startTime.getMonth() + 1).padStart(2, '0')}, ${startTime.getFullYear()}`;
  
  if (reportType === 'weekly' && endTime.getDate() === 7) {
    await topChannel.send({ content: `# ${formattedDate}` });
    await topChannel.send({
      content: `## Week ${Math.ceil(endTime.getDate() / 7)}`,
    });
  } else if (reportType === 'weekly') {
    await topChannel.send({
      content: `## Week ${Math.ceil(endTime.getDate() / 7)}`,
    });
  } else if (reportType === 'monthly') {
    await topChannel.send({ content: `# ${formattedDate}` });
  }

  const supports = getTopReport(messages);
  return topChannel.send({
    content: `**Top Active Supports**\n\n${supports.map((s, i) => `${i + 1}. <@${s.supportId}>: ${s.total_messages} (${ms(s.total_times, { long: true })})`).join('\n')}`,
    allowedMentions: { parse: [] },
  });
}

// Weekly report
cron.schedule(
  '50 23 7,14,21,28 * *',
  async () => {
    let endTime = new Date();
    endTime.setHours(23, 59, 59, 999);
    let startTime = new Date(
      endTime.getFullYear(),
      endTime.getMonth(),
      endTime.getDate() - 7
    );
    startTime.setHours(23, 59, 59, 999);

    await generateAndSendReports({
      startTime,
      endTime,
      reportType: 'weekly',
      days: 7
    });
  },
  cronOption
);

// Monthly report
cron.schedule(
  '50 23 28-31 * *',
  async () => {
    let now = new Date();
    let tomorrow = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1
    );
    if (now.getMonth() !== tomorrow.getMonth()) {
      // first and last day of the month
      let startTime = new Date(now.getFullYear(), now.getMonth(), 1);
      startTime.setHours(0, 0, 0, 0);
      let endTime = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      endTime.setHours(23, 59, 59, 999);

      await generateAndSendReports({
        startTime,
        endTime,
        reportType: 'monthly',
        days: 7  // Keeping original value as requested
      });
    }
  },
  cronOption
);