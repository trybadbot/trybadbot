class DateHelper {
  static getDateRange(daysBack = 1) {
    const endTime = new Date();
    endTime.setDate(endTime.getDate() + 1);
    endTime.setHours(0, 0, 0, 0);

    const startTime = new Date();
    startTime.setDate(startTime.getDate() - daysBack + 1);
    startTime.setHours(0, 0, 0, 0);

    return { startTime, endTime };
  }

  static parseDateRange(startArg, endArg) {
    let startTime, endTime;

    if (!startArg) {
      return this.getDateRange(1);
    }

    if (!isNaN(startArg)) {
      return this.getDateRange(parseInt(startArg));
    }

    startTime = new Date(startArg);
    if (startTime == 'Invalid Date') {
      throw new Error('Invalid start date provided');
    }

    if (endArg) {
      if (!isNaN(endArg)) {
        endTime = new Date(startArg);
        endTime.setDate(endTime.getDate() + parseInt(endArg));
      } else {
        endTime = new Date(endArg);
        if (endTime == 'Invalid Date') {
          throw new Error('Invalid end date provided');
        }
      }
    } else {
      endTime = new Date(startArg);
      endTime.setDate(endTime.getDate() + 1);
    }

    startTime.setHours(0, 0, 0, 0);
    endTime.setHours(0, 0, 0, 0);

    return { startTime, endTime };
  }

  static getDaysBetween(startTime, endTime) {
    return Math.floor((endTime - startTime) / (1000 * 60 * 60 * 24));
  }

  static formatDateRange(startTime, endTime) {
    const days = this.getDaysBetween(startTime, endTime);
    const isToday = endTime.toDateString() === new Date(Date.now() + 86400000).toDateString();
    
    return {
      days,
      rangeText: `${isToday ? 'the last ' : ''}**${days}** days`,
      fullRange: `**${startTime.toDateString()}** => **${endTime.toDateString()}**`
    };
  }
}

module.exports = DateHelper;