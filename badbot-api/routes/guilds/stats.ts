import { redis } from './../../base/redis';
import moment from 'moment';
import { clickhouse } from '../../base/clickhouse';

export default async function GuildStats(req: any, res: any) {
    const allStatsDuration = ['1', '7', '14', '30', '90', '180', '360'];
    const premiumStats = ['90', '180', '360'];
    if (!allStatsDuration.includes(req.query.duration)) return res.status(404).json({ error: 404 });
    if (res.locals.serverSettings.botnumber < 2 && premiumStats.includes(req.query.duration)) return res.status(403).json({ error: "premium only." });
    
    // Keep existing Redis logic for duration '1'
    if (req.query.duration === '1') {
        let today = await redis.hgetall(`daily_${req.params.guild_id}`);
        return res.json(today || {});
    }

    const duration = Number(req.query.duration);
    const guildId = req.params.guild_id;
    const cacheKey = `clickhouse_stats_${guildId}_${duration}`;
    
    // Check for cached results (6 hours cache)
    const cached = await redis.get(cacheKey);
    if (cached) {
        return res.json(JSON.parse(cached));
    }

    try {
        const startDate = moment().subtract(duration, "days").format('YYYY-MM-DD');
        
        const resultSet = await clickhouse.query({
            query: `
                SELECT 
                    toDate(record_date) as date,
                    toString(join_count) as joined,
                    toString(left_count) as left,
                    toString(member_count) as members,
                    toString(message_count) as messages
                FROM stats
                WHERE guild = {guild_id:String}
                AND record_date >= toDate({start_date:Date})
                ORDER BY record_date DESC
            `,
            query_params: {
                guild_id: guildId,
                start_date: startDate
            },
        });

        const rows = await resultSet.json();
        const query = rows.data.map((row: any) => ({
            date: new Date(row.date),
            joined: row.joined || "0",
            left: row.left || "0", 
            members: row.members || "0",
            messages: row.messages || "0"
        }));

        const result = query.length >= 4 ? query : Array(7).fill(undefined).map((_element, index) => {
            let date = moment().subtract(index + 1, "days");
            let sameDay: any = query.find((e: any) => moment(e.date).isSame(date, "day")) || {};
            return {
                date: date.toDate(),
                joined: sameDay.joined || "0",
                left: sameDay.left || "0",
                members: sameDay.members || "0",
                messages: sameDay.messages || "0"
            }
        });

        // Cache results for 6 hours (21600 seconds)
        await redis.setex(cacheKey, 21600, JSON.stringify(result));
        
        res.json(result);
    } catch (error) {
        console.error('ClickHouse query error:', error);
        // Fallback to empty result with default values
        const fallbackResult = Array(7).fill(undefined).map((_element, index) => {
            let date = moment().subtract(index + 1, "days");
            return {
                date: date.toDate(),
                joined: "0",
                left: "0", 
                members: "0",
                messages: "0"
            }
        });
        res.json(fallbackResult);
    }
};

