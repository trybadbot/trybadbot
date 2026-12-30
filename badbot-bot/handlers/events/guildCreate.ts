import Logger from '@ayanaware/logger';
import { Guild } from 'eris';
import countServers from '../../assets/count_servers';

import bot from '../../base/bot';
import { database } from '../../base/prisma';

import getGuildSettings from '../../shared_functions';
import { GuildResult } from './../../types/guild_result.d';

import { redis } from '../../base/redis';
import { setDailyStatsTTL } from '../../base/redis_utils';
import { getTokenStatus, setTokenStatus } from '../../base/premium_state';
import { decidePrimeSweep, remainingGraceMs } from './prime_sweep';
const updateServer = require('../../assets/update_server').default;

const logger = Logger.get();

const pendingPrimeChecks = new Set<string>();

/** The grace only defers the decision. Without a re-check an invite whose callback never completed
 *  would leave the bot sitting in that guild until some unrelated join happened to sweep again. */
function scheduleUnclaimedPrimeCheck(target: Guild, delayMs: number) {
	const { id, name } = target;
	if (pendingPrimeChecks.has(id)) return;
	pendingPrimeChecks.add(id);

	// Closes over the two strings, never the Guild: an Eris Guild owns the member/channel caches of a
	// community this bot may have left minutes ago, and the timer would pin them for the whole window.
	const timer = setTimeout(async () => {
		pendingPrimeChecks.delete(id);
		try {
			const guild = bot.guilds.get(id);
			if (!guild) return;

			const bound = await database.prime.findFirst({ where: { guild: id, end: { gt: new Date() } } });
			if (bound) return;

			logger.info(`leaving .... ${name} (${id}) prime invite never completed`);
			await guild.leave();
		} catch (err) {
			logger.error(err);
		}
	}, Math.max(delayMs, 0) + 1000);

	// Never a reason to keep the process alive.
	timer.unref?.();
}

export default async function guildCreate(guild: Guild) {
	// discord bots websites
	countServers(guild.shard.id);

	redis.hset(`daily_${guild.id}`, `members`, guild.memberCount);
	setDailyStatsTTL(guild.id);

	// UPDATE BOT NUMBER
	if (global.botnumber === 2) {
		let activePrime = await database.prime.findMany({
			where: {
				end: {
					gt: new Date()
				}
			}
		});
		let primes = activePrime.map(p => p.guild);
		logger.info("LIST ALL PRIME CREATE")
		logger.info(primes);
		const options = { joinedGuildId: guild.id, boundGuilds: primes, now: Date.now() };
		// Snapshot: the loop awaits, and leaving mutates the collection it would otherwise iterate live.
		for (const g of Array.from(bot.guilds.values())) {
			const decision = decidePrimeSweep(g, options);
			if (decision === 'keep') continue;

			if (decision === 'hold') {
				logger.info(`holding ${g.name} (${g.id}) — waiting for the prime invite callback to bind it`);
				scheduleUnclaimedPrimeCheck(g, remainingGraceMs(g, options));
				continue;
			}

			await g.leave();
			logger.info(`leaving .... ${g.name} (${g.id}) no active prime `);
		}
	}


	try {
		let result: Partial<GuildResult> = await getGuildSettings(guild.id);
		if (!result) result = { botnumber: 1 };
		updateServer(guild, global.botnumber, result);

		let premium: any = await database.premium.findMany({ where: { serverid: guild.id } });
		let premiumArray: any = [];
		if (Array.isArray(premium) && premium.length) {
			if (guild.memberCount > guild.members.size) {
				await guild.fetchAllMembers();
			}
			premiumArray = premium.filter((p: any) => (new Date(p.end) > new Date()) && bot.user.id !== p.botid && guild.members.has(p.botid));
		} else {
			premium = false;
		}

		if (!premiumArray || premiumArray.length === 0) {

			if (global.botnumber > 2) {
				let premium = await database.premium.findUnique({
					where: {
						n: global.botnumber
					}
				});
				if (premium) {
					if (premium.serverid && premium.serverid !== guild.id && !process.env.DEV) {
						logger.info(`not allowed premium... main (${premium.serverid}) leaving (${guild.id})`);
						return guild.leave();
					}

					// Count unavailable guilds too. Eris parks outage-affected guilds in a separate
					// collection, so bot.guilds alone can report zero others and let the bind+sweep
					// proceed — evicting the bot from communities that were merely mid-outage.
					const otherCount = bot.guilds.filter(g => g.id !== guild.id).length + (bot.unavailableGuilds?.size ?? 0);
					const others = bot.guilds.filter(g => g.id !== guild.id);

					// Binding on join is only unambiguous when there is nothing to sweep. The customer
					// owns this bot and it may already serve communities we have no claim over, so a
					// join must never re-point it and evict those — anyone holding Manage Server
					// somewhere could otherwise trigger that. `rebinding` is the owner-initiated
					// move-server window (billing/invite.ts, vip.js), which IS an authorised re-point.
					if (!premium.serverid && otherCount > 0 && (await getTokenStatus(global.botnumber, premium)) !== 'rebinding') {
						logger.warn(`premium ${global.botnumber} joined ${guild.id} while unbound and already in ${otherCount} other guild(s) — staying idle`);
						await setTokenStatus(global.botnumber, 'ambiguous_guild');
						return;
					}

					logger.info("premium registering...");
					await database.premium.update({
						where: { n: global.botnumber },
						data: {
							servername: guild.name,
							serverid: guild.id,
							serverowner: guild.ownerID
						}
					})
					// Clears any awaiting_guild / ambiguous_guild / rebinding left behind.
					await setTokenStatus(global.botnumber, 'active');
					others.forEach(g => {
						if (!process.env.DEV) g.leave();
					});
				}
			}

		} else {

			if (premium[0].n !== global.botnumber) {
				logger.error(`another premium (#${premium[0].n}) is already bound to guild ${guild.id}`);

				// Only leave if we are bound elsewhere. An unbound customer-owned bot must not evict
				// itself — same invariant ready.ts asserts — because this guild may be one it legitimately
				// serves for reasons unrelated to us.
				if (global.botnumber > 2 && !process.env.DEV) {
					const own = await database.premium.findUnique({ where: { n: global.botnumber } });
					if (own?.serverid && own.serverid !== guild.id) guild.leave();
				}

				return;
			}

		}

		if (result.botnumber !== global.botnumber) {
			await database.guild.update({
				where: { id: guild.id },
				data: { botnumber: global.botnumber }
			});
		}


		if (global.botnumber > 1) {
			let invites = await guild.getInvites();
			await database.guild_Invites.upsert({
				where: { id: guild.id },
				create: {
					id: guild.id,
					data: JSON.parse(JSON.stringify(invites)),
				},
				update: {
					data: JSON.parse(JSON.stringify(invites)),
				},
			});
		}

		await database.guild.updateMany({
			where: { id: guild.id },
			data: { deleted: null }
		})
		await database.actions.updateMany({
			where: { guild: guild.id },
			data: { left: null }
		});
		await redis.del(`guild_${guild.id}`);

	} catch (err) {
		logger.error(err);
	}
};
