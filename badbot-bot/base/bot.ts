// TODO: remove module.exports HACK when fully in ts
import Eris from "eris";

import config from "./config";
import { redis } from './redis';
import Logger from '@ayanaware/logger';
import { parseEnvVar } from "./config";
import { guardInvalidSession } from "./invalid_session";
import { isTerminalClose, reconnectDelay, terminalAction, terminalRetryDelay, watchdogAction } from "./shard_watchdog";
import { acquireCronLock } from "./redis_utils";
import { redactSecrets } from "./redact";
import { readSessionStartLimit, SESSION_START_INTERVAL_MS, SESSION_START_KEY, SESSION_START_MAX_AGE_MS } from "./session_start_limit";

const logger = Logger.get();

let NODE_APP_INSTANCE: number = 0;
if (process.env.NODE_APP_INSTANCE) {
	NODE_APP_INSTANCE = parseInt(process.env.NODE_APP_INSTANCE, 10);
}

const PROCESS_ID = NODE_APP_INSTANCE;
const SERVER_ID = config.serverID ?? 1;
const MAX_SHARDS = parseEnvVar('GATEWAY_MAX_SHARDS', config.maxShards ?? 1);
const SERVER_COUNT = parseEnvVar('GATEWAY_SERVER_COUNT', 1);
const SHARDS_PER_CLUSTER = parseEnvVar('GATEWAY_SHARDS_PER_CLUSTER', config.shardsPerCluster);
const CLUSTERS_PER_SERVER = parseEnvVar('GATEWAY_CLUSTERS_PER_SERVER', config.clustersPerServer ?? 1);
const SHARDS_PER_SERVER = Math.floor(MAX_SHARDS / SERVER_COUNT);

const firstShardId = (SERVER_ID - 1) * SHARDS_PER_SERVER;
let lastShardId = ((SERVER_ID - 1) + 1) * SHARDS_PER_SERVER - 1;

if (SERVER_ID === SERVER_COUNT) {
    lastShardId = MAX_SHARDS - 1;
}

let currentShardStart = firstShardId + PROCESS_ID * SHARDS_PER_CLUSTER;
let currentShardEnd = firstShardId + PROCESS_ID * SHARDS_PER_CLUSTER + (SHARDS_PER_CLUSTER - 1);

if (currentShardEnd > lastShardId) {
    currentShardEnd = lastShardId;
}

if (global.botnumber === 1) {
    if (currentShardStart > lastShardId) {
        console.error(
            "Error shard number",
            currentShardStart,
            PROCESS_ID
        );
        process.exit(0);
    }
}

const bot = new Eris.Client("", {
	compress: true,
	restMode: true,
	getAllUsers: false,
	guildCreateTimeout: 5000,
	rest : {
		domain: config.restProxyHost ?? 'discord.com',
		port: config.restProxyPort ?? 443,
		ssl: config.restProxySSL ?? true,
	},
	firstShardID: global.botnumber === 1 ? currentShardStart : 0,
	lastShardID: global.botnumber === 1 ? currentShardEnd : global.botnumber === 2 ? 1 : 0,
	maxShards: global.botnumber === 1 ? MAX_SHARDS : global.botnumber === 2 ? 2 : 1,
	defaultImageFormat: "png",
	defaultImageSize: 1024,
	messageLimit: 5,
	allowedMentions: { everyone: false, roles: false, users: true },
	intents: [
		"guilds",
		"guildMembers",
		"guildBans",
		"guildEmojis",
		"guildIntegrations",
		"guildWebhooks",
		"guildInvites",
		"guildVoiceStates",
		"guildMessages",
		"guildMessageReactions",
		"guildMessageTyping",
		"directMessages",
		"directMessageReactions",
		"directMessageTyping",
		// MESSAGE_CONTENT (1 << 15). This Eris fork predates the intent and has no name for it in
		// Constants.Intents, but Client resolves raw numbers from the same array, so the bit is
		// requested directly. Without it Discord strips `content` from guild messages that neither
		// mention the bot nor come from it — which is what automod, the auto-responder and every
		// prefix command read.
		//
		// PRIVILEGED: every application must have Message Content enabled in the Developer Portal, or
		// Discord closes the gateway with 4014 DISALLOWED_INTENTS and the process cannot connect.
		// Verify with `node check-intents.js` before deploying this to any fleet.
		1 << 15,
	]
});

