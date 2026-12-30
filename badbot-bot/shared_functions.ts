import parsearabic from './assets/parsearabic';
import { redis } from './base/redis';
import { database } from './base/prisma';
import Logger from '@ayanaware/logger';
import { Guild } from 'eris';
const logger = Logger.get();

export default async function getGuildSettings(guild_id: string) {
	let result: any = null;

	try {
		const cachedRaw = await redis.get(`guild_${guild_id}`);
		if (cachedRaw) {
			const normalized = typeof cachedRaw === 'string' ? cachedRaw : JSON.stringify(cachedRaw);
			const afterArabic = parsearabic(normalized);
			try {
				result = JSON.parse(afterArabic);
			} catch (err: any) {
				logger.warn(`[guild_settings] JSON parse failed for ${guild_id}: ${err.message}`);
				await redis.del(`guild_${guild_id}`).catch(() => null);
				result = null;
			}
		}
	} catch {
		result = null;
	}

	const isValid = (r: any) =>
		r && typeof r === 'object' && !Array.isArray(r) && typeof r.id === 'string';
	if (result && !isValid(result)) {
		await redis.del(`guild_${guild_id}`).catch(() => null);
		result = null;
	}

	if (!result) {
		try {
			result = await database.guild.findUnique({ where: { id: guild_id } });
			if (!result) {
				result = await database.guild.create({ data: { id: guild_id } });
			}
		} catch {
			return { id: guild_id, modules: {}, botnumber: 1 };
		}

		const safeParse = (item: any, asArray = false) => {
			if (item == null) return asArray ? [] : {};
			if (typeof item === 'object') return item;
			try {
				const parsed = JSON.parse(String(item));
				if (asArray) return Array.isArray(parsed) ? parsed : [];
				return typeof parsed === 'object' ? parsed : {};
			} catch {
				return asArray ? [] : {};
			}
		};

		const fields = [
			'modules', 'moderation', 'protection', 'auto_mod', 'welcome_2_settings',
			'commands', 'linksettings', 'leveling', 'logs', 'logs2', 'colors', 'music',
			'temp', 'anti_raid', 'voice_online', 'autoroles', 'ticket'
		];
		for (const field of fields) result[field] = safeParse(result[field]);
		result.reaction_roles = safeParse(result.reaction_roles, true);
		result.responses = safeParse(result.responses, true);

		try {
			result.notifications_twitch = await database.twitch_notifications.findMany({ where: { guild: guild_id } });
			result.starboard = await database.starboard.findMany({ where: { guild: guild_id } });
			result.message_builder = await database.messageBuilder.findMany({ where: { guild: guild_id } });
			result.notifications_youtube = await database.youtube_notifications.findMany({ where: { guild: guild_id } });
		} catch {
			result.notifications_twitch ??= [];
			result.starboard ??= [];
			result.message_builder ??= [];
			result.notifications_youtube ??= [];
		}

		try {
			await redis.set(`guild_${guild_id}`, JSON.stringify(result), 'EX', 604800);
		} catch { }
	}

	result.modules ??= {};
	result.protection ??= {};
	result.logs ??= {};
	result.temp ??= {};
	result.starboard ??= [];
	result.reaction_roles ??= [];

	if (global.botnumber === 2 && result.modules.protection !== true && Object.keys(result.protection || {}).length === 0) {
		result.protection = null;
	}

	if (!result || typeof result !== 'object') {
		return { id: guild_id, modules: {}, botnumber: 1 };
	}

	return result;
}

const ACTIVE_DEBOUNCE = 2 * 60 * 60 * 1000; // 2 hours
const INACTIVE_DEBOUNCE = 4 * 60 * 60 * 1000; // 4 hours
const CHECK_INTERVAL = 5 * 60 * 1000; // 5 minutes

let dbQueryCount = 0;

// Redis key helpers
const lastUpdateKey = (guildId: string) => `guild:${guildId}:lastUpdate`;
const lastMemberKey = (guildId: string) => `guild:${guildId}:members`;
const historyKey = (guildId: string) => `guild:${guildId}:memberCountHistory`;

