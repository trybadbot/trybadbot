const ms = require('ms');

function getMessagesReport(messages, supportId, days) {
  let total_messages = {
    count: 0,
    times: 0,
    active_dates: '',
  };
  if (messages.size && messages.get(supportId)) {
    Array.from(messages?.get(supportId).entries()).forEach(([key, value]) => {
      total_messages.times += value.supportTime;
      if (days > 1)
        total_messages.active_dates += `**${key}**: ${ms(value.supportTime, { long: true })}`;
      value.sequenceTimes.forEach((time) => {
        total_messages.count += time.messages;
        if (days == 1)
          total_messages.active_dates += `**${time.startTime} - ${time.endTime}**: ${time.messages} messages\n`;
      });
      if (days > 1)
        total_messages.active_dates += ` (${value.total_messages} messages)\n`;
    });
  }
  if (!total_messages.active_dates)
    total_messages.active_dates = 'No data found';
  else if (days > 1)
    total_messages.active_dates += `\nNote: To get more details about active time, you should provide a single date.`;

  const embed = {
    color: 0x0099ff,
    title: 'Messages Report',
    fields: [
      {
        name: 'Total Time',
        value: ms(total_messages.times, { long: true }),
        inline: true,
      },
      {
        name: 'Total Messages',
        value: total_messages.count,
        inline: true,
      },
      {
        name: 'More Details',
        value: `${total_messages.active_dates}`,
      },
    ],
  };
  return embed;
}

function getActiveReport(activeTime, supportId, days) {
  let total_active = {
    count: 0,
    times: 0,
    active_dates: '',
  };
  if (activeTime.size && activeTime.get(supportId)) {
    Array.from(activeTime?.get(supportId).entries()).forEach(([key, value]) => {
      total_active.times += value.supportTime;
      if (days > 1)
        total_active.active_dates += `**${key}**: ${ms(value.supportTime, { long: true })}`;
      let date_reasons = 0;
      value.sequenceTimes.forEach((time) => {
        total_active.count += time.reasons.length;
        date_reasons += time.reasons.length;
        if (days == 1)
          total_active.active_dates += `**${time.startTime} - ${time.endTime}**:\n${time.reasons.join('\n**,**')}\n`;
      });
      if (days > 1) total_active.active_dates += ` (${date_reasons} reasons)\n`;
    });
  }
  if (!total_active.active_dates) total_active.active_dates = 'No data found';
  else if (days > 1)
    total_active.active_dates += `\nNote: To get more details about active time, you should provide a single date.`;

  const embed = {
    color: 0x0099ff,
    title: 'Active Time Report',
    fields: [
      {
        name: 'Total Time',
        value: ms(total_active.times, { long: true }),
        inline: true,
      },
      {
        name: 'Total Reasons',
        value: total_active.count,
        inline: true,
      },
    ],
    description: `**More Details**\n${total_active.active_dates}`,
    timestamp: new Date(),
  };
  return embed;
}

function getTopReport(messages) {
  return Array.from(messages.entries())
    .map(([supportId, data]) => {
      let total_messages = 0;
      let total_times = 0;
      if (data.size) {
        Array.from(data.values()).forEach((value) => {
          total_messages += value.total_messages;
          total_times += value.supportTime;
        });
      }
      return {
        supportId,
        total_messages,
        total_times,
      };
    })
    .sort((a, b) => b.total_messages - a.total_messages);
}

module.exports = {
  getMessagesReport,
  getActiveReport,
  getTopReport,
};
