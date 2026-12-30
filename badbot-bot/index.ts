import config, { parseEnvVar } from './base/config';

"use strict";
import Logger, { LogLevel } from '@ayanaware/logger';

const CLUSTERS_PER_SERVER = parseEnvVar('GATEWAY_CLUSTERS_PER_SERVER', config.clustersPerServer || 1);

// set log level
const logLevel: LogLevel = LogLevel[(process.env.LOG_LEVEL ?? 'INFO') as keyof typeof LogLevel] ?? LogLevel.INFO;
Logger.getDefaultTransport().setLevel(logLevel);

const logger = Logger.get();
const name = process.env.name || process.env.NAME;
logger.info(`Starting bot: (${name}) ...`);

global.botnumber = Number(name?.replace(/^\D+/g, ''));

if (!global.botnumber || isNaN(global.botnumber)) {
	logger.error("Invalid bot number. Exiting...");
	process.exit(1000);
}

if (global.botnumber > 1 || typeof process.env.NODE_APP_INSTANCE == "undefined") {
	process.env.NODE_APP_INSTANCE = "0";
}

if (global.botnumber === 1 && config.serverID && CLUSTERS_PER_SERVER) {
	global.clusterID = parseInt(process.env.NODE_APP_INSTANCE) + ((config.serverID - 1) * CLUSTERS_PER_SERVER);
} else {
	global.clusterID = 1;
}

import bot from './base/bot';
import { redactSecrets } from './base/redact';

import events from './handlers/events';
import { bootPremium } from './base/premium_boot';


export const voiceServers = new Map();
export const voiceStates = new Map();
export const guildTimesCache = new Map<string, number>();

// Eris retries a failed gateway REST fetch forever, without logging, and spawns no shards — so the
// process stays up and looks healthy while serving nothing. The watchdog in base/bot.ts only hooks
// shardDisconnect, which never fires for a shard that was never created.
const GATEWAY_STALL_INTERVAL = 2 * 60 * 1000;
// A partial gap is expected while the coordinator drains the queue, so it is only worth reporting once
// startup should long since have finished. Reporting only a total gap is what let 37 permanently
// stranded shards sit unnoticed inside otherwise-healthy clusters.
const GATEWAY_STALL_GRACE = 20 * 60 * 1000;

function watchGatewayStall() {
	const startedAt = Date.now();

	setInterval(() => {
		const elapsed = Date.now() - startedAt;
		const minutes = Math.round(elapsed / 60000);

		if (bot.shards.size === 0) {
			logger.error(
				`[GATEWAY] No shard spawned after ${minutes}m — the gateway REST fetch through REST_PROXY_HOST is failing and Eris is retrying it silently.`,
				`bot#${global.botnumber}`
			);
			return;
		}

		const notReady = bot.shards.filter((shard) => shard.status !== "ready");
		if (!notReady.length) return;
		if (notReady.length < bot.shards.size && elapsed < GATEWAY_STALL_GRACE) return;

		logger.error(
			`[GATEWAY] ${notReady.length}/${bot.shards.size} shard(s) not ready after ${minutes}m: ` +
			notReady.map((shard) => `${shard.id}:${shard.status}`).join(', '),
			`bot#${global.botnumber}`
		);
	}, GATEWAY_STALL_INTERVAL);
}

(async () => {
	logger.info("Connected to the database.");

	// Subscribe BEFORE deciding whether this process can run. events() is what registers
	// pub.on('message') and pub.subscribe('restart_premium'), so returning early on a missing token —
	// as this used to — left the process deaf to the very signal that links its token. Production hid
	// that behind the hundreds of other premium processes listening; anywhere with a single bot it is
	// a deadlock, because the only process that can be started is the one that is not listening.
	events();

	bot.on("shardReady", (id: number) => {
		logger.info(`[Sharder] started successfully`, `bot#${global.botnumber}/${id}`);
	});

	bot.SpamDetector = new Map();

	if (await bootPremium()) {
		watchGatewayStall();
	} else {
		logger.warn(`premium#${global.botnumber} is idle and listening for restart_premium.`, `bot#${global.botnumber}`);
	}
})();

process.on('uncaughtException', function (exception) {
	logger.warn('uncaughtException');
	logger.warn(redactSecrets(exception, bot._token));
});
process.on('unhandledRejection', (reason: PromiseRejectionEvent) => {
	logger.warn('unhandledRejection');
	logger.warn(redactSecrets(reason, bot._token));
});
process.on('exit', (code) => {
	logger.warn(`About to exit with code: ${code}`);
});
process.on('warning', (warning) => {
	logger.warn("WARNING !!!!!!!");
	logger.warn(warning.name);    // Print the warning name
	logger.warn(warning.message); // Print the warning message
	logger.warn(warning.stack);   // Print the stack trace
});