// Cache helpers
async function getCachedMemberCount(guildId: string): Promise<number | null> {
	const cached = await redis.get(lastMemberKey(guildId));
	return cached ? parseInt(cached) : null;
}

async function setCachedMemberCount(guildId: string, memberCount: number, ttl: number) {
	await redis.set(lastMemberKey(guildId), memberCount.toString(), "EX", ttl / 1000);
}

async function isActiveGuild(guildId: string): Promise<boolean> {
	const history = await redis.lrange(historyKey(guildId), -5, -1);
	if (history.length < 2) return false;
	return new Set(history).size > 1;
}

async function updateMemberHistory(guildId: string, memberCount: number) {
	const key = historyKey(guildId);
	await redis.rpush(key, memberCount.toString());
	await redis.ltrim(key, -5, -1);
}

export async function checkGuildForUpdate(guild: Guild) {
	try {
		const guildId = guild.id;
		const memberCount = guild.memberCount;

		await updateMemberHistory(guildId, memberCount);

		const active = await isActiveGuild(guildId);
		const debounce = active ? ACTIVE_DEBOUNCE : INACTIVE_DEBOUNCE;

		const lastUpdateStr = await redis.get(lastUpdateKey(guildId));
		const lastUpdate = lastUpdateStr ? parseInt(lastUpdateStr) : 0;
		const now = Date.now();

		// Debounce check
		if (now - lastUpdate < debounce) {
			return;
		}

		// Cache check
		const cachedMemberCount = await getCachedMemberCount(guildId);
		if (cachedMemberCount === memberCount) return;

		await Promise.all([
			database.guild.update({ where: { id: guildId }, data: { members: memberCount } }),
			setCachedMemberCount(guildId, memberCount, debounce)
		]);

		dbQueryCount++;

		await redis.set(lastUpdateKey(guildId), now.toString(), "EX", debounce / 1000);

		logger.info(`[checkGuildForUpdate] ${guild.name} (${guildId}): Member count updated to ${memberCount}.`);
	} catch (err) {
		logger.error(`[checkGuildForUpdate] Error for guild ${guild.id}: ${String(err)}`);
	}
}

setInterval(async () => {
	try {
		if (dbQueryCount > 0) {
			logger.info(`[DB MONITOR] Last 5 minutes: ${dbQueryCount} DB queries executed.`);
			dbQueryCount = 0;
		}
	} catch (e) {
		logger.error(`[GuildUpdateLoop] ${String(e)}`);
	}
}, CHECK_INTERVAL);




export const levels = [
	'0',
	'70',
	'277',
	'625',
	'1111',
	'1736',
	'2500',
	'3402',
	'4444',
	'5625',
	'6944',
	'8402',
	'10000',
	'11756',
	'13631',
	'15625',
	'17777',
	'20069',
	'22500',
	'25069',
	'27777',
	'30625',
	'33611',
	'36736',
	'40000',
	'42500',
	'46944',
	'50625',
	'54444',
	'58402',
	'62500',
	'66736',
	'71111',
	'75625',
	'80277',
	'85069',
	'90000',
	'95069',
	'100277',
	'105625',
	'111111',
	'116736',
	'122500',
	'128402',
	'134444',
	'140625',
	'146941',
	'153402',
	'160000',
	'166736',
	'172000',
	'177000',
	'180000',
	'190000',
	'202500',
	'210069',
	'217777',
	'225625',
	'233611',
	'250000',
	'258402',
	'262560',
	'275625',
	'284444',
	'300000',
	'310069',
	'333300',
	'348265',
	'369999',
	'380060',
	'399999',
	'412345',
	'438723',
	'455889',
	'472651',
	'491050',
	'500500',
	'520784',
	'533483',
	'554552',
	'578264',
	'589774',
	'610221',
	'629442',
	'640239',
	'678875',
	'691239',
	'711111',
	'728012',
	'742379',
	'759999',
	'770869',
	'794583',
	'809541',
	'821668',
	'843354',
	'860666',
	'888888',
	'900000',
	'930000',
	'950000',
]

