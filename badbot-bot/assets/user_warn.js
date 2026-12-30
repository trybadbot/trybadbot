const schedule = require("node-schedule");
const { redis } = require("../base/redis");
const { database } = require("../base/prisma");
const { Logger } = require('@ayanaware/logger');
const alreadyWarned = new Set();
const randomSecond = Math.floor(Math.random() * 60);
const cronExpression = `${randomSecond} */30 * * * *`;
schedule.scheduleJob(cronExpression, function () {
	alreadyWarned.clear();
});

const logger = Logger.get();

const MAX_LOCK_RETRIES = 10;
const LOCK_RETRY_DELAY_MS = 100;
const LOCK_TTL_SECONDS = 5;

async function getNextWarnId(guildId) {
	const key = `warnings_${guildId}`;
	const lockKey = `warnings_lock_${guildId}`;
	const lockValue = `${process.pid}:${Date.now()}:${Math.random()}`;

	const exists = await redis.exists(key);

	if (!exists) {
		// Try to acquire lock with bounded retries
		let lockAcquired = false;
		for (let attempt = 0; attempt < MAX_LOCK_RETRIES; attempt++) {
			lockAcquired = await redis.set(lockKey, lockValue, 'EX', LOCK_TTL_SECONDS, 'NX');
			
			if (lockAcquired) {
				break;
			}
			
			// Check if counter was initialized by another process while we waited
			if (await redis.exists(key)) {
				break;
			}
			
			await new Promise(resolve => setTimeout(resolve, LOCK_RETRY_DELAY_MS));
		}

		if (lockAcquired) {
			try {
				// Double-check after acquiring lock
				const stillMissing = !(await redis.exists(key));
				if (stillMissing) {
					const maxWarn = await database.warnings.findFirst({
						where: { guild: guildId },
						orderBy: { custom_id: 'desc' },
						select: { custom_id: true }
					});

					const startValue = maxWarn?.custom_id || 0;
					// Use SETNX to avoid overwriting if another process initialized via fallback
					await redis.setnx(key, startValue);
				}
			} finally {
				// Only delete lock if we still own it (prevents deleting another process's lock)
				const currentLockValue = await redis.get(lockKey);
				if (currentLockValue === lockValue) {
					await redis.del(lockKey);
				}
			}
		}

		// Fallback: if key still doesn't exist after lock attempts, initialize directly
		// This prevents incr() from implicitly creating the key starting at 1
		if (!(await redis.exists(key))) {
			const maxWarn = await database.warnings.findFirst({
				where: { guild: guildId },
				orderBy: { custom_id: 'desc' },
				select: { custom_id: true }
			});
			const startValue = maxWarn?.custom_id || 0;
			// SETNX ensures we don't overwrite if another process just set it
			await redis.setnx(key, startValue);
		}
	}

	return redis.incr(key);
}

async function createWarningWithRetry(guildId, memberId, admin, reason, maxRetries = 3) {
	for (let attempt = 0; attempt < maxRetries; attempt++) {
		const warnID = await getNextWarnId(guildId);
		try {
			await database.warnings.create({
				data: {
					custom_id: warnID,
					guild: guildId,
					member: memberId,
					by: admin,
					reason
				}
			});
			return warnID;
		} catch (err) {
			// Check if it's a unique constraint violation (P2002 in Prisma)
			if (err.code === 'P2002' && attempt < maxRetries - 1) {
				logger.warn(`[user_warn] Duplicate custom_id ${warnID} for guild ${guildId}, retrying...`);
				// Force refresh the counter from database
				const key = `warnings_${guildId}`;
				await redis.del(key);
				continue;
			}
			throw err;
		}
	}
}

module.exports = async (__, reason, guild, target, admin) => {
	await createWarningWithRetry(guild.id, target.id, admin, reason);

	// Set will remove dupes automatically
	if (alreadyWarned.has(`${target.id}${guild.id}${reason}`)) return;
	alreadyWarned.add(`${target.id}${guild.id}${reason}`);

	try {
		const dmChannel = await target.getDMChannel();
		if (!dmChannel) return;
		await dmChannel
			.createMessage({
				embed: {
					timestamp: new Date().toISOString(),
					footer: {
						icon_url: guild.iconURL,
						text: guild.name,
					},
					color: 16763981,
					title: __("user_warn_you_are_warned"),
					description: reason,
				},
			});
	} catch (err) {
		logger.warn(err);
	}
};