export default bot;
module.exports = bot;

import parseArabic from "../assets/parsearabic";
// message things
Object.defineProperty(Eris.Message.prototype, "args", {
	get: function () {
		let m = parseArabic(this.content.replace(/\s+/g, " ")).split(/\s+/);
		m[0] = parseArabic(this.cleanContent.toLowerCase()).split(/\s+/)[0].trim();
		return m;
	},
});

Object.defineProperty(Eris.Message.prototype, "all_args", {
	get: function () {
		return this.args.join(" ");
	},
});

Object.defineProperty(Eris.Member.prototype, "position", {
	get: function () {
		if (this.guild.ownerID === this.id) return 9999999;
		if (this.roles.length === 0) return 0;
		return Math.max.apply(
			Math,
			this.roles.map((r: Eris.Role) => (this.guild.roles.has(r) ? this.guild.roles.get(r).position : 0))
		);
	},
});

Object.defineProperty(Eris.Guild.prototype, "me", {
	get: function () {
		return this.members?.get(this.shard.client.user.id);
	},
});

// create message embed
Eris.Message.prototype.embedMessage = async function(message: string, type = "danger") {
	return this.reply?.({embeds:[{
		description: message
			.replace(/\[(.*?)\]\(.*?\)/gm, '$1')
			.replace(/(?:https?|ftp):\/\/[\n\S]+/g, ''),
		color: type === "danger" ? 14423100 : (type === "success" ? 3329330 : Number(type))
	}]}).catch((err: Error) => logger.warn(err));
};

// get member
Eris.Guild.prototype.getMember = async function(term: string) {
	if(!term) return undefined;
	term = term.replace(/\D/g, "");
	if (!term || ![17, 18, 19].includes(term.length)) return undefined;
	if(this.members.has(term)) return this.members.get(term);
	try {
		const member = await this.getRESTMember(term);
		if (member) return this.members.add(member);
	} catch (e: any) {
		logger.warn("[getMember]",e?.toString());
		return undefined;
	}
	return undefined;
};
// get role
Eris.Guild.prototype.getRole = function(term: string) {
	return this.roles.find((r: Eris.Role) => r.name.toLowerCase().includes(term.toLowerCase()) || r.id === term.replace(/\D/g, "")) || false;
};

Eris.Client.prototype.getUser = async function(term: string) {
	if(!term) return false;
	term = term.replace(/\D/g, "");
	if (!term || ![17, 18, 19].includes(term.length)) return false;
	if(this.users.has(term)) return this.users.get(term);
	try {
		const user = await this.getRESTUser(term);
		if (user) return this.users.add(user);
	} catch (e) {
		logger.error(`[GET_TARGET_USER] FAILED ${term}`);
	}
	return false;

};
Eris.Message.prototype.reply = async function(message: string, file: Eris.FileContent) {
	return this.channel.createMessage({...(typeof message !== "object" ? {content: message} : message), message_reference: {message_id: this.id, fail_if_not_exists: false}} ,file);
};

// Every bot, not only the sharded one: Eris answers Invalid Session by identifying again on the same socket
// with no delay and no bound, and every one of those is a counted Identify. See base/invalid_session.ts.
guardInvalidSession(Eris.Shard, (shard, resumable) => {
	logger.warn(`[SHARDER] Shard ${shard.id} received Invalid Session (resumable: ${resumable}), reconnecting instead of identifying in place.`);
});

