const Reports = require('../../utils/generateReports');
const ms = require('ms');
const getWeekDatesOfMonth = require('../../utils/getMonthWeeks');
const { getTopReport } = require('../../utils/getReportEmbed');

module.exports = {
  name: 'top',

  async execute({ message, args }) {
    console.log('Top Reports :>> ');
    const options = {
      day: 'daily',
      week: 'weekly',
      month: 'monthly',
    };
    if (!args[0]) args[0] = 'day';

    let startTime = new Date(),
      endTime = new Date();
    if (args[0] === 'day') {
      startTime.setHours(0, 0, 0, 0);
      endTime.setHours(23, 59, 59, 999);
    } else if (args[0] === 'week') {
      if (!args[1]) args[1] = Math.ceil(startTime.getDate() / 7); // week number
      if (args[1] < 1 || args[1] > 5)
        return message.channel.send({
          content: '> Invalid week number, please use a number between 1 and 5',
        });
      let week = getWeekDatesOfMonth(args[1]);
      startTime = week.startTime;
      endTime = week.endTime;
    } else if (args[0] === 'month') {
      startTime.setDate(1);
      startTime.setHours(0, 0, 0, 0);
      endTime.setMonth(endTime.getMonth() + 1);
      endTime.setDate(0);
      endTime.setHours(23, 59, 59, 999);
    } else {
      let date = new Date(args[0]);
      if (date == 'Invalid Date')
        return message.channel.send({
          content:
            '> Invalid date, please use a valid date or use `day`, `week`, or `month`',
        });
      startTime = date;
      startTime.setHours(0, 0, 0, 0);
      endTime = new Date(date);
      if (new Date(args[1]) != 'Invalid Date') endTime = new Date(args[1]);
      endTime.setHours(23, 59, 59, 999);
    }

    console.log('args :>> ', args);
    console.log('startTime :>> ', startTime);
    console.log('endTime :>> ', endTime);
    const reports = new Reports({ startTime, endTime });
    const messages = await reports.generate({ type: 'messages' });
    if (!messages.size)
      return message.channel.send({ content: '> No data found' });

    const supports = getTopReport(messages);

    return message.channel.send({
      content: `**Top Active Supports (${options[args[0]] ? `${options[args[0]]}${args[1] ? ` - ${args[1]}` : ''}` : args[0]})**\n\n${supports.map((s, i) => `${i + 1}. <@${s.supportId}>: ${s.total_messages} (${ms(s.total_times, { long: true })})`).join('\n')}`,
      allowedMentions: { parse: [] },
    });
  },
};
