const Reports = require('../../utils/generateReports');
const {
  getMessagesReport,
  getActiveReport,
} = require('../../utils/getReportEmbed');
const MemberHelper = require('../../utils/memberHelper');
const DateHelper = require('../../utils/dateHelper');

module.exports = {
  name: 'report',
  aliases: ['تقرير'],

  async execute({ client, message, args }) {
    console.log('Reports :>> ');
    
    // Fetch member using helper
    const { member, error } = await MemberHelper.fetchMember(client, message, args);
    if (error) {
      return message.channel.send(error);
    }

    // Parse date range using helper
    let dateRange;
    try {
      dateRange = DateHelper.parseDateRange(args[1], args[2]);
    } catch (err) {
      return message.channel.send('Please provide valid dates');
    }
    
    const { startTime, endTime } = dateRange;
    const { days, rangeText, fullRange } = DateHelper.formatDateRange(startTime, endTime);
    const memberInfo = MemberHelper.formatMemberInfo(member);

    console.log('startTime :>> ', startTime);
    console.log('endTime :>> ', endTime);
    
    // generates reports
    const reports = new Reports({ startTime, endTime, supportId: memberInfo.id });
    const messages = await reports.generate({ type: 'messages' });
    const activeTime = await reports.generate({ type: 'activeTime' });
    
    // get messages report
    const messages_embed = getMessagesReport(messages, memberInfo.id, days);
    messages_embed.thumbnail = {
      url: message.guild.iconURL({ dynamic: false, extention: 'jpg' }),
    };
    
    const active_embed = getActiveReport(activeTime, memberInfo.id, days);
    active_embed.thumbnail = {
      url: message.guild.iconURL({ dynamic: false, extention: 'jpg' }),
    };
    active_embed.footer = {
      text: memberInfo.id,
      iconURL: memberInfo.avatarURL,
    };

    // send reports
    return message.channel.send({
      content: `**${memberInfo.username}**'s report for ${rangeText}\n${fullRange}`,
      embeds: [messages_embed, active_embed],
    });
  },
};