const connectionTimeouts = new Map<number, ReturnType<typeof setTimeout>>();
const connectRechecks = new Map<number, number>();
const connectFailures = new Map<number, number>();
const terminalRetries = new Map<number, number>();
const reconnectTimers = new Map<number, ReturnType<typeof setTimeout>>();
// SHARDING
if(bot.options.maxShards && Number(bot.options.maxShards) > 100) {
	// This process derives its shard range from floor(MAX_SHARDS / SERVER_COUNT), while startShards.js
	// derives the clusterId it answers with from CLUSTERS_PER_SERVER * SHARDS_PER_CLUSTER. When those
	// disagree the reply names a cluster that does not own the shard and both sides drop it silently.
	const expectedMaxShards = SERVER_COUNT * CLUSTERS_PER_SERVER * SHARDS_PER_CLUSTER;
	if (MAX_SHARDS !== expectedMaxShards) {
		logger.error(`[SHARDER] Gateway topology mismatch: GATEWAY_MAX_SHARDS=${MAX_SHARDS}, but SERVER_COUNT(${SERVER_COUNT}) * CLUSTERS_PER_SERVER(${CLUSTERS_PER_SERVER}) * SHARDS_PER_CLUSTER(${SHARDS_PER_CLUSTER}) = ${expectedMaxShards}. Shard start requests from this process may never be answered.`);
	}

	// READY is the only settled state; _readyPacketCB clears the watchdog when it arrives. Every other
	// status is in flight, so the watchdog must always re-arm — returning without re-arming is what
	// stranded 37 shards on one host, permanently and silently. The re-check also keeps a shard that is
	// legitimately mid-handshake from being killed: the coordinator's drain takes about as long as
	// CONNECT_TIMEOUT, so a `sharder` reply can land moments before the first check fires, and a forced
	// reconnect there would waste a rate-limited identify.
	const CONNECT_TIMEOUT = 10 * 60 * 1000;
	const CONNECT_RECHECK = 2 * 60 * 1000;
	const MAX_RECHECKS = 3;

	const clearConnectWatchdog = (shardId: number) => {
		const timer = connectionTimeouts.get(shardId);
		if (timer) clearTimeout(timer);
		connectionTimeouts.delete(shardId);
		connectRechecks.delete(shardId);
		connectFailures.delete(shardId);
		terminalRetries.delete(shardId);
		const pending = reconnectTimers.get(shardId);
		if (pending) clearTimeout(pending);
		reconnectTimers.delete(shardId);
	};

	const armConnectWatchdog = (shard: Eris.Shard, delay: number) => {
		const timer = connectionTimeouts.get(shard.id);
		if (timer) clearTimeout(timer);
		connectionTimeouts.set(shard.id, setTimeout(() => runConnectWatchdog(shard), delay));
	};

	// Covers the shard through the wait and the connect that follows it, so there is no moment with nothing
	// armed, and is cancelled with the watchdog so a shard that has since settled, or been given up on, is not
	// asked for again.
	const scheduleReconnect = (shard: Eris.Shard, delay: number) => {
		const pending = reconnectTimers.get(shard.id);
		if (pending) clearTimeout(pending);

		armConnectWatchdog(shard, delay + CONNECT_TIMEOUT);
		reconnectTimers.set(shard.id, setTimeout(() => {
			reconnectTimers.delete(shard.id);
			if (shard.status !== "disconnected") return;

			logger.info(`[SHARDER] Reconnecting shard ${shard.id}...`);
			bot.shards.connect(shard);
		}, delay));
	};

	const runConnectWatchdog = (shard: Eris.Shard) => {
		const rechecks = connectRechecks.get(shard.id) ?? 0;
		const action = watchdogAction(shard.status, rechecks, MAX_RECHECKS);

		if (action === "settled") {
			clearConnectWatchdog(shard.id);
			return;
		}

		if (action === "recheck") {
			connectRechecks.set(shard.id, rechecks + 1);
			logger.warn(`[SHARDER] Shard ${shard.id} still '${shard.status}', re-checking in ${CONNECT_RECHECK / 1000}s (${rechecks + 1}/${MAX_RECHECKS}).`);
			armConnectWatchdog(shard, CONNECT_RECHECK);
			return;
		}

		if (action === "rerequest") {
			// Not started: the sharder's drain can outlast CONNECT_TIMEOUT, or its in-memory queue was lost
			// with a restart. It ignores a shard it already holds, so asking again is free.
			logger.debug(`[SHARDER] Shard ${shard.id} has not been started yet, asking the sharder again.`);
			bot.shards.connect(shard);
			return;
		}

		// Every restart is a counted Identify, so a shard that keeps failing backs off instead of coming
		// back at a fixed rate for as long as whatever is wrong lasts.
		const failures = connectFailures.get(shard.id) ?? 0;
		connectFailures.set(shard.id, failures + 1);
		const delay = reconnectDelay(failures);

		logger.warn(`[SHARDER] Shard ${shard.id} did not connect in time (status: ${shard.status}), disconnecting and reconnecting in ${Math.round(delay / 1000)}s (restart ${failures + 1}).`);
		connectRechecks.delete(shard.id);

		try {
			shard.disconnect({ reconnect: false });
		} catch (err) {
			logger.error(`[SHARDER] Failed to disconnect shard ${shard.id}:`, err instanceof Error ? err.message : String(err));
		}

		scheduleReconnect(shard, delay);
	};

	bot.shards.connect = (shard: Eris.Shard) => {
		logger.info('[SHARDER] Sending connect request', `${global.clusterID}/${shard.id}`);
		connectRechecks.delete(shard.id);

		// to prevent "lost" shards we have a timeout here to retry if _readyPacketCB is not called. A resume
		// needs it as much as a fresh connect: nothing else notices one that never completes. Armed first, so
		// a throw while connecting leaves the shard covered.
		armConnectWatchdog(shard, CONNECT_TIMEOUT);

		// if we have session id, attempt to connect
		if (shard.sessionID) {
			if (!bot.shards.connectQueue.includes(shard)) bot.shards.connectQueue.push(shard);
			bot.shards.tryConnect();
		} else {
			redis.publish("start_shards", `${shard.id}:${SERVER_ID}:${PROCESS_ID}`);
			bot.lastConnect = Date.now() + 7500;
		}
	};

	bot.shards.tryConnect = () => {
			if(bot.shards.connectQueue.length > 0) {
				if(bot.lastConnect <= Date.now() - 5000) {
					const shard = bot.shards.connectQueue.shift();
					if(shard) {
						shard.connect();
						bot.lastConnect = Date.now() + 7500;
					}
				} else if(!bot.shards.connectTimeout) {
					bot.shards.connectTimeout = setTimeout(() => {
						bot.shards.connectTimeout = null;
						bot.shards.tryConnect();
					}, 1000);
				}
			}
	}

	bot.shards._readyPacketCB = (shardId?: number) => {
		if (typeof shardId === "number") clearConnectWatchdog(shardId);

		bot.lastConnect = Date.now();
        bot.shards.tryConnect();
	}

	// Recovery is Eris' own reconnect plus the connect watchdog that every bot.shards.connect arms, so this
	// only records why the shard dropped, and decides what a close that no retry can fix is worth. Eris does
	// not reconnect after one, so the watchdog would otherwise ask the sharder for the shard every 10 minutes,
	// each ask a counted Identify made with the same rejected credentials. An invalid token is never retried;
	// anything else gets one try long after, in case it was Discord's side or a setting since corrected.
	bot.on("shardDisconnect", (err, id) => {
		const code = (err as any)?.code;
		logger.warn(`[WATCHDOG] ⚠️ Shard ${id} disconnected with code ${code}, reason: ${err?.message ?? "none"}`);

		if (!isTerminalClose(code)) return;

		const shard = bot.shards.get(id);
		const retries = terminalRetries.get(id) ?? 0;
		if (shard && terminalAction(code, retries) === "retry") {
			const delay = terminalRetryDelay();
			terminalRetries.set(id, retries + 1);
			scheduleReconnect(shard, delay);
			logger.error(`[SHARDER] Shard ${id} was closed with ${code}; one more try in ${Math.round(delay / 60000)} minutes, then it stays down until this process is restarted.`);
			return;
		}

		clearConnectWatchdog(id);
		logger.error(`[SHARDER] Shard ${id} was closed with ${code}, which no retry can fix: it stays down until this process is restarted.`);
	});

	// The sharder holds a start slot from a shard's grant until it is READY (base/start_window.ts), which is what paces
	// a cold start to what this server can bring up. A resume reports too; the sharder ignores what it holds no slot for.
	bot.on("shardReady", (id) => {
		redis.publish("shard_ready", `${id}:${SERVER_ID}:${PROCESS_ID}`).catch((err) => {
			logger.error(`[SHARDER] Could not report shard ${id} READY to the sharder: ${err}`);
		});
	});

	// The sharder grants nothing without a fresh report of Discord's own Identify count (base/session_start_limit.ts),
	// and only a process holding the token can read it, so one process a minute does. A token Discord refuses reports
	// nothing, which holds every start instead of spending them on a dead token.
	const reportSessionStartLimit = async () => {
		if (!bot._token) return;

		try {
			if (!(await acquireCronLock("gateway_session_start_limit", SESSION_START_INTERVAL_MS / 1000 - 5))) return;

			const report = readSessionStartLimit(await bot.getBotGateway(), Date.now());
			if (!report) {
				logger.error("[SHARDER] GET /gateway/bot answered without a usable session_start_limit; nothing was reported to the sharder.");
				return;
			}
			await redis.set(SESSION_START_KEY, JSON.stringify(report), "EX", SESSION_START_MAX_AGE_MS / 1000);
		} catch (err) {
			logger.error(`[SHARDER] Could not read Discord's session start limit; nothing was reported to the sharder: ${redactSecrets(err, bot._token)}`);
		}
	};
	setInterval(reportSessionStartLimit, SESSION_START_INTERVAL_MS).unref();

}





