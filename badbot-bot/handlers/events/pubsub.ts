import bot from '../../base/bot';
import path from "path";
import getGuildSettings from '../../shared_functions';
import { setupAutomod } from '../modules/automod_v2';
import { rrPub } from '../modules/reaction_roles';
import handleVotes from '../votes';
import { database } from '../../base/prisma';
import reconcile from '../../start';
import { bootPremium, isBooted } from '../../base/premium_boot';
import sendEmbedFromDashboard from '../../assets/embed.js';
import { hanldeColorset } from '../modules/colorset';
import { redis } from '../../base/redis';
import { verifyInbound } from '../../base/internalSign';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

export const requireUncached = (module: string) => {
	const base = require.main?.path!;
	const target = (module ?? "").trim();
	// `reload` content is untrusted: never load an absolute path or escape the app root via `..`.
	if (!target || path.isAbsolute(target)) {
		throw new Error(`requireUncached: rejected non-relative module "${target}"`);
	}
	const resolved = path.resolve(base, target);
	if (path.relative(base, resolved).startsWith("..")) {
		throw new Error(`requireUncached: rejected path outside app root "${target}"`);
	}
	const filePath = require.resolve(resolved);
	if (path.relative(base, filePath).startsWith("..")) {
		throw new Error(`requireUncached: resolved outside app root "${filePath}"`);
	}
	delete require.cache[filePath];
	return require(filePath);
};

// A signing-key or clock split rejects EVERY message on every channel, so this is reported as a
// throttled running count rather than per message.
const REJECT_REPORT_INTERVAL = 60 * 1000;
let rejectedSinceReport = 0;
let lastRejectReport = 0;

