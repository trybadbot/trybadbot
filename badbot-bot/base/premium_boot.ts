import { exec, ExecException } from 'child_process';
import Logger from '@ayanaware/logger';

import bot from './bot';
import config from './config';
import { database } from './prisma';
import { resolveStoredToken, usesEncryptedToken } from './token_crypto';
import cron from '../handlers/cron';

const logger = Logger.get();

// Lives here rather than in index.ts so the pubsub handler can call it without importing the entry
// point — index → handlers/events → pubsub → index would be a require cycle, and the binding it
// needs would resolve during module evaluation of a partially-initialised module.
let booted = false;
let booting = false;
export const isBooted = () => booted;

// Boots this premium process from its own row. Callable late: a process whose customer has not linked
// a token yet has nothing to connect with, and is the only subscriber able to act on its own behalf,
// so booting in place when restart_premium names it is the only path that works without systemd.
export async function bootPremium(): Promise<boolean> {
	// Claimed synchronously, before any await. Two restart_premium messages in flight would otherwise
	// both pass this guard and reach bot.connect()/cron() twice — two gateway connections and every
	// scheduled job registered twice for the life of the process.
	if (booting || booted) return booted;
	booting = true;

	// Everything below runs inside try/finally so `booting` is always released. It used to be cleared
	// only on the explicit return paths, so anything that THREW — a Postgres blip on the findUnique
	// below being the obvious one — left the flag set for the life of the process. Every later
	// restart_premium then hit the `if (booting)` guard and returned immediately, so a bot that failed
	// to boot once could never be started again by any signal: permanently idle with a live, paid
	// subscription, and nothing in the logs after the first error.
	try {
		return await run();
	} finally {
		booting = false;
	}
}

async function run(): Promise<boolean> {
	const premium = await database.premium.findUnique({ where: { n: global.botnumber } });
	if (!premium) {
		logger.error("Not in SQL ... Running issue..", `bot#${global.botnumber}`);
		return false;
	}

	if (!premium.token) {
		logger.warn(`No token linked for premium#${global.botnumber} — idling until one is.`, `bot#${global.botnumber}`);
		return false;
	}

	if (!premium.end || new Date(premium.end) < new Date()) {
		// Only the premium host owns its unit files; elsewhere the orchestrator owns the lifecycle.
		if (config.premiumSupervisor === "systemd") {
			exec(`cd /etc/systemd/system; rm premium${global.botnumber}.service; systemctl stop premium${global.botnumber}`, function (error: ExecException | null, stdout: string, stderr: string) {
				logger.info(`stdout: ${stdout}`, `bot#${global.botnumber}`);
				logger.error(`stderr: ${stderr}`, `bot#${global.botnumber}`);
				if (error !== null) {
					logger.error(`exec error: ${error}`, `bot#${global.botnumber}`);
				}
			});
		}
		logger.warn("This bot is ended.");
		return false;
	}

	try {
		// n=1 (public) and n=2 (Prime) are ours and stored in PLAINTEXT by design; only Tier 2 rows are
		// encrypted. Calling decryptToken() unconditionally here threw "unrecognised token envelope" on
		// the core bots and left premium1/premium2 idle and never connected.
		bot._token = `Bot ${resolveStoredToken(global.botnumber, premium.token)}`;
	} catch (err) {
		logger.error(
			usesEncryptedToken(global.botnumber)
				? `Could not decrypt the stored bot token: ${err}`
				: `Could not read the stored plaintext bot token: ${err}`,
			`bot#${global.botnumber}`
		);
		return false;
	}

	// The customer owns the application now, so privileged intents are theirs to grant. They are
	// verified when the token is linked; this is only a safety net for a customer who revoked them
	// afterwards, in which case Discord rejects the identify and the process exits.
	if (global.botnumber > 2 && !premium.enabled_intents) bot.options.intents = 0;
	logger.info(`BOT HAS INTENTS === ${bot.options?.intents}`, `bot#${global.botnumber}`);

	booted = true;
	bot.connect();
	cron();
	return true;
}
