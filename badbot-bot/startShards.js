const { Logger } = require('@ayanaware/logger');
const {pub, redis} = require('./base/redis');
const { default: config } = require('./base/config');
const { parseEnvVar } = require("./base/config");
const { signPublish } = require('./base/internalSign');
const { IdentifyBudget, resolveIdentifyLimit, identifyBudgetLevel } = require('./base/identify_budget');
const { pickBatch } = require('./base/shard_batch');
const { afterGrant, eligibleAt } = require('./base/shard_cooldown');
const { StartWindow, DEFAULT_START_WINDOW, DEFAULT_START_LEASE_MS, START_WINDOW_KEY, parseStartWindow } = require('./base/start_window');
const { SESSION_START_KEY, IDENTIFY_LAG_MS, decodeSessionStartReport, formatDuration, identifyReserve, sessionStartRoom } = require('./base/session_start_limit');

const logger = Logger.get('Sharder');

const SHARD_START_DELAY = 6250;
const BUDGET_HOLD_INTERVAL = 5000;
const BUDGET_CALL_TIMEOUT = 5000;
const COOLDOWN_IDLE_TICK = 1000;
const SHUTDOWN_DRAIN_LIMIT = 10000;
// const EMPTY_BUCKET_INTERVAL = 1000;

// GATEWAY_SERVER_COUNT used to fall back to `config.serverCount`, which base/config.ts does not
// define. A coordinator started without the full environment therefore resolved SERVER_COUNT to 1,
// built a single bucket, and discarded every start_shards request from servers 2..N — those shards
// never connected while their processes stayed up and healthy.
const REQUIRED_TOPOLOGY = ['GATEWAY_MAX_SHARDS', 'GATEWAY_SERVER_COUNT', 'GATEWAY_CLUSTERS_PER_SERVER', 'GATEWAY_SHARDS_PER_CLUSTER'];
const missingTopology = REQUIRED_TOPOLOGY.filter((name) => process.env[name] === undefined);
if (missingTopology.length) {
	throw new Error(`Missing gateway topology variables: ${missingTopology.join(', ')}. Start the sharder with the full environment (bin/startShards.sh uses \`doppler run\`).`);
}

const MAX_CONCURRENCY = parseEnvVar('GATEWAY_MAX_CONCURRENCY', config.maxConcurrency ?? 1);
const MAX_SHARDS = parseEnvVar('GATEWAY_MAX_SHARDS', config.maxShards ?? 1);
const SHARDS_PER_CLUSTER = parseEnvVar('GATEWAY_SHARDS_PER_CLUSTER', config.shardsPerCluster ?? 1);
const SERVER_COUNT = parseEnvVar('GATEWAY_SERVER_COUNT', 1);
const CLUSTERS_PER_SERVER = parseEnvVar('GATEWAY_CLUSTERS_PER_SERVER', config.clustersPerServer ?? 1);
const SHARDS_PER_SERVER = CLUSTERS_PER_SERVER * SHARDS_PER_CLUSTER;

if (!MAX_CONCURRENCY || !SHARDS_PER_CLUSTER || !SERVER_COUNT) {
	throw new Error('Invalid configuration. Check GATEWAY_MAX_CONCURRENCY, GATEWAY_SHARDS_PER_CLUSTER, GATEWAY_SERVER_COUNT.');
}

// base/bot.ts derives a process's shard range from floor(MAX_SHARDS / SERVER_COUNT); this file
// derives the clusterId it replies with from CLUSTERS_PER_SERVER * SHARDS_PER_CLUSTER. When the two
// disagree the reply names a cluster that does not own the shard and is dropped without a log, so
// assert the single relation that keeps them equal and covers every shard exactly once.
const EXPECTED_MAX_SHARDS = SERVER_COUNT * CLUSTERS_PER_SERVER * SHARDS_PER_CLUSTER;
if (MAX_SHARDS !== EXPECTED_MAX_SHARDS) {
	throw new Error(
		`Gateway topology mismatch: GATEWAY_MAX_SHARDS=${MAX_SHARDS}, but GATEWAY_SERVER_COUNT(${SERVER_COUNT}) * ` +
		`GATEWAY_CLUSTERS_PER_SERVER(${CLUSTERS_PER_SERVER}) * GATEWAY_SHARDS_PER_CLUSTER(${SHARDS_PER_CLUSTER}) = ${EXPECTED_MAX_SHARDS}. ` +
		'Shards outside that product are never assigned to any process.'
	);
}