/* INTERACTIONS */
// new
Eris.Interaction.prototype.delete = () => {
	return (this as any).deleteMessage((this as any).id || "@original");
}

Eris.Interaction.prototype.edit = async function(content: any, file: any) {
	return this.acknowledged ? this.editMessage?.(this.id, content, file) : this.editOriginalMessage?.(content, file);
}
Eris.Interaction.prototype.reply =  async function(content: any, file: any) {
	return this.acknowledged ? this.createFollowup?.(content, file) : this.createMessage?.(content, file).then((_res:any) => ({
		edit: (content: any, file: any) => this.editOriginalMessage?.(content, file),
		delete: () => this.deleteOriginalMessage?.()
	}));
};

//old
class WebhookMessage {
	client : any;
	token : string
	id: string;
	content: string;
	channel_id : string;
	flags : number;
	constructor(client: any, token: string, message: any) {
		this.client = client;
		this.token = token;
		this.id = message.id;
		this.content = message.content;
		this.channel_id = message.channel_id;
		this.flags = message.flags;
	}
	get channel(){
		return this.client.getChannel(this.channel_id);
	}
	edit(content: any, file: any){

		return bot.requestHandler.request("PATCH", `/webhooks/${this.client.user.id}/${this.token}/messages/${this.id}`, true, {
			...(typeof content === "object" ? content : {}),
			content: typeof content !== "object" ? content || undefined : content.content,
			embeds: content.embed ? [content.embed] : content.embeds
		}, file).then((msg: any) => new WebhookMessage(this.client,this.token, msg));
	}
	delete(){
		if(this.flags === 64) return;
		return bot.requestHandler.request("DELETE", `/webhooks/${this.client.user.id}/${this.token}/messages/${this.id}`, true);
	}
	reply(content: any, file: any){
		return bot.requestHandler.request("POST", `/webhooks/${this.client.user.id}/${this.token}`, true, {
			...(typeof content === "object" ? content : {}),
			content: typeof content !== "object" ? content || undefined : content.content,
			embeds: content.embed ? [content.embed] : content.embeds
		}, file)
			.then((msg: any) => new WebhookMessage(this.client, this.token, msg));
	}
}
export class BadbotInteractionCommand {
	client : any;
	id : any;
	guild_id : string;
	member: any;
	channel_id: string;
	content: string;
	data: any;
	timestamp: string;
	mentions: any[];
	memberMention: any[];
	channelMentions: any[];
	roleMentions: any[];
	attachments: any[];
	embeds: any[];
	type: number;
	prefix: string;
	token: string;
	interactionCommand: boolean;
	deleted: boolean;
	respond: any;