export default async function Pubsub(channel: string, rawMessage: string) {
	// Authenticate the message before acting on it: unsigned, tampered, or stale messages are rejected.
	const verified = verifyInbound(rawMessage);
	if (!verified.accept) {
		rejectedSinceReport++;
		if (Date.now() - lastRejectReport >= REJECT_REPORT_INTERVAL) {
			logger.warn(`[BUS] Rejected ${rejectedSinceReport} unsigned/tampered/stale message(s), most recently on '${channel}'. A bus that rejects everything means INTERNAL_SIGNING_SECRET/SOCKET_AUTH differ between services, or host clocks are more than 5 minutes apart.`);
			rejectedSinceReport = 0;
			lastRejectReport = Date.now();
		}
		return;
	}
	// `message` = unwrapped inner string (some handlers read the raw form, e.g. automod_updated uses
	// the raw guild id); `msg` = its parsed form.
	const message = verified.raw;
	const msg: any = verified.payload;
	if(channel === "automod_updated") {
		let guildId = message;

		if (!bot.guilds.has(guildId)) return;
		logger.info(`Setup automod on ${guildId}`);

		const result = await getGuildSettings(guildId);
		if (result.botnumber !== global.botnumber || result.blacklist) return;
		await setupAutomod(guildId, result);
		return;
	};
	if (channel === "mod_actions") {
		if (msg && msg.guild && bot.guilds.has(msg.guild)) {
			try {
				let guild = bot.guilds.get(msg.guild);
				if (!guild) return;

				if (msg.action === "mute") {
					let mutedRole = guild.roles.find(r => r.name === "Muted");
					let member = guild.members.get(msg.member);
					if (mutedRole && member) await member.removeRole(mutedRole.id);
				}
				if (msg.action === "ban") {
					await guild.unbanMember(msg.member, "BadBot - Mod Actions from website");
				}
			} catch (e) {
				console.warn("website mod_actions", e);
			}
		}
	}
	if (channel === "embed") {
		return sendEmbedFromDashboard(msg);
	}
	if (channel === "reaction_roles") {
		if (!bot.guilds.has(msg.guild_id)) return;

		let result = await getGuildSettings(msg.guild_id);
		if (result.botnumber !== global.botnumber || result.blacklist) return;
		rrPub(msg);
	}
	if (channel === "colors_roles") {
		const guild = bot.guilds.get(msg.guild_id)
		if (!guild) return;
		const result = await getGuildSettings(guild.id);
		if (result.botnumber !== global.botnumber || result.blacklist) return;
		hanldeColorset(guild, msg.data, result);
	}
	if (channel === "votes") {
		const msg = JSON.parse(message);
		if (msg && msg.user) {
			handleVotes(msg);
		}
	}
	if (channel === "votes_discordbotlist") {
		if (msg && msg.id) {
			handleVotes({ user: msg.id });
		}
	}
	if (channel === "restart_premium") {
		// A message naming THIS process is handled in place, before the reconcile path. This is the
		// only route that works without systemd, and the only one that can start a bot which has never
		// had a token — such a process cannot be reconciled by anyone else if it is the sole premium
		// process in the environment.
		// Only premium processes replace themselves. Without this, a restart_premium naming 1 or 2
		// would make every public-bot / Prime process disconnect and exit(1) at once.
		if (global.botnumber > 2 && Number(msg.botnumber) === global.botnumber) {
			if (isBooted()) {
				// The row changed under a running bot — token rotation, renewal, revoke. A gateway token
				// cannot be swapped in place, so the process must be replaced.
				//
				// Exit NON-ZERO and let the supervisor do it. This deliberately depends on no environment
				// detection: systemd units carry `Restart=on-failure` and k8s Deployments default to
				// `restartPolicy: Always`, so a non-zero exit restarts under both. Earlier versions
				// branched on PREMIUM_SUPERVISOR and shelled out to `systemctl restart`; where systemctl
				// did not exist the exec failed, `run()` only logged it, and the process was left alive,
				// disconnected and `booted === true` — permanently wedged, with every later re-link
				// hitting the same dead end. Never make the teardown unconditional and the restart
				// conditional again.
				try {
					bot.disconnect({ reconnect: false });
				} catch (err) {
					logger.error(`Failed to disconnect before replacing the process: ${err}`);
				}
				// Outside the try: the process must be replaced whether or not the disconnect succeeded,
				// otherwise a throw here is what strands the bot.
				logger.warn(`restart_premium targets this running process — disconnected and exiting(1) so the supervisor restarts premium${global.botnumber} against the new row.`);
				return process.exit(1);
			}

			logger.info(`restart_premium targets this idle process (#${global.botnumber}) — attempting in-process boot.`);
			if (!await bootPremium()) {
				logger.warn(`premium#${global.botnumber} still not runnable after restart_premium — staying idle.`);
			}
			return;
		}

		// Any premium bot instance can handle restarts (with distributed lock to prevent duplicates)
		if (global.botnumber > 2 && parseInt(process.env.NODE_APP_INSTANCE!) === 0) {
			const lockKey = `restart_premium_lock:${msg.botnumber}`;
			const locked = await redis.set(lockKey, String(global.botnumber), 'EX', 120, 'NX');
			if (locked === 'OK') {
				logger.info(`Bot #${global.botnumber} reconciling premium #${msg.botnumber}`);
				reconcile(msg.botnumber);
			}
		} else {
			// Silence here used to be indistinguishable from "never delivered": the publisher sees a
			// non-zero subscriber count because this process IS subscribed, then nothing happens.
			logger.info(`restart_premium for #${msg.botnumber} not actioned by bot #${global.botnumber} (only premium processes, instance 0, reconcile other bots).`);
		}
	}
	if (channel === "vip") {

		if (msg.n === global.botnumber) {
			// A premium process subscribes before it has a gateway connection (it may be idle waiting
			// for a token), so bot.user can be undefined here — read it inside the try.
			try {
				if (!bot.user) {
					logger.warn(`vip update ignored: premium#${global.botnumber} has no gateway connection yet.`);
					return;
				}
				let botAvatar = bot.user.avatarURL ? bot.user.avatarURL : bot.user.defaultAvatarURL;
				logger.info(`editing status from website ${msg}`);
				await bot.editStatus(msg.status.presence ?? "online", {
					name: msg.status.name,
					type: msg.status.type,
					...(msg.status.type === 1 ? { url: msg.status.url } : {})
				}
				);
				await database.premium.update({
					where: { n: global.botnumber },
					data: {
						botid: bot.user.id,
						avatar: botAvatar,
						discriminator: parseInt(bot.user.discriminator),
						name: bot.user.username,
						status: JSON.stringify(msg.status),
					}
				})
			} catch (err) {
				logger.error(err);
			}

		}
	}
	if (channel === "reload") {
		if (msg.n === global.botnumber || msg.n === -1) {
			logger.info("reloading .............");
			try {
				requireUncached(msg.content);
			} catch (err) {
				logger.error(`[pubsub] reload rejected: ${err}`);
			}
		}
	}
	if (channel === "track_user") {
		// only one shard
		if (global.botnumber === 1 && bot.options.firstShardID !== 0) return;
		try {
			let user = bot.users.get(msg.userId);

			if (!user) {
				user = await bot.getRESTUser(msg.userId);
			}

			if (!user) {
				return;
			}

			const dmChannel = await user.getDMChannel();

			await dmChannel.createMessage({
				embed: msg.embed,
				components: [
					{
						type: 1,
						components: [
							{
								label: "Update Payment Method",
								type: 2,
								style: 5,
								url: msg.buttonLink
							}
						]
					}
				]
			});

			console.log(`Message sent to ${user.username}`);
		} catch (error) {
			console.error('Failed to send a DM:', error);
		}
	}
	if (channel === "global_ratelimit") {
		if (msg.retry_after) {
			bot.requestHandler.globalBlock = true;
			setTimeout(() => bot.requestHandler.globalUnblock(), parseInt(msg.retry_after + process.env.NODE_APP_INSTANCE));
		}
	}
	if (channel === "sharder" && global.botnumber === 1 && msg.clusterId === Number(global.clusterID)) {
		const shard = bot.shards.get(msg.shardId);
		if (shard && shard.status === "disconnected") {
			logger.info("Matched ====== starting shard", msg.shardId);
			shard.connect();
		} else if (!shard) {
			// Addressed to this cluster but the shard is not ours: the coordinator's clusterId maths
			// disagrees with the range base/bot.ts assigned, and no process will start this shard.
			logger.error(`[SHARDER] Told to start shard ${msg.shardId}, which this cluster (${global.clusterID}) does not own. Gateway topology is inconsistent between the sharder and the bots.`);
		} else {
			logger.warn(`[SHARDER] Ignoring start for shard ${msg.shardId}: status is '${shard.status}', not 'disconnected'.`);
		}
	}
	//logger.info('Receive message ${message}', channel);
}
module.exports.requireUncached = requireUncached;