logger.info(`Topology: ${MAX_SHARDS} shards / ${SERVER_COUNT} server(s) / ${CLUSTERS_PER_SERVER} clusters per server / ${SHARDS_PER_CLUSTER} shards per cluster, max_concurrency ${MAX_CONCURRENCY}`);

const buckets = new Map();
for (let serverId = 1; serverId <= SERVER_COUNT; serverId++) {
	buckets.set(serverId, []);
}

const publishedOnce = new Set();
// When each shard was last granted a start, and how many times running: base/shard_cooldown.ts.
const grants = new Map();
let activeConnections = 0;
const activeBuckets = new Set();
const serverConnections = Array(SERVER_COUNT).fill(0);
// Every server's share of a batch. Below one, no server would ever be given a slot and nothing would start.
const MAX_CONCURRENT_PER_SERVER = Math.floor(MAX_CONCURRENCY / SERVER_COUNT);
if (MAX_CONCURRENT_PER_SERVER < 1) {
	throw new Error(`GATEWAY_MAX_CONCURRENCY(${MAX_CONCURRENCY}) is below GATEWAY_SERVER_COUNT(${SERVER_COUNT}): no server would be given a slot, so no shard would ever start.`);
}

// How many shards each server may have between their grant and READY at once, and how long a grant keeps its slot
// when no READY report comes: base/start_window.ts. START_WINDOW_KEY in Redis overrides the window while running.
const START_WINDOW = parseEnvVar('GATEWAY_START_WINDOW', DEFAULT_START_WINDOW);
const START_LEASE_MS = parseEnvVar('GATEWAY_START_LEASE_SECONDS', DEFAULT_START_LEASE_MS / 1000) * 1000;
if (START_WINDOW < 1 || START_LEASE_MS < 1000) {
	throw new Error(`GATEWAY_START_WINDOW(${START_WINDOW}) and GATEWAY_START_LEASE_SECONDS(${START_LEASE_MS / 1000}) must both be at least 1.`);
}
const startWindow = new StartWindow(START_LEASE_MS);
// For the once-a-minute line: how long shards took from grant to READY, and how many grants ran out their lease.
const readySeconds = [];
let expiredLeases = 0;
logger.info(
	`Start window: ${START_WINDOW} shard(s) starting at once per server (GATEWAY_START_WINDOW; set ${START_WINDOW_KEY} in Redis to change it live), ` +
	`one per process, and a grant holds its slot for up to ${START_LEASE_MS / 1000}s without a READY report.`
);

// Discord's session starts left unspent: GATEWAY_IDENTIFY_RESERVE, else a share of Discord's total (base/session_start_limit.ts).
const IDENTIFY_RESERVE = process.env.GATEWAY_IDENTIFY_RESERVE === undefined ? undefined : parseEnvVar('GATEWAY_IDENTIFY_RESERVE', 0);
if (IDENTIFY_RESERVE !== undefined && IDENTIFY_RESERVE < 0) {
	throw new Error(`GATEWAY_IDENTIFY_RESERVE(${IDENTIFY_RESERVE}) must not be negative.`);
}

const identifyLimit = resolveIdentifyLimit(process.env.GATEWAY_IDENTIFY_LIMIT_24H, MAX_SHARDS);
const budget = new IdentifyBudget(redis, identifyLimit.limit);
if (identifyLimit.warning) logger.error(`${identifyLimit.warning}; using ${identifyLimit.limit} instead.`);
logger[identifyLimit.source === 'env' ? 'info' : 'warn'](
	`Identify budget: ${identifyLimit.limit} per 24h ` +
	(identifyLimit.source === 'env'
		? '(GATEWAY_IDENTIFY_LIMIT_24H).'
		: '(derived: three full restarts of the fleet, not Discord\'s own quota). Set GATEWAY_IDENTIFY_LIMIT_24H just under session_start_limit.total from GET /gateway/bot.')
);
if (identifyLimit.limit < MAX_SHARDS) {
	logger.error(`The identify budget (${identifyLimit.limit}) is below the ${MAX_SHARDS} shards: not even one full restart of the fleet can be granted.`);
}