	constructor(data: any, prefix: string, client: any) {
		const resolved = data.data?.resolved;
		const guild = bot.guilds.get(data.guild_id);

		this.client = client;
		this.id = data.id;
		this.guild_id =  data.guild_id;
		this.member = guild?.members?.add(new Eris.Member(data.member, guild, this.client));
		this.channel_id = data.channel_id;
		this.data = data.data;
		this.content = data.content || `${prefix || "#"}${data.data?.name} ${data.data?.options?.filter((o: any) => o.options || (typeof o.value !== "undefined" ? String(o.value) : o.value) || o.name).map((o: any) => o.options ? ( (typeof o.value !== "undefined" ? String(o.value) : o.value) || o.name || '') +" "+ o.options.map((o: any) =>  (typeof o.value !== "undefined" ? String(o.value) : o.value) || o.name).join(" ") : (typeof o.value !== "undefined" ? String(o.value) : o.value) || o.name)?.join(" ")
			.replace(" user ", "") || ''}`;
		this.timestamp =  new Date().toISOString();

		this.mentions = resolved && resolved.users  ? Object.keys(resolved.users).map((u_id) => this.client.users.add(new Eris.User(resolved.users[u_id], client))) : [];
		this.memberMention = resolved && resolved.members? Object.keys(resolved.members).map((member_id) =>
			this.channel.guild.members.add(new Eris.Member({...resolved.members[member_id],user: resolved.users[member_id]}, guild, this.client))
		) : [];

		this.channelMentions =  resolved && resolved.channels ? Object.values(resolved.channels).map((ch: any) => ch.id) : [];
		this.roleMentions =  resolved && resolved.roles ? Object.values(resolved.roles).map((r: any) => r.id) : [];

		this.attachments = [];
		this.embeds =  [];
		this.type = 0;
		this.prefix = prefix || "#";
		this.token = data.token;
		this.id = data.id;
		this.guild_id = data.guild_id;

		this.interactionCommand = true;
		this.deleted = true; // since it's not message we will say it's deleted!

		this.respond = false; // this interaction command respond
	}

