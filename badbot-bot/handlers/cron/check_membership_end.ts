import { scheduleJob } from "node-schedule";
import { database } from "../../base/prisma";
import { redis } from "../../base/redis";
import moment from "moment";
import Logger from '@ayanaware/logger';

const logger = Logger.get();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function checkMembershipEnd() {
	try {
		// Distributed lock - only one bot executes
		const lockKey = 'cron:membership_check_lock';
		const lock = await redis.set(lockKey, '1', 'EX', 1800, 'NX');
		if (lock !== 'OK') {
			logger.info('[MEMBERSHIP CHECK] Another bot handling check, skipping');
			return;
		}

		logger.info('[MEMBERSHIP CHECK] START - acquired lock');

		const memberships = await database.user.findMany({
			where: {
				membership_tier: { gt: 0 }
			}
		});

		if (memberships.length === 0) {
			return;
		}

		for (const membership of memberships) {
			if (!membership.membership_end) {
				continue;
			}

			const membershipEndMoment = moment(membership.membership_end);
			const now = moment();

			if (now.isBefore(membershipEndMoment)) {
				continue;
			}

			try {
				await database.user.update({
					where: { id: membership.id },
					data: {
						membership_tier: 0,
						membership_end: null
					}
				});
			} catch (err) {
				logger.error(`[checkMembershipEnd] User ID: ${membership.id} - Update error: ${err instanceof Error ? err.message : String(err)}`);
			}

			await sleep(3000);
		}

		logger.info('[MEMBERSHIP CHECK] COMPLETED successfully');
	} catch (err) {
		logger.error(`[MEMBERSHIP CHECK] Critical error: ${err instanceof Error ? err.message : String(err)}`);
	}
}

export default function membershipCheckCron() {
	scheduleJob('0 30 * * *', () => {
		checkMembershipEnd().catch((err) => {
			logger.error(`[membershipCheckCron] Membership Cronjob error: ${err instanceof Error ? err.message : String(err)}`);
		});
	});
}