let isSubscribed = false;
let isShuttingDown = false;

const doSubscribe = () => {
	if (isSubscribed) return;
	pub.subscribe('start_shards', 'shard_ready', (err) => {
		if (err) {
			return logger.error(`Failed to subscribe: ${err}`);
		}
		logger.info('Subscribed to start_shards and shard_ready');
	});
};

redis.on('connect', () => {
	if (!isSubscribed) {
		doSubscribe();
		isSubscribed = true;
	}
});
redis.on('reconnecting', () => {
	isSubscribed = false; // reset on reconnect to ensure re-subscription if needed
	logger.warn('Reconnecting to Redis...');
});
redis.on('end', () => {
	isSubscribed = false;
	logger.error('Redis connection closed.');
});

async function safePublish(clusterId, shardId, serverId) {
	let delay = 1000;

	// verifing the datas
	if (typeof clusterId !== 'number' || isNaN(clusterId)) {
		logger.error(`Invalid clusterId: ${clusterId}`);
		return;
	}
	if (typeof shardId !== 'number' || isNaN(shardId)) {
		logger.error(`Invalid shardId: ${shardId}`);
		return;
	}
	if (typeof serverId !== 'number' || isNaN(serverId)) {
		logger.error(`Invalid serverId: ${serverId}`);
		return;
	}

	/* eslint-disable-next-line no-constant-condition */
	while (true) {
		try {
			await redis.publish('sharder', signPublish(JSON.stringify({ clusterId, serverId, shardId })));
			publishedOnce.add(shardId);
			logger.info(`Successfully published Shard ${shardId} for Server ${serverId}`);
			return;
		} catch (err) {
			logger.error(`Publish failed for Shard ${shardId} (Server ${serverId}): ${err}`);
			await sleep(delay); // delay before retrying
			delay = Math.min(delay * 2, 60000); // exponential backoff with 60s cap
		}
	}
}


pub.on('message', (channel, msg) => {
	if (channel === 'shard_ready') {
		onShardReady(msg);
		return;
	}
	if (channel !== 'start_shards') {
		logger.error(`Unexpected channel: ${channel}`);
		return;
	}

	// parse the message and add shards to the appropriate bucket
	// message format: "<shardId>:<serverId>:<processId>"
	const [shardId, serverId, processId] = msg.split(':').map(Number);
	if (isNaN(shardId) || isNaN(serverId) || isNaN(processId)) {
		logger.error(`Received invalid message format: ${msg}`);
		return;
	}

	if (!buckets.has(serverId)) {
		logger.error(`Discarding shard ${shardId}: serverId ${serverId} is outside the configured range 1..${SERVER_COUNT}, so it will never connect.`);
		return;
	}

	const lease = startWindow.settle(shardId);
	if (lease) {
		logger.warn(`Shard ${shardId} asked to start again ${Math.round((Date.now() - lease.grantedAt) / 1000)}s after its grant without reaching READY: its start slot is free again.`);
	}

	const bucket = buckets.get(serverId);
	if (bucket.some(entry => entry.shardId === shardId)) {
		logger.info(`Shard ${shardId} already queued for Server ${serverId}, skipping duplicate`);
	} else if (publishedOnce.has(shardId)) {
		// A shard we already served is asking again, so its first attempt failed. Append put it behind
		// a full server's backlog — another complete drain, which is as long as the bot waits before
		// giving up again, so a failed shard could never converge. Retries jump the queue instead.
		bucket.unshift({ shardId, processId });
		logger.warn(`Shard ${shardId} retrying on Server ${serverId}, Process ${processId} — queued at front`);
	} else {
		bucket.push({ shardId, processId });
		logger.info(`Shard ${shardId} assigned to Server ${serverId}, Process ${processId}`);
	}
});