	get author() {
		return this.member.user;
	}
	get args() {
		let m = parseArabic(this.content.replace(/\s+/g, " ")).split(/\s+/);
		m[0] = parseArabic(this.content.toLowerCase()).split(/\s+/)[0].trim();
		return m;
	}

	/**
	 * A slash option by name, with its original type intact.
	 *
	 * `content` above flattens the options into positional text and omits every field the user left
	 * blank, so nothing past the first option sits at a fixed index. Anything optional — and any value
	 * that could be mistaken for another field's, a boolean above all — has to be read from here.
	 * Returns undefined when the option was not supplied, which is distinct from a supplied `false`.
	 */
	getOption(name: string): any {
		const find = (options: any): any => {
			if (!Array.isArray(options)) return undefined;
			for (const option of options) {
				if (option?.name === name && typeof option.value !== "undefined") return option.value;
				// Subcommands and subcommand groups carry the real options one level down.
				const nested = find(option?.options);
				if (typeof nested !== "undefined") return nested;
			}
			return undefined;
		};
		return find(this.data?.options);
	}

	get channel() {
		return this.client.getChannel(this.channel_id) || {id: this.channel_id, guild: this.client.guilds.get(this.guild_id)};
	}

	/**
	 * Deferred ACK (type 5). Discord drops the interaction if this does not land within 3s, so a
	 * failure here is the difference between a working command and "The application did not respond"
	 * — it must never be swallowed silently. Resolves to false when the interaction is already lost.
	 */
	sendThinking() {
		const startedAt = Date.now();
		return bot.requestHandler.request("POST", `/interactions/${this.id}/${this.token}/callback`, true, {
			type: 5
		})
			.then(() => new WebhookMessage(this.client, this.token, {id: "@original", content: null, flags: null, channel_id: this.channel_id}))
			.then((message: any) => {
				this.respond = message;
				return message;
			}).catch((err: any) => {
				logger.warn(`[interaction] defer failed after ${Date.now() - startedAt}ms id=${this.id} guild=${this.guild_id}: ${err?.message || err}`);
				return false;
			});
	}

	reply(content: any, file?: any){

		if(this.respond) return this.respond.edit(content, file);
		return bot.requestHandler.request("POST", `/interactions/${this.id}/${this.token}/callback`, true, {
			type: 4,
			// SPREAD BELOW TYPE SO WE CAN OVERRIDE THE TYPE IF NEEDED IN COMMAND
			...{data: { ...(typeof content === "object" ? content : {}),
				content: typeof content !== "object" ? content || undefined : content.content,
				embeds: content.embed ? [content.embed] : content.embeds
			}},
		}, file)
			.then(() => new WebhookMessage(this.client, this.token, {id: "@original", content, flags: content.flags, channel_id: this.channel_id}))
			.then((message: WebhookMessage) => {
				//if(file) message.edit(content, file);
				this.respond = message;
				return message;
			}).catch((_err: Error) => {});
	}
	embedMessage(message: string, type: string = "danger") {
		return this.reply({embeds:[{
			description: message
				.replace(/\[(.*?)\]\(.*?\)/gm, '$1')
				.replace(/(?:https?|ftp):\/\/[\n\S]+/g, ''),
			color: type === "danger" ? 14423100 : (type === "success" ? 3329330 : type)
		}]
		});
	}
	addReaction(reaction: any) {
		return this.reply(reaction);
	}


}
module.exports.BadbotInteractionCommand = BadbotInteractionCommand;
