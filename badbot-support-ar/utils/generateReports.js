const SupportActive = require('../database/models/supportActive');
const SupportMessages = require('../database/models/supportMessages');
const config = require('../config.json');
const db = require('../database/db');

/**
 * @class Reports
 *
 * @param {Object} params - The parameters for the report
 * @param {Date} params.startTime - The start time for the report
 * @param {Date} params.endTime - The end time for the report
 * @param {String} [params.supportId] - The support ID for the report (optional)
 */
class Reports {
  constructor({ startTime, endTime, supportId = undefined }) {
    this.startTime = startTime;
    this.endTime = endTime;
    this.supportId = supportId;
    this.timeZone = 'Asia/Riyadh';

    // this.threshold = 60000 * 5; // 5 minutes
  }

  /**
   * @param {Object} params
   * @param {('messages'|'activeTime')} params.type - The type of report to generate
   * @returns {Map<String, Object>} - Returns a Map with the report data or false if no data was found.
   *                                            Example: Map { 'supportId' => { sequenceTimes: [{ startTime: 1629494400000, endTime: 1629494400000 }], supportTime: 1287804 } }
   * @throws {Error}
   * @memberof Reports
   * @description Generate reports based on the type
   * @example
   * const reports = new Reports(startTime, endTime);
   * reports.generate({ type: 'messages' });
   * reports.generate({ type: 'activeTime' });
   */
  async generate({ type }) {
    var tableName;
    if (type === 'messages') {
      tableName = 'support_messages';
      this.threshold = 60000 * 5; // 5 minutes
    } else if (type === 'activeTime') {
      tableName = 'support_active';
      this.threshold = 60000 * 15; // 15 minutes
    }
    if (!tableName) throw new Error('Invalid report type');

    // Build the query
    let query = db(tableName)
      .select(
        'support_id',
        'role_id',
        db.raw("DATE(created_at AT TIME ZONE 'Asia/Riyadh') as date"),
        db.raw("array_agg(created_at ORDER BY created_at) as timestamps")
      );

    if (type === 'activeTime') {
      query = query.select(db.raw("array_agg(reason ORDER BY created_at) as reasons"));
    }

    query = query
      .whereBetween('created_at', [this.startTime, this.endTime])
      .groupBy('support_id', 'role_id', db.raw("DATE(created_at AT TIME ZONE 'Asia/Riyadh')"))
      .orderBy('support_id')
      .orderBy('date');

    if (this.supportId) {
      query = query.where('support_id', this.supportId);
    }

    const data = await query;

    if (!data.length) return new Map();
    const result = new Map();
    
    data.forEach((s) => {
      const {
        support_id: supportId,
        role_id: roleId,
        date,
        timestamps,
        reasons
      } = s;

      // Convert timestamps to Date objects
      const timestampDates = timestamps.map(ts => new Date(ts));
      
      let startSupportTime = timestampDates[0];
      let supportTime = 0;
      let messagesCount = 0;
      const info = config.supportChannels.find((c) => c.roleId === roleId);
      var reasonsList = reasons?.length
        ? [isNaN(+reasons[0]) ? reasons[0] : info.reasons[reasons[0]].reason]
        : [];
      let totalTimes = [];

      timestampDates.forEach((timestamp, index) => {
        if (index > 0) {
          const timeDifference = timestamp - timestampDates[index - 1];
          if (timeDifference <= this.threshold) {
            if (reasons?.length) {
              let reason = reasons[index];
              reasonsList.push(
                isNaN(+reason) ? reason : info.reasons[reason].reason
              );
            } else messagesCount++;
            supportTime += timeDifference;
          } else {
            totalTimes.push({
              reasons: reasonsList,
              startTime: startSupportTime,
              time:
                type === 'activeTime'
                  ? supportTime + this.threshold
                  : supportTime,
              messages: messagesCount,
            });
            if (reasons?.length)
              reasonsList = [
                isNaN(reasons[index])
                  ? reasons[index]
                  : info.reasons[reasons[index]].reason,
              ];
            else reasonsList = [];
            supportTime = 0;
            messagesCount = 0;
            startSupportTime = timestamp;
          }
        }
      });

      totalTimes.push({
        reasons: reasonsList,
        startTime: startSupportTime,
        time:
          type === 'activeTime' ? supportTime + this.threshold : supportTime,
        messages: messagesCount,
      });

      const totalSupportTime = totalTimes.reduce(
        (total, time) => total + time.time,
        0
      );
      let total_messages = 0;
      const totalTimesSupportsSequence = totalTimes.map((curr) => {
        total_messages += curr.messages;
        let startTime = new Intl.DateTimeFormat('en-US', {
          timeZone: this.timeZone,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
          .format(new Date(curr.startTime))
          .split(' ')[0];
        let endTime = new Intl.DateTimeFormat('en-US', {
          timeZone: this.timeZone,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
          .format(new Date(new Date(curr.startTime).getTime() + curr.time))
          .split(' ')[0];
        return {
          reasons: curr.reasons,
          startTime: startTime.startsWith('24')
            ? '00' + startTime.slice(2)
            : startTime,
          endTime: endTime.startsWith('24') ? '00' + endTime.slice(2) : endTime,
          messages: curr.messages,
        };
      });

      if (!result.has(supportId)) {
        result.set(supportId, new Map());
      }

      const dateStr = new Date(date).toISOString().split('T')[0];
      result.get(supportId).set(dateStr, {
        sequenceTimes: totalTimesSupportsSequence,
        supportTime: totalSupportTime,
        total_messages,
      });
    });

    return result;
  }
}

module.exports = Reports;