// The shard is READY, so the slot its start held goes to the next one. A report for a shard this sharder holds no
// slot for is a resume, or a start granted before this sharder started, and changes nothing.
function onShardReady(msg) {
	const match = /^(\d+):/.exec(msg);
	if (!match) {
		logger.error(`Received invalid shard_ready message: ${msg}`);
		return;
	}

	const lease = startWindow.settle(Number(match[1]));
	if (!lease) return;

	const seconds = Math.round((Date.now() - lease.grantedAt) / 1000);
	readySeconds.push(seconds);
	logger.info(`Shard ${lease.shardId} READY on Server ${lease.serverId}, ${seconds}s after its grant`);
}

// The process that owns a shard, which is also the cluster a grant is addressed to.
function clusterOf(serverId, shardId) {
	const localProcessId = Math.min(
		Math.floor((shardId % SHARDS_PER_SERVER) / SHARDS_PER_CLUSTER),
		CLUSTERS_PER_SERVER - 1
	);
	return ((serverId - 1) * CLUSTERS_PER_SERVER) + localProcessId;
}

async function processShard(serverId, shard) {
	const { shardId } = shard;
	const clusterId = clusterOf(serverId, shardId);

	try {
		serverConnections[serverId-1]++;
		activeConnections++;
		logger.info(`Starting Shard ${shardId} on Server ${serverId}, Cluster ${clusterId}`);		
		await safePublish(clusterId, shardId, serverId);
	} catch (err) {
		logger.error(`Error processing Shard ${shardId} on Server ${serverId}: ${err}`);
	} finally {
		activeConnections--;
		serverConnections[serverId-1]--;
	}
}

let batchCount = 0;
// What is holding the starts, so a hold is logged when it begins and when it ends rather than every few seconds.
let holdKind = null;
let reportedConcurrency;
let ignoredWindowOverride = null;
let lastWindowSize = START_WINDOW;
// Grants by batch over the last few minutes: those Discord may not have counted yet are charged on top of its count.
const recentGrants = [];
const RECENT_GRANTS_KEPT_MS = 10 * 60 * 1000;

async function hold(kind, reason) {
	if (holdKind !== kind) logger.error(`Holding every start: ${reason}.`);
	holdKind = kind;
	await sleep(BUDGET_HOLD_INTERVAL);
}

function grantedSince(since) {
	const keepFrom = Date.now() - RECENT_GRANTS_KEPT_MS;
	while (recentGrants.length && recentGrants[0].at < keepFrom) recentGrants.shift();

	return recentGrants.reduce((sum, batch) => (batch.at >= since ? sum + batch.count : sum), 0);
}

async function startShardBatch() {
	const now = Date.now();
	for (const lease of startWindow.expire(now)) {
		expiredLeases++;
		logger.warn(`Shard ${lease.shardId} on Server ${lease.serverId} was granted ${Math.round((now - lease.grantedAt) / 1000)}s ago and has not reported READY: its start slot is free again.`);
	}

	let room;
	let rawReport;
	let rawWindow;
	try {
		[room, [rawReport, rawWindow]] = await withTimeout(
			Promise.all([budget.room(), redis.mget([SESSION_START_KEY, START_WINDOW_KEY])]),
			BUDGET_CALL_TIMEOUT,
			'Reading the identify budget'
		);
	} catch (err) {
		// Fail closed: a start that cannot be counted is one the ceiling cannot protect.
		await hold('unreadable', `the identify budget is unreadable (${err})`);
		return;
	}

	if (room <= 0) {
		await hold('exhausted', `the identify budget is exhausted (${budget.limit} granted in the last 24h) until the window frees room`);
		return;
	}

	// Discord's own count is the one that resets the token, so it caps the ledger's.
	const report = decodeSessionStartReport(rawReport);
	const discord = sessionStartRoom(
		report,
		now,
		report ? grantedSince(report.at - IDENTIFY_LAG_MS) : 0,
		identifyReserve(report ? report.total : 0, IDENTIFY_RESERVE)
	);
	if (discord.hold) {
		await hold(discord.hold.kind, discord.hold.reason);
		return;
	}
	if (holdKind) logger.warn('Starting shards again.');
	holdKind = null;

	// Discord's max_concurrency is the bucket rule: batching by a larger GATEWAY_MAX_CONCURRENCY releases two shards of
	// one real bucket together, and the second is answered with Invalid Session.
	if (report.maxConcurrency !== reportedConcurrency) {
		reportedConcurrency = report.maxConcurrency;
		if (reportedConcurrency < MAX_CONCURRENCY) {
			logger.error(`Discord reports max_concurrency ${reportedConcurrency}, below GATEWAY_MAX_CONCURRENCY=${MAX_CONCURRENCY}: batching by ${reportedConcurrency}.`);
		}
	}
	const maxConcurrency = Math.min(MAX_CONCURRENCY, report.maxConcurrency);
	const share = Math.max(1, Math.floor(maxConcurrency / SERVER_COUNT));

	const override = parseStartWindow(rawWindow);
	if (rawWindow != null && override === undefined && rawWindow !== ignoredWindowOverride) {
		logger.error(`${START_WINDOW_KEY}=${JSON.stringify(rawWindow)} is not a positive integer, so it is ignored.`);
	}
	ignoredWindowOverride = override === undefined ? rawWindow : null;
	const windowSize = override ?? START_WINDOW;
	if (windowSize !== lastWindowSize) {
		logger.warn(`Start window is now ${windowSize} per server (was ${lastWindowSize}).`);
		lastWindowSize = windowSize;
	}

	const starting = new Set();
	const picked = pickBatch(buckets, {
		maxConcurrency,
		perServer: (serverId) => Math.min(share, Math.max(0, windowSize - startWindow.inFlight(serverId))),
		limit: Math.min(room, discord.room),
		firstServer: batchCount++,
		// Asked only about a shard that would otherwise go out, so a yes is a grant (base/shard_batch.ts).
		eligible: (shard, serverId) => {
			if (now < eligibleAt(grants.get(shard.shardId))) return false;

			const clusterId = clusterOf(serverId, shard.shardId);
			if (startWindow.processBusy(clusterId) || starting.has(clusterId)) return false;
			starting.add(clusterId);
			return true;
		},
	});

	const granted = Array.from(picked.values()).reduce((sum, batch) => sum + batch.length, 0);
	if (granted === 0) {
		// Every server's window is full, or what is queued is cooling down after repeated grants or waiting for its
		// process to finish another start: look again shortly rather than spin.
		await sleep(COOLDOWN_IDLE_TICK);
		return;
	}

	// Charged before it is granted, so a ledger that cannot be written holds the starts exactly as one that
	// cannot be read does, and a crash between the two leaves the ceiling over-counted, never under.
	try {
		await withTimeout(budget.record(granted), BUDGET_CALL_TIMEOUT, 'Recording grants in the identify budget');
	} catch (err) {
		logger.error(`Could not record ${granted} grant(s) in the identify budget, holding every start: ${err}`);
		for (const [serverId, batch] of picked) buckets.get(serverId).unshift(...batch);
		await sleep(BUDGET_HOLD_INTERVAL);
		return;
	}
	recentGrants.push({ at: now, count: granted });

	const batchPromises = [];
	for (const [serverId, batch] of picked) {
		for (const shard of batch) {
			grants.set(shard.shardId, afterGrant(grants.get(shard.shardId), now));
			startWindow.admit({ shardId: shard.shardId, serverId, clusterId: clusterOf(serverId, shard.shardId), grantedAt: now });
		}
		batchPromises.push(...batch.map(shard => processShard(serverId, shard)));
	}

	await Promise.all(batchPromises);
	await sleep(SHARD_START_DELAY);
}

async function processBuckets() {
	/* eslint-disable-next-line no-constant-condition */
	while (true) {
		try {
			const totalPendingShards = Array.from(buckets.values())
				.reduce((sum, bucket) => sum + bucket.length, 0);

			if (totalPendingShards === 0) {
				await sleep(100);
				continue;
			}

			await startShardBatch();
		} catch (err) {
			// Nothing in a batch should throw, but if something does the loop must not end with the queue still full.
			logger.error('Error in shard startup process:', err);
			await sleep(BUDGET_HOLD_INTERVAL);
		}
	}
}

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function median(values) {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)];
}

// A Redis call that never settles — a half-open connection — would otherwise hold the whole loop with nothing logged.
function withTimeout(promise, ms, what) {
	let timer;
	const timeout = new Promise((_, reject) => {
		timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms}ms`)), ms);
	});

	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function ensureAllBucketsProcessed() {
	/* eslint-disable-next-line no-constant-condition */
	while (true) {
		const totalPendingShards = Array.from(buckets.values()).reduce((sum, bucket) => sum + bucket.length, 0);

		if (activeConnections === 0 && totalPendingShards === 0) {
			logger.info('All shards processed. Safe to shut down.');
			break;
		}

		logger.info(
			`Waiting for all shards to process... ` +
			`Active Connections: ${activeConnections}, Pending Shards: ${totalPendingShards}`
		);
		await sleep(500); // wait before rechecking
	}
}

process.on('SIGINT', async () => {
	if (isShuttingDown) return;
	isShuttingDown = true;
	logger.info('Sharder service shutting down...');
	try {
		await Promise.race([ensureAllBucketsProcessed(), sleep(SHUTDOWN_DRAIN_LIMIT)]); // wait for all shards to finish processing, but not for ever: an exhausted budget never drains the queue
	} catch (err) {
		logger.error('Error during shutdown:', err);
	}
	process.exit(0);
});

process.on('SIGTERM', async () => {
	if (isShuttingDown) return;
	isShuttingDown = true;
	logger.info('Sharder service terminated...');
	try {
		await Promise.race([ensureAllBucketsProcessed(), sleep(SHUTDOWN_DRAIN_LIMIT)]); // wait for all shards to finish processing, but not for ever: an exhausted budget never drains the queue
	} catch (err) {
		logger.error('Error during shutdown:', err);
	}
	process.exit(0);
});

// One line a minute says how many Identifies were granted and how close that is to the ceiling, so a loop
// shows up here long before Discord resets the token.
setInterval(async () => {
	try {
		const used = await budget.used();
		const queued = Array.from(buckets.values()).reduce((sum, bucket) => sum + bucket.length, 0);
		const message = `Identify budget: ${used}/${budget.limit} granted in the last 24h (${Math.round((used / budget.limit) * 100)}%), ${queued} queued.`;
		const level = identifyBudgetLevel(used, budget.limit);
		if (level === 'exhausted') logger.error(message);
		else if (level === 'warn') logger.warn(message);
		else logger.info(message);
	} catch (err) {
		logger.error(`Could not read the identify budget: ${err}`);
	}

	// And one says how fast shards are coming up, which is what to watch when changing the start window.
	const ready = readySeconds.splice(0);
	const expired = expiredLeases;
	expiredLeases = 0;
	const inFlight = Array.from(buckets.keys(), (serverId) => startWindow.inFlight(serverId)).join('/');
	let discord = 'Discord: no session start report.';
	try {
		const report = decodeSessionStartReport(await redis.get(SESSION_START_KEY));
		if (report) {
			discord = `Discord: ${report.remaining}/${report.total} session starts left, max_concurrency ${report.maxConcurrency}, resets in ${formatDuration(report.at + report.resetAfter - Date.now())}.`;
		}
	} catch (err) {
		discord = `Discord: could not read the session start report (${err}).`;
	}
	logger.info(
		`Starts: ${startWindow.size} in flight (${inFlight} by server, window ${lastWindowSize}), ${ready.length} READY in the last minute` +
		(ready.length ? ` (median ${median(ready)}s from grant, slowest ${Math.max(...ready)}s)` : '') +
		`, ${expired} lease(s) expired. ${discord}`
	);
	if (expired > 0 && ready.length === 0) {
		logger.warn('Start leases are running out and no shard reported READY: either the public bots run a build that does not publish shard_ready, or their starts are failing.');
	}
}, 60 * 1000).unref();

// start processing
processBuckets().catch((err) => logger.error('Error in shard startup process:', err));
