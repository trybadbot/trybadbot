// ============================================================================
// SECTION 1: Imports & Dependencies
// ============================================================================
const moment = require('moment');
moment.relativeTimeThreshold('ss', 's');
const { default: config } = require('../base/config');
const getTargetMember = require('../assets/get_target_member');
const functions = require('../assets/functions');
const { Logger } = require('@ayanaware/logger');
const logger = Logger.get();
const bot = require('../base/bot');
const { redis } = require('../base/redis');
const { signPublish } = require('../base/internalSign');
const { levels } = require('../shared_functions');
const protection = require('./modules/protection');
const { requireUncached } = require('./events/pubsub');
const { database } = require('../base/prisma');
const { decryptToken } = require('../base/token_crypto');
const { newPendingBotid, setTokenStatus, isPendingBotid } = require('../base/premium_state');
const { invalidateUser, invalidateGuild } = require('../base/cache_keys');
const { default: start } = require('../start');
const { default: databaseService } = require('../services/database');
const { default: axios } = require('axios');
import { setCredits } from '../handlers/setCredits';
import { moveUserBalances } from '../handlers/move_user';
import { analyzeTransfers } from '../handlers/scan_transfers';

// ============================================================================
// SECTION 2: Constants (Admins, Webhooks, Colors)
// ============================================================================
const waiting = {};

const admins = [
	'749895975694499930', // Dymi
	'338157353188982786', // Ryo
	'460361068196397057', // Naveed
	'648982930500091907', // Mr.Crazy
];

const superAdmins = [
	'749895975694499930', // Dymi
	'460361068196397057', // Naveed
	'338157353188982786', // Ryo,
];

// Developers
const developers = [
	'338157353188982786', // Ryo
	'460361068196397057', // Naveed
];

const WEBHOOKS = {
	// #credits-logs - Logs all credit modifications by staff
	CREDITS: { id: '1449476763963883570', token: '****' }, // Removed to protect BadBot's feelings. ❤️
	// #global-xp-logs - Logs global XP additions/deductions
	GLOBAL_XP: { id: '1449477378949644500', token: '****' }, // Removed to protect BadBot's feelings. ❤️
	// #subscriptions-logs - Logs subscription creates/renewals/deletes (Prime)
	SUBSCRIPTIONS: { id: '1461748352189337600', token: '****' }, // Removed to protect BadBot's feelings. ❤️
	// #premium-logs - Logs premium bot assignments, transfers, and new subscriptions (Premium tier 2)
	PREMIUM_LOGS: { id: '1407470319911829566', token: '****' }, // Removed to protect BadBot's feelings. ❤️
	// #membership-logs - Logs membership creates/transfers/deletes (Silver/Gold/Diamond)
	MEMBERSHIP: { id: '1449478647114240031', token: '****' }, // Removed to protect BadBot's feelings. ❤️
	// #blacklist-logs - Logs user/server blacklist and unblacklist actions
	BLACKLIST: { id: '1461748732738408570', token: '****' }, // Removed to protect BadBot's feelings. ❤️
};

// ============================================================================
// SECTION 3: Response Helpers
// ============================================================================
const respond = {
	success: (msg, text) => msg.channel.createMessage(`✅ ${text}`),
	error: (msg, text) => msg.channel.createMessage(`❌ ${text}`),
	warning: (msg, text) => msg.channel.createMessage(`⚠️ ${text}`),
	info: (msg, text) => msg.channel.createMessage(`ℹ️ ${text}`),
	loading: (msg, text) => msg.channel.createMessage(`⏳ ${text}`),
	usage: (msg, cmd, syntax, example) => msg.channel.createMessage(`❌ **Usage:** \`${cmd} ${syntax}\`${example ? `\n**Example:** \`${example}\`` : ''}`),
};

// ============================================================================
// SECTION 4: Utility Functions
// ============================================================================
const clean = (text) => {
	if (typeof text === 'string')
		return text.replace(/`/g, '`' + String.fromCharCode(8203)).replace(/@/g, '@' + String.fromCharCode(8203));
	else return text;
};

const validate = {
	userId: (id) => id?.replace(/\D/g, '') || null,
	positiveInt: (val) => { const n = parseInt(val); return !isNaN(n) && n >= 0 ? n : null; },
	tier: (val) => ['1', '2'].includes(val) ? parseInt(val) : null,
	membershipTier: (val) => ({ s: 1001, g: 1002, d: 1003 }[val?.toLowerCase()] || null),
	// Parses duration strings like "10m", "2h", "7d", "3w", "1mo", "1y"
	// Returns { value: number, unit: string } for moment.js or null if invalid
	duration: (val) => {
		if (!val || typeof val !== 'string') return null;
		const match = val.match(/^(\d+)(m|h|d|w|mo|y)$/i);
		if (!match) return null;
		const value = parseInt(match[1]);
		if (value <= 0) return null;
		const unitMap = { 'm': 'minutes', 'h': 'hours', 'd': 'days', 'w': 'weeks', 'mo': 'months', 'y': 'years' };
		const unit = unitMap[match[2].toLowerCase()];
		return unit ? { value, unit } : null;
	},
};

// Permission system - arrays are explicitly managed
// If someone needs a permission level, add them to the appropriate array
const permissions = {
	// Direct array membership checks
	isDeveloper: (userId) => developers.includes(userId),
	isSuperAdmin: (userId) => superAdmins.includes(userId) || developers.includes(userId),
	isAdmin: (userId) => admins.includes(userId) || superAdmins.includes(userId) || developers.includes(userId),

	// Get the highest permission level for a user
	getLevel: (userId) => {
		if (developers.includes(userId)) return 'developer';
		if (superAdmins.includes(userId)) return 'super';
		if (admins.includes(userId)) return 'admin';
		return null; // Not a staff member
	},

	// Check if user has at least the required permission level (for ##help filtering)
	// Hierarchy: developer (3) > super (2) > admin (1)
	hasPermission: (userId, required) => {
		const userLevel = permissions.getLevel(userId);
		if (!userLevel) return false;
		const levels = { admin: 1, super: 2, developer: 3 };
		return levels[userLevel] >= levels[required];
	}
};

// Waiting list TTL system
const WAITING_TTL_MS = 5 * 60 * 1000; // 5 minutes

const createWaitingEntry = (userId, data) => {
	waiting[userId] = { ...data, _createdAt: Date.now(), _expiresAt: Date.now() + WAITING_TTL_MS };
	setTimeout(() => {
		if (waiting[userId]?._expiresAt <= Date.now()) delete waiting[userId];
	}, WAITING_TTL_MS + 1000);
};

const getWaitingEntry = (userId) => {
	const entry = waiting[userId];
	if (!entry) return null;
	if (entry._expiresAt && entry._expiresAt < Date.now()) {
		delete waiting[userId];
		return null;
	}
	return entry;
};

const getAllWaitingEntries = () => {
	const now = Date.now();
	Object.keys(waiting).forEach(k => {
		if (waiting[k]._expiresAt && waiting[k]._expiresAt < now) delete waiting[k];
	});
	return { ...waiting };
};

const logToWebhook = async (channel, content) => {
	const wh = WEBHOOKS[channel];
	if (!wh) {
		logger.error(`Unknown webhook channel: ${channel}`);
		return null;
	}
	try {
		return await bot.executeWebhook(wh.id, wh.token, { content });
	} catch (err) {
		logger.error(`Failed to deliver ${channel} log: ${err?.message || err}`);
		return null;
	}
};

const displayBotid = (botid) => (isPendingBotid(botid) ? 'not linked' : botid);

const premiumRefFilter = (ref) => ({
	OR: /^\d+$/.test(String(ref)) ? [{ n: Number(ref) }, { botid: String(ref) }] : [{ botid: String(ref) }],
});

// Command matching helper for subcommand-style commands
const matchCmd = (msg, domain, action) => {
	return msg.args[0] === `##${domain}` && msg.args[1] === action;
};

// ============================================================================
// SECTION 5: Structured Logging
// ============================================================================
const LOG_ACTIONS = {
	CREATE: { emoji: '✅', verb: 'created' },
	RENEW: { emoji: '⬆️', verb: 'renewed' },
	EXTEND: { emoji: '⏫', verb: 'extended' },
	DELETE: { emoji: '❌', verb: 'deleted' },
	TRANSFER: { emoji: '➡️', verb: 'transferred' },
	MODIFY: { emoji: '📝', verb: 'modified' },
	BLACKLIST: { emoji: '🚫', verb: 'blacklisted' },
	UNBLACKLIST: { emoji: '✅', verb: 'unblacklisted' },
	SET: { emoji: '⚙️', verb: 'set' },
	ADD: { emoji: '➕', verb: 'added' },
	DEDUCT: { emoji: '➖', verb: 'deducted' },
};

const buildStructuredLog = ({ action, category, executor, target, details = {}, beforeAfter, reason }) => {
	const info = LOG_ACTIONS[action] || { emoji: '📋', verb: action.toLowerCase() };
	const timestamp = new Date().toISOString();

	let lines = [
		`${info.emoji} \`[${category}]\` ${category} ${info.verb}`,
		``,
		`**Executor:** ${executor.username} (<@${executor.id}>)`,
	];

	// Target formatting based on type
	if (target.type === 'user') lines.push(`**Target:** <@${target.id}> (${target.id})`);
	else if (target.type === 'server') lines.push(`**Target:** Server \`${target.id}\``);
	else if (target.type === 'bot') lines.push(`**Target:** Bot #${target.id}`);

	// Add details
	Object.entries(details).forEach(([key, value]) => {
		if (value !== undefined && value !== null && value !== 'Undefined') {
			lines.push(`**${key}:** ${value}`);
		}
	});

	// Before/after state
	if (beforeAfter) {
		lines.push(`**Before:** ${beforeAfter.before}`);
		lines.push(`**After:** ${beforeAfter.after}`);
	}

	if (reason) lines.push(`**Reason:** ${reason}`);
	lines.push(`**Timestamp:** ${timestamp}`);

	return lines.join('\n');
};

const logStructured = async (channel, options) => {
	const content = buildStructuredLog(options);
	return logToWebhook(channel, content);
};

const getPermissionBadge = (level) => {
	switch (level) {
		case 'developer': return '🛠️ Developer';
		case 'super': return '🔒 Super Admin';
		default: return '👤 Admin';
	}
};

// ============================================================================
// SECTION 6: Command Registry (for ##help)
// ============================================================================
const COMMANDS = {
	// Credits/XP Commands (Super Admin)
	'cr set': {
		permission: 'super',
		usage: '<user_id> <amount>',
		description: 'Set a user\'s credits to a specific amount',
		example: '##cr set 338157353188982786 1000'
	},
	'xp mod': {
		permission: 'super',
		usage: '<user_id> <+/-> <xp> [level]',
		description: 'Add or deduct global XP and/or levels from a user',
		example: '##xp mod 338157353188982786 + 1000 5'
	},

	// Bot/Shard Commands (Super Admin)
	'sh restart': {
		permission: 'super',
		usage: '<server_id>',
		description: 'Restart the shard handling a specific server (reconnects after 5s)',
		example: '##sh restart 1449476131291140119'
	},
	'bot rs': {
		permission: 'super',
		usage: '',
		description: 'Restart the main bot process via pm2 (affects all shards)'
	},
	'bot rs2': {
		permission: 'developer',
		usage: '<bot_number/bot_id>',
		description: 'Restart a premium Tier 2 bot instance via systemctl',
		example: '##bot rs2 15'
	},
	'mod rl': {
		permission: 'admin',
		usage: '<bot_number> <file>',
		description: 'Hot-reload a module on a specific bot instance (0 = current bot)',
		example: '##mod rl 3 ./handlers/events/messageCreate'
	},

	// Refund Commands (Super Admin)
	'refund': {
		permission: 'super',
		usage: '<user_id> <invoice_id>',
		description: 'Validate and process a Stripe refund with confirmation buttons',
		example: '##refund 338157353188982786 in_1ABC123'
	},
	'refund stat': {
		permission: 'super',
		usage: '<invoice_number>',
		description: 'Check refund status and diagnose issues (Stripe/PayPal)',
		example: '##refund stat BADBOT-1234'
	},

	// Subscription Commands (Admin)
	'sub new': {
		permission: 'admin',
		usage: '<tier> <user_id> <duration> <reason>',
		description: 'Create a new premium subscription (tier 1=Prime, 2=Premium). Duration: 10m, 2h, 7d, 3w, 1mo, 1y',
		example: '##sub new 2 338157353188982786 30d New customer'
	},
	'sub add': {
		permission: 'admin',
		usage: '<tier> <bot_id/number> <duration> <reason>',
		description: 'Extend an existing subscription. Duration: 10m, 2h, 7d, 3w, 1mo, 1y',
		example: '##sub add 2 15 1mo Monthly renewal'
	},
	'sub sub': {
		permission: 'admin',
		usage: '<tier> <bot_id/number> <duration> <reason>',
		description: 'Reduce subscription duration. Duration: 10m, 2h, 7d, 3w, 1mo, 1y. Cannot reduce below current date.',
		example: '##sub sub 2 15 7d Overcharged by 1 week'
	},
	'sub del': {
		permission: 'admin',
		usage: '<tier> <bot_id/number> <reason>',
		description: 'Permanently delete a subscription. Prefer ##sub add with negative days instead.',
		example: '##sub del 2 15 Chargeback'
	},
	'sub mv': {
		permission: 'admin',
		usage: '<tier> <bot_id/number> <new_user> <reason>',
		description: 'Transfer subscription ownership to another user. Requires confirmation.',
		example: '##sub mv 2 15 987654321 Account change'
	},
	'sub list': {
		permission: 'admin',
		usage: '<user_id>',
		description: 'Show all subscriptions (Prime, Premium, Membership) and unused balance for a user',
		example: '##sub list 338157353188982786'
	},

	// Membership Commands (Admin)
	'mem new': {
		permission: 'admin',
		usage: '<user_id> <tier: s/g/d> <duration> <reason>',
		description: 'Create new membership (s=Silver, g=Gold, d=Diamond). Fails if user already has one.',
		example: '##mem new 338157353188982786 g 1y Gifted membership'
	},
	'mem add': {
		permission: 'admin',
		usage: '<user_id> <duration> <reason>',
		description: 'Extend existing membership. Duration: 10m, 2h, 7d, 3w, 1mo, 1y',
		example: '##mem add 338157353188982786 1mo Monthly extension'
	},
	'mem mv': {
		permission: 'admin',
		usage: '<from_user> <to_user>',
		description: 'Transfer membership from one user to another. Requires confirmation.',
		example: '##mem mv 338157353188982786 987654321'
	},
	'mem del': {
		permission: 'admin',
		usage: '<user_id>',
		description: 'Remove a user\'s membership completely. Requires confirmation.',
		example: '##mem del 338157353188982786'
	},

	// User Management Commands (Admin)
	'user scan': {
		permission: 'admin',
		usage: '<user_id>',
		description: 'Analyze user blacklist status, history, and credit transfer suspicion patterns',
		example: '##user scan 338157353188982786'
	},
	'user info': {
		permission: 'admin',
		usage: '<user_id> [transfers|delete]',
		description: 'View user data as JSON, export all credit transfers, or permanently delete user data',
		example: '##user info 338157353188982786 transfers'
	},
	'user mv': {
		permission: 'super',
		usage: '<old_user_id> <new_user_id> [skip_date] [force]',
		description: 'Migrate XP, credits, rep, and subscriptions to another account (old account locked)',
		example: '##user mv 338157353188982786 987654321'
	},

	// Blacklist Commands (Admin)
	'bl add': {
		permission: 'admin',
		usage: '<user_id/guild_id> <reason>',
		description: 'Add a user or guild to the blacklist. Users lose XP (saved for restore).',
		example: '##bl add 338157353188982786 Credit farming'
	},
	'bl rm': {
		permission: 'admin',
		usage: '<user_id/guild_id> <reason>',
		description: 'Remove a user or guild from the blacklist. User XP is restored.',
		example: '##bl rm 338157353188982786 Appeal approved'
	},

	// Server Commands (Admin)
	'srv set': {
		permission: 'admin',
		usage: '<guild_id> <bot_number>',
		description: 'Change which premium bot instance handles a guild (clears cache)',
		example: '##srv set 1449476131291140119 5'
	},
	'srv unprot': {
		permission: 'admin',
		usage: '<guild_id>',
		description: 'Remove anti-nuke protection settings from a guild',
		example: '##srv unprot 1449476131291140119'
	},
	'srv stat': {
		permission: 'admin',
		usage: '<server_id>',
		description: 'Check bot connection, shard health, and database info for a server',
		example: '##srv stat 1449476131291140119'
	},
	'srv prem': {
		permission: 'admin',
		usage: '<server_id>',
		description: 'Check premium status, tier, duration, and billing info for a server',
		example: '##srv prem 1449476131291140119'
	},

	// Infrastructure Commands (Admin)
	'clust info': {
		permission: 'admin',
		usage: '[server_id]',
		description: 'Show which cluster/shard/server handles a guild (uses current guild if omitted)',
		example: '##clust info 1449476131291140119'
	},
	'clust calc': {
		permission: 'admin',
		usage: '[server_id]',
		description: 'Calculate shard ID, cluster ID, and server assignment for a guild',
		example: '##clust calc 1449476131291140119'
	},
	'sh list': {
		permission: 'admin',
		usage: '',
		description: 'Show total server count across all shards'
	},

	// Help
	'help': {
		permission: 'admin',
		usage: '[command]',
		description: 'Display available commands or help for a specific command',
		example: '##help sub new'
	},

	// Developer Commands (Developer only)
	'dev wait': {
		permission: 'developer',
		usage: '',
		description: 'View all pending confirmation entries in the waiting queue',
		example: '##dev wait'
	},
	'dev clr': {
		permission: 'developer',
		usage: '<user_id>',
		description: 'Clear a stuck confirmation entry (emergency use)',
		example: '##dev clr 338157353188982786'
	},
	'dev audit': {
		permission: 'developer',
		usage: '',
		description: 'Scan customer bot tokens and flag the invalid ones',
		example: '##dev audit'
	},
};

// Help categories for organized display (order determines display order)
const HELP_CATEGORIES = {
	'Subscriptions': ['sub new', 'sub add', 'sub sub', 'sub del', 'sub mv', 'sub list'],
	// `mem add` was registered in COMMANDS but listed in no category, so it never appeared in the
	// ##help overview — only `##help mem add` found it. An implemented command staff could not discover.
	'Membership': ['mem new', 'mem add', 'mem mv', 'mem del'],
	'User Management': ['user scan', 'user info', 'user mv'],
	'Blacklist': ['bl add', 'bl rm'],
	'Server': ['srv set', 'srv unprot', 'srv stat', 'srv prem'],
	'Infrastructure': ['clust info', 'clust calc', 'sh list', 'mod rl'],
	'Bot Operations': ['sh restart', 'bot rs', 'bot rs2'],
	'Super Admin': ['cr set', 'xp mod', 'refund', 'refund stat'],
	'Developer Tools': ['dev wait', 'dev clr', 'dev audit'],
	'General': ['help'],
};

// ============================================================================
// SECTION 6: Confirmation Handler
// ============================================================================
const handleConfirmation = async (msg, myWaiting) => {
	let rrss = null;
	let data = null;

	// Tier 1 (Prime) handling
	if (myWaiting.tier === 1) {
		if (myWaiting.type === 'new') {
			const durationStr = myWaiting.duration ? `${myWaiting.duration.value} ${myWaiting.duration.unit}` : (myWaiting.days || 'Undefined');
			const sendstring = '✅ `[Prime]` New subscription created:\n' +
				`**User:** ${myWaiting.user || 'Undefined'}\n` +
				`**Duration:** ${durationStr}\n` +
				`**End:** ${myWaiting.endDate ? moment(myWaiting.endDate).format('YYYY-MM-DD HH:mm') : 'Undefined'}\n` +
				`**Type:** ${myWaiting.type || 'Undefined'}\n` +
				`**Tier:** ${myWaiting.tier || 'Undefined'}\n` +
				`**Reason:** ${myWaiting.reason || 'Undefined'}\n` +
				`**Admin:** ${msg.author.username}`;
			await logToWebhook('SUBSCRIPTIONS', sendstring);
			await database.prime.create({
				data: {
					user: myWaiting.user,
					end: myWaiting.endDate || moment().add(myWaiting.days || 30, 'days').toDate(),
				}
			});
			return respond.success(msg, 'Done');
		}

		if (myWaiting.type === 'renew') {
			let sub = await database.prime.findUnique({ where: { id: myWaiting.bot } });
			if (!sub) {
				return respond.error(msg, 'Subscription not found.');
			}
			const durationStr = myWaiting.duration ? `${myWaiting.duration.value} ${myWaiting.duration.unit}` : (myWaiting.days || 'Undefined');
			const newEnd = myWaiting.newEnd || (new Date(sub.end).getTime() < Date.now()
				? moment().add(myWaiting.days, 'days').toDate()
				: moment(sub.end).add(myWaiting.days, 'days').toDate());
			const isExpired = new Date(sub.end).getTime() < Date.now();

			const sendstring = `${isExpired ? '⬇️' : '⬆️'} \`[Prime]\` subscription ${isExpired ? 'renewed' : 'extended'}:\n` +
				`**User:** ${myWaiting.user || 'Undefined'}\n` +
				`**Subscription ID:** ${myWaiting.bot || 'Undefined'}\n` +
				`**Duration:** ${durationStr}\n` +
				`**New End:** ${moment(newEnd).format('YYYY-MM-DD HH:mm')}\n` +
				`**Type:** ${myWaiting.type || 'Undefined'}\n` +
				`**Tier:** ${myWaiting.tier || 'Undefined'}\n` +
				`**Reason:** ${myWaiting.reason || 'Undefined'}\n` +
				`**Admin:** ${msg.author.username}`;
			await logToWebhook('SUBSCRIPTIONS', sendstring);
			await database.prime.update({
				where: { id: myWaiting.bot },
				data: { end: newEnd }
			});
			return respond.success(msg, 'Done');
		}

		if (myWaiting.type === 'delete') {
			const sendstring = '❌ `[Prime]` subscription deleted:\n' +
				`**User:** ${myWaiting.user || 'Undefined'}\n` +
				`**Subscription ID:** ${myWaiting.bot || 'Undefined'}\n` +
				`**Type:** ${myWaiting.type || 'Undefined'}\n` +
				`**Tier:** ${myWaiting.tier || 'Undefined'}\n` +
				`**Reason:** ${myWaiting.reason || 'Undefined'}\n` +
				`**Admin:** ${msg.author.username}`;
			await logToWebhook('SUBSCRIPTIONS', sendstring);
			await database.prime.delete({ where: { id: myWaiting.bot } });
			return respond.success(msg, 'Done');
		}

		if (myWaiting.type === 'transfer') {
			const sendstring = '➡️ `[Prime]` Subscription transferred:\n' +
				`**User:** <@!${myWaiting.user || 'Undefined'}>\n` +
				`**Subscription ID:** ${myWaiting.bot || 'Undefined'}\n` +
				`**New Owner:** <@!${myWaiting.owner.id || 'Undefined'}>\n` +
				`**Type:** ${myWaiting.type || 'Undefined'}\n` +
				`**Tier:** ${myWaiting.tier || 'Undefined'}\n` +
				`**Reason:** ${myWaiting.reason || 'Undefined'}\n` +
				`**Admin:** ${msg.author.username}`;
			const webhookResponse = await logToWebhook('PREMIUM_LOGS', sendstring);
			if (!webhookResponse) return respond.error(msg, 'Failed to send webhook message.');
			await database.prime.update({ where: { id: myWaiting.bot }, data: { user: myWaiting.owner } });
			return respond.success(msg, 'Done');
		}
		return;
	}

	// Tier 2 (Premium) handling
	if (myWaiting.type === 'delete') {
		const sub = await database.premium.findUnique({ where: { n: parseInt(myWaiting.bot) } });
		const sendstring = '❌ `[Premium]` subscription deleted:\n' +
			`**User:** ${sub.user || myWaiting.user || 'Undefined'}\n` +
			`**Bot:** ${sub.botid || myWaiting.bot || 'Undefined'}\n` +
			`**Type:** ${myWaiting.type || 'Undefined'}\n` +
			`**Tier:** ${myWaiting.tier || 'Undefined'}\n` +
			`**Reason:** ${myWaiting.reason || 'Undefined'}\n` +
			`**Admin:** ${msg.author.username}`;
		await logToWebhook('SUBSCRIPTIONS', sendstring);
		data = await database.premium.deleteMany({
			where: { OR: [{ n: parseInt(myWaiting.bot) }, { botid: myWaiting.bot }] },
		});
		return respond.success(msg, 'Done');
	}

	if (myWaiting.type === 'transfer') {
		const sub = await database.premium.findUnique({ where: { n: parseInt(myWaiting.bot) } });
		const sendstring = '➡️ `[Premium]` subscription transferred:\n' +
			`**User:** ${sub.user || myWaiting.user || 'Undefined'}\n` +
			`**Bot:** ${myWaiting.bot || 'Undefined'}\n` +
			`**Days:** ${myWaiting.days || 'Undefined'}\n` +
			`**Owner:** <@!${myWaiting.owner.id || 'Undefined'}>\n` +
			`**Type:** ${myWaiting.type || 'Undefined'}\n` +
			`**Tier:** ${myWaiting.tier || 'Undefined'}\n` +
			`**Reason:** ${myWaiting.reason || 'Undefined'}\n` +
			`**Admin:** ${msg.author.username}`;
		await logToWebhook('SUBSCRIPTIONS', sendstring);
		await database.premium.updateMany({
			where: {
				OR: [{ botid: myWaiting.bot }, { n: parseInt(myWaiting.bot) }],
			},
			data: { billing: myWaiting.owner },
		});
		return respond.success(msg, 'Done');
	}

	if (myWaiting.type === 'new') {
		// There is no pool to draw from: the subscription gets its own row and the customer links
		// their own bot token from the dashboard afterwards.
		data = await database.premium.create({
			data: {
				billing: myWaiting.user || null,
				botid: newPendingBotid(),
				enabled_intents: 0,
			},
		});
	}

	if (myWaiting.type === 'renew') {
		const sub = await database.premium.findUnique({ where: { n: parseInt(myWaiting.bot) } });
		if (!sub) {
			return respond.error(msg, 'Bot not found with that number.');
		}
		const durationStr = myWaiting.duration ? `${myWaiting.duration.value} ${myWaiting.duration.unit}` : (myWaiting.days || 'Undefined');
		const sendstring = '✅ `[Premium]` subscription renewed:\n' +
			`**Bot:** ${sub.botid || myWaiting.bot || 'Undefined'}\n` +
			`**User:** ${sub.user || myWaiting.user || 'Undefined'}\n` +
			`**Duration:** ${durationStr}\n` +
			`**New End:** ${myWaiting.newEnd ? moment(myWaiting.newEnd).format('YYYY-MM-DD HH:mm') : 'Undefined'}\n` +
			`**Type:** ${myWaiting.type || 'Undefined'}\n` +
			`**Tier:** ${myWaiting.tier || 'Undefined'}\n` +
			`**Reason:** ${myWaiting.reason || 'Undefined'}\n` +
			`**Admin:** ${msg.author.username}`;
		await logToWebhook('SUBSCRIPTIONS', sendstring);
		data = await database.premium.findFirst({
			where: {
				OR: [{ n: parseInt(myWaiting.bot) }, { botid: myWaiting.bot }],
			},
		});
	}

	if (myWaiting.type === "membership") {
		const sendstring = '➡️ `[Membership]` subscription transferred:\n' +
			`**User:** <@!${myWaiting.user || 'Undefined'}>\n` +
			`**MovedUser:** <@!${myWaiting.movedUser.id || 'Undefined'}>\n` +
			`**Days:** ${myWaiting.days || 'Undefined'}\n` +
			`**Type:** ${myWaiting.type || 'Undefined'}\n` +
			`**Tier:** ${myWaiting.tier || 'Undefined'}\n` +
			`**Reason:** ${myWaiting.reason || 'Undefined'}\n` +
			`**Admin:** ${msg.author.username}`;
		await logToWebhook('MEMBERSHIP', sendstring);
		await database.user.update({
			where: { id: myWaiting.user },
			data: {
				membership_tier: myWaiting.movedUser.membership_tier,
				membership_end: myWaiting.movedUser.membership_end
			}
		});
		data = await database.user.update({
			where: { id: myWaiting.movedUser.id },
			data: {
				membership_tier: 0,
				membership_end: null
			}
		});
		await invalidateUser(myWaiting.user);
		await invalidateUser(myWaiting.movedUser.id);
		return respond.success(msg, 'Done');
	}

	if (myWaiting.type === 'new_membership') {
		const tierNames = { 1001: 'Silver', 1002: 'Gold', 1003: 'Diamond' };
		const durationStr = myWaiting.duration ? `${myWaiting.duration.value} ${myWaiting.duration.unit}` : (myWaiting.days || 'Undefined');
		const sendstring = '✅ `[Membership]` New subscription created:\n' +
			`**User:** <@!${myWaiting.user?.id || myWaiting.user || 'Undefined'}>\n` +
			`**Tier:** ${tierNames[myWaiting.tier] || myWaiting.tier || 'Undefined'}\n` +
			`**Duration:** ${durationStr}\n` +
			`**End:** ${myWaiting.end ? moment(myWaiting.end).format('YYYY-MM-DD HH:mm') : 'Undefined'}\n` +
			`**Reason:** ${myWaiting.reason || 'Undefined'}\n` +
			`**Admin:** ${msg.author.username}`;
		await logToWebhook('MEMBERSHIP', sendstring);
		await database.user.update({
			where: { id: myWaiting.user.id },
			data: {
				membership_end: myWaiting.end,
				membership_tier: myWaiting.tier
			}
		});
		await invalidateUser(myWaiting.user.id);
		return respond.success(msg, 'Done');
	}

	if (myWaiting.type === 'mem_add') {
		const tierNames = { 1001: 'Silver', 1002: 'Gold', 1003: 'Diamond' };
		const durationStr = myWaiting.duration ? `${myWaiting.duration.value} ${myWaiting.duration.unit}` : 'Undefined';
		const sendstring = '⬆️ `[Membership]` Subscription extended:\n' +
			`**User:** <@!${myWaiting.userId || 'Undefined'}>\n` +
			`**Tier:** ${tierNames[myWaiting.currentTier] || myWaiting.currentTier || 'Undefined'}\n` +
			`**Duration:** +${durationStr}\n` +
			`**New End:** ${myWaiting.newEnd ? moment(myWaiting.newEnd).format('YYYY-MM-DD HH:mm') : 'Undefined'}\n` +
			`**Reason:** ${myWaiting.reason || 'Undefined'}\n` +
			`**Admin:** ${msg.author.username}`;
		await logToWebhook('MEMBERSHIP', sendstring);
		await database.user.update({
			where: { id: myWaiting.userId },
			data: { membership_end: myWaiting.newEnd }
		});
		await invalidateUser(myWaiting.userId);
		return respond.success(msg, `Membership extended until ${moment(myWaiting.newEnd).format('YYYY-MM-DD HH:mm')}`);
	}

	if (myWaiting.type === "delete_membership") {
		const sendstring = '❌ `[Membership]` subscription deleted:\n' +
			`**Type:** ${myWaiting.type || 'Undefined'}\n` +
			`**Tier:** ${myWaiting.tier || 'Undefined'}\n` +
			`**Reason:** ${myWaiting.reason || 'Undefined'}\n` +
			`**Admin:** ${msg.author.username}`;
		await logToWebhook('MEMBERSHIP', sendstring);
		await database.user.update({
			where: { id: myWaiting.user },
			data: {
				membership_tier: 0,
				membership_end: null
			}
		});
		await invalidateUser(myWaiting.user);
		return respond.success(msg, 'Done');
	}

	if (myWaiting.type === 'restart_bot') {
		try {
			const forced = await start(String(myWaiting.botNumber), { force: true });
			if (!forced) return respond.error(msg, `Could not restart bot #${myWaiting.botNumber} — its row could not be read.`);
			await logStructured('PREMIUM_LOGS', {
				action: 'MODIFY',
				category: 'Premium',
				executor: { id: msg.author.id, username: msg.author.username },
				target: { id: String(myWaiting.botNumber), type: 'bot' },
				details: { 'Action': 'Restart (expired)', 'Bot ID': myWaiting.botId },
				reason: 'Developer restart via ##bot rs2 (expired subscription)'
			});
			return respond.success(msg, `Restarting premium bot #${myWaiting.botNumber} (${myWaiting.botName || myWaiting.botId})...`);
		} catch (error) {
			return respond.error(msg, `Failed to restart bot #${myWaiting.botNumber}: ${error.message}`);
		}
	}

	if (myWaiting.type === 'sub_reduce') {
		data = await database.premium.findFirst({
			where: { OR: [{ n: parseInt(myWaiting.bot) || -1 }, { botid: myWaiting.bot }] },
		});
		if (!data) return respond.error(msg, 'Bot not found.');

		// Re-validate: ensure new end is still in the future
		if (moment(myWaiting.newEnd).isBefore()) {
			return respond.error(msg, 'New end date would be in the past. Aborting.');
		}

		await database.premium.update({
			where: { n: data.n },
			data: { end: myWaiting.newEnd }
		});

		await logStructured('PREMIUM_LOGS', {
			action: 'MODIFY',
			category: 'Premium',
			executor: { id: msg.author.id, username: msg.author.username },
			target: { id: String(data.n), type: 'bot' },
			details: {
				'Bot ID': data.botid,
				'Duration': `-${myWaiting.duration.value} ${myWaiting.duration.unit}`,
				'Previous End': moment(myWaiting.previousEnd).format('YYYY-MM-DD HH:mm'),
				'New End': moment(myWaiting.newEnd).format('YYYY-MM-DD HH:mm'),
			},
			reason: myWaiting.reason
		});

		return respond.success(msg, `Subscription reduced. New end: ${moment(myWaiting.newEnd).format('YYYY-MM-DD HH:mm')}`);
	}

	if (data) rrss = data;
	if (!rrss) {
		return respond.error(msg, 'Invalid bot number.');
	}

	// Use pre-calculated dates when available, otherwise fall back to days calculation
	let myDate;
	if (myWaiting.endDate) {
		myDate = moment(myWaiting.endDate);
	} else if (myWaiting.newEnd) {
		myDate = moment(myWaiting.newEnd);
	} else {
		// Fallback to legacy days calculation
		let nowDate = new Date();
		let endDate = new Date(rrss.end || rrss.membership_end);
		myDate = moment(Date.now()).add(Number(myWaiting.days), 'days');
		if (myWaiting.type === 'renew' && nowDate.getTime() < endDate.getTime())
			myDate = moment(rrss.end).add(Number(myWaiting.days), 'days');
	}

	if (rrss) {
		if (!myWaiting.user) myWaiting.user = rrss.billing;
		const durationStr = myWaiting.duration ? `${myWaiting.duration.value} ${myWaiting.duration.unit}` : (myWaiting.days || 'Undefined');
		const sendstring = '✅ `[Premium]` New subscription created:\n' +
			`**User:** ${myWaiting.user} <@!${myWaiting.user || 'Undefined'}>\n` +
			`**Bot:** ${rrss.n || rrss.botid || myWaiting.bot || 'Undefined'}\n` +
			`**Duration:** ${durationStr}\n` +
			`**End:** ${moment(myDate).format('YYYY-MM-DD HH:mm')}\n` +
			`**Type:** ${myWaiting.type || 'Undefined'}\n` +
			`**Tier:** ${myWaiting.tier || 'Undefined'}\n` +
			`**Reason:** ${myWaiting.reason || 'Undefined'}\n` +
			`**Admin:** ${msg.author.username}`;

		await logToWebhook('PREMIUM_LOGS', sendstring);

		let updateQuery = await database.premium.update({
			where: { n: rrss.n },
			data: { billing: myWaiting.user, end: myDate.toDate() },
		});

		if (updateQuery) {
			let username = '<@' + myWaiting.user + '>';
			let USER = await bot.getUser(myWaiting.user);
			if (USER) username = USER.username + ' (' + USER.mention + ')';
			let mssg =
				msg.author.mention +
				' (' +
				msg.author.username +
				') \n☀☀☀☀☀☀☀☀☀☀☀☀☀☀☀☀\n\n💉 TYPE: ' +
				myWaiting.type +
				' \n📝 BOTNUMBER: ' +
				rrss.n +
				'\n😇 USER: ' +
				username +
				' \n⏱ END: ' +
				moment(myDate).fromNow() +
				'\n\n☀☀☀☀☀☀☀☀☀☀☀☀☀☀☀☀';

			// Awaited rather than a bare .then(): a rejection here was an unhandled rejection, and the
			// reconcile below could fire before the operator saw any confirmation.
			try {
				await msg.reply(mssg);
				// A freshly granted subscription has a sentinel botid, not a Discord application id —
				// an invite built from it is a dead link. The customer links their own bot first.
				if (rrss.botid && !String(rrss.botid).startsWith('pending-')) {
					await msg.reply(
						'https://discordapp.com/oauth2/authorize?client_id=' +
						rrss.botid +
						'&scope=bot+applications.commands&permissions=2080374975',
					);
				} else {
					await msg.reply('Subscription created. The customer must link their own bot token from the dashboard before it can be invited.');
				}
			} catch (err) {
				logger.error(`[sub new] reply failed: ${err}`);
			}
			start(`${rrss.n}`);
			return;
		}
	}
	return msg.reply('**Hello**');
};

// ============================================================================
// SECTION 7: Developer Commands
// ============================================================================
const handleDeveloperCommands = async (__, msg, result) => {
	// ##dev wait - View all pending confirmations
	if (matchCmd(msg, 'dev', 'wait')) {
		const entries = getAllWaitingEntries();
		const count = Object.keys(entries).length;

		if (count === 0) return respond.info(msg, 'No pending confirmation entries.');

		const lines = Object.entries(entries).map(([userId, entry]) => {
			const remaining = Math.max(0, Math.ceil((entry._expiresAt - Date.now()) / 1000));
			return `**<@${userId}>** | Type: \`${entry.type}\` | Tier: \`${entry.tier || 'N/A'}\` | Expires: ${remaining}s`;
		});

		return msg.channel.createMessage({
			embeds: [{
				title: `🔧 Waiting Queue (${count} entries)`,
				description: lines.join('\n'),
				color: 0x5865F2,
				footer: { text: `TTL: ${WAITING_TTL_MS / 1000}s` },
				timestamp: new Date().toISOString(),
			}]
		});
	}

	// ##dev clr <user_id> - Clear stuck confirmation
	if (matchCmd(msg, 'dev', 'clr')) {
		const userId = validate.userId(msg.args[2]);
		if (!userId) return respond.usage(msg, '##dev clr', '<user_id>', '##dev clr 338157353188982786');

		const entry = waiting[userId];
		if (!entry) return respond.error(msg, `No waiting entry for user ${userId}.`);

		const entryType = entry.type;
		delete waiting[userId];

		await logStructured('PREMIUM_LOGS', {
			action: 'DELETE',
			category: 'Waiting Entry',
			executor: { id: msg.author.id, username: msg.author.username },
			target: { id: userId, type: 'user' },
			details: { 'Entry Type': entryType },
			reason: 'Developer emergency clear'
		});

		return respond.success(msg, `Cleared waiting entry for <@${userId}> (type: ${entryType}).`);
	}

	// ##dev audit - Audit all premium bot tokens for validity
	if (matchCmd(msg, 'dev', 'audit')) {
		const statusMsg = await respond.loading(msg, 'Scanning premium bot tokens...');

		try {
			// Only rows with a linked customer bot are auditable. A row without a token is simply
			// awaiting one — that is a normal state now, not a defect, so it is never collected here.
			// n <= 2 is the public bot and Prime. They live in this table too but are not customer
			// bots — auditing them risks unlinking or deleting the rows the whole fleet boots from.
			const [allSlots, nullTokenSlots] = await Promise.all([
				database.premium.findMany({
					where: { n: { gt: 2 }, token: { not: null } },
					select: { n: true, token: true, name: true, botid: true, end: true, billing: true, sub_id: true, paypal_sub_id: true }
				}),
				database.premium.findMany({
					where: { n: { gt: 2 }, token: null, botid: { not: null } },
					select: { n: true, botid: true, end: true, sub_id: true, paypal_sub_id: true }
				})
			]);

			// A stored token is an AES-GCM envelope; anything that will not decrypt is unusable and
			// is treated the same as an empty one.
			const slots = [];
			for (const s of allSlots) {
				let plain = null;
				try {
					plain = decryptToken(s.token);
				} catch (err) {
					plain = null;
				}
				if (plain && plain.trim().length > 0) {
					slots.push({ ...s, plainToken: plain });
				} else {
					nullTokenSlots.push({ n: s.n, botid: s.botid, end: s.end, sub_id: s.sub_id, paypal_sub_id: s.paypal_sub_id });
				}
			}

			if (slots.length === 0 && nullTokenSlots.length === 0) {
				return statusMsg.edit({ content: 'ℹ️ No linked customer bots found to audit.' });
			}

			const invalid = [];
			const valid = [];
			const skipped = [];
			const BATCH_SIZE = 25;
			const totalBatches = Math.ceil(slots.length / BATCH_SIZE);
			const scanStart = Date.now();

			// Helper: validate a single token with AbortController for hard timeout
			const validateToken = async (token) => {
				const controller = new AbortController();
				const hardTimeout = setTimeout(() => controller.abort(), 12000);
				try {
					const res = await axios.get('https://discord.com/api/v10/users/@me', {
						headers: { Authorization: `Bot ${token}` },
						timeout: 10000,
						signal: controller.signal
					});
					return { status: res.status };
				} catch (err) {
					const retryAfter = parseFloat(err.response?.headers?.['retry-after']) || null;
					return { status: err.response?.status || null, error: err.code || 'unknown', retryAfter };
				} finally {
					clearTimeout(hardTimeout);
				}
			};

			// Validate in batches to avoid rate limits
			for (let i = 0; i < slots.length; i += BATCH_SIZE) {
				const batchNum = Math.floor(i / BATCH_SIZE) + 1;

				// Progress update so the developer knows it's not stuck
				const elapsed = Math.ceil((Date.now() - scanStart) / 1000);
				await statusMsg.edit({ content: `⏳ Scanning... (batch ${batchNum}/${totalBatches} · ${elapsed}s elapsed · ${valid.length}✓ ${invalid.length}✗ ${skipped.length}?)` }).catch(() => { });

				const batch = slots.slice(i, i + BATCH_SIZE);
				const results = await Promise.allSettled(
					batch.map(async (slot) => {
						const res = await validateToken(slot.plainToken);

						// 200: definitively valid
						if (res.status === 200) {
							return { slot, outcome: 'valid' };
						}

						// 401/403: definitively invalid
						if (res.status === 401 || res.status === 403) {
							return { slot, outcome: 'invalid', error: res.status };
						}

						// 429 rate limit: wait and retry once
						if (res.status === 429) {
							const retryAfter = Math.min((res.retryAfter || 3) * 1000, 10000);
							await new Promise(resolve => setTimeout(resolve, retryAfter));
							const retry = await validateToken(slot.plainToken);
							if (retry.status === 200) return { slot, outcome: 'valid' };
							if (retry.status === 401 || retry.status === 403) return { slot, outcome: 'invalid', error: retry.status };
							return { slot, outcome: 'skipped', error: retry.status || 'timeout' };
						}

						// Other errors (5xx, timeout, network): inconclusive — never flag as invalid
						return { slot, outcome: 'skipped', error: res.status || res.error || 'timeout' };
					})
				);

				for (const r of results) {
					if (r.status === 'fulfilled') {
						const val = r.value;
						if (val.outcome === 'valid') valid.push(val.slot);
						else if (val.outcome === 'invalid') invalid.push(val);
						else skipped.push(val);
					}
					// Promise rejected (shouldn't happen) — never flag as invalid
				}

				// Respect Discord rate limits between batches
				if (i + BATCH_SIZE < slots.length) {
					await new Promise(resolve => setTimeout(resolve, 1000));
				}
			}

			// Build embed
			const hasIssues = invalid.length > 0 || nullTokenSlots.length > 0;
			const embed = {
				title: 'Premium Token Audit',
				color: hasIssues ? 0xED4245 : 0x57F287,
				fields: [
					{ name: 'Total Scanned', value: `${slots.length}`, inline: true },
					{ name: 'Valid', value: `${valid.length}`, inline: true },
					{ name: 'Invalid', value: `${invalid.length}`, inline: true },
				],
				timestamp: new Date().toISOString(),
			};

			if (nullTokenSlots.length > 0) {
				embed.fields.push({ name: 'Null Token', value: `${nullTokenSlots.length}`, inline: true });
			}

			if (skipped.length > 0) {
				embed.fields.push({ name: 'Skipped (inconclusive)', value: `${skipped.length}`, inline: true });
			}

			// Add invalid token details (up to 10, to avoid embed limits)
			if (invalid.length > 0) {
				const lines = invalid.slice(0, 10).map(r => {
					const s = r.slot;
					const status = s.end && new Date(s.end) > new Date() ? '(ACTIVE sub)' : '(no sub)';
					return `#${s.n} — \`${s.name || s.botid}\` ${status} — HTTP ${r.error}`;
				});
				if (invalid.length > 10) lines.push(`... and ${invalid.length - 10} more`);
				embed.fields.push({ name: 'Invalid Tokens (401/403 only)', value: lines.join('\n'), inline: false });
			}

			// Add null-token row details (up to 10)
			if (nullTokenSlots.length > 0) {
				const nullLines = nullTokenSlots.slice(0, 10).map(s => {
					return `#${s.n} — \`${s.botid || 'N/A'}\``;
				});
				if (nullTokenSlots.length > 10) nullLines.push(`... and ${nullTokenSlots.length - 10} more`);
				embed.fields.push({ name: 'Null Token Rows', value: nullLines.join('\n'), inline: false });
			}

			// Show skipped token details so the developer knows what couldn't be checked
			if (skipped.length > 0) {
				const skipLines = skipped.slice(0, 5).map(r => {
					const s = r.slot;
					return `#${s.n} — \`${s.name || s.botid}\` — ${r.error} (will NOT be deleted)`;
				});
				if (skipped.length > 5) skipLines.push(`... and ${skipped.length - 5} more`);
				embed.fields.push({ name: 'Skipped Tokens (not deletable)', value: skipLines.join('\n'), inline: false });
			}

			// Only show Delete button if there are actionable issues
			if (!hasIssues) {
				return statusMsg.edit({ content: '', embeds: [embed] });
			}

			// Store structured audit data in Redis with short TTL for button handler
			const auditKey = `token_audit:${msg.author.id}`;
			const scanDuration = Math.ceil((Date.now() - scanStart) / 1000);
			const ttl = Math.max(300, scanDuration * 2);
			const auditData = {
				invalidTokenSlots: invalid.map(r => r.slot.n),
				nullTokenSlots: nullTokenSlots.map(s => s.n)
			};
			await redis.set(auditKey, JSON.stringify(auditData), 'EX', ttl);

			const totalCount = invalid.length + nullTokenSlots.length;
			const components = [{
				type: 1,
				components: [
					{ type: 2, style: 4, label: `Delete (${totalCount})`, custom_id: `token_audit:delete:${msg.author.id}` },
					{ type: 2, style: 2, label: 'Cancel', custom_id: `token_audit:cancel:${msg.author.id}` }
				]
			}];

			return statusMsg.edit({ content: '', embeds: [embed], components });

		} catch (err) {
			logger.error(`[dev audit] Fatal error: ${err.stack || err}`);
			return statusMsg.edit({ content: `❌ Audit failed: ${err.message || 'Unknown error'}` }).catch(() => { });
		}
	}

	// ##bot rs2 <bot_number/bot_id> - Restart a premium Tier 2 bot instance
	if (matchCmd(msg, 'bot', 'rs2')) {
		const input = msg.args[2];
		if (!input) return respond.usage(msg, '##bot rs2', '<bot_number/bot_id>', '##bot rs2 15');

		const botData = await database.premium.findFirst({
			where: { OR: [{ n: parseInt(input) || -1 }, { botid: input }] },
		});

		if (!botData) return respond.error(msg, 'Bot not found with that number/ID.');
		if (botData.n <= 2) return respond.error(msg, 'Cannot restart main bots. Use `##bot rs`.');
		if (!botData.token) return respond.error(msg, 'Bot has no token — nothing to restart.');

		// Check if subscription is expired
		if (botData.end && new Date(botData.end) < new Date()) {
			createWaitingEntry(msg.author.id, {
				type: 'restart_bot',
				botNumber: botData.n,
				botId: botData.botid,
				botName: botData.name,
			});
			return msg.reply(
				`⚠️ Bot #${botData.n} (${botData.name || botData.botid}) subscription is **expired** (ended ${moment(botData.end).format('YYYY-MM-DD HH:mm')}).\n\n` +
				`Restart anyway?\n**Type (y) to confirm, anything else to cancel.**`
			);
		}

		// Not expired — restart directly
		try {
			const started = await start(String(botData.n));
			if (!started) return respond.error(msg, `Could not restart bot #${botData.n} — its row could not be read.`);
			await logStructured('PREMIUM_LOGS', {
				action: 'MODIFY',
				category: 'Premium',
				executor: { id: msg.author.id, username: msg.author.username },
				target: { id: String(botData.n), type: 'bot' },
				details: { 'Action': 'Restart', 'Bot ID': botData.botid },
				reason: 'Developer restart via ##bot rs2'
			});
			return respond.success(msg, `Restarting premium bot #${botData.n} (${botData.name || botData.botid})...`);
		} catch (error) {
			return respond.error(msg, `Failed to restart bot #${botData.n}: ${error.message}`);
		}
	}
	// WARNING: Security-sensitive command - eval can execute arbitrary code
	// Intentionally restricted to developers only for administrative debugging
	if (msg.content.startsWith('#eval')) {
		let args = msg.content.split(' ').slice(1);
		try {
			let code = args.join(' ');
			let evaled = eval(code); // eslint-disable-line no-eval

			if (typeof evaled !== 'string') evaled = require('util').inspect(evaled);

			msg.reply(clean(evaled));
		} catch (err) {
			msg.reply(`\`ERROR\` \`\`\`xl\n${clean(err)}\n\`\`\``);
		}
		return true;
	}

	return false;
};

// ============================================================================
// SECTION 8: Super Admin Commands
// ============================================================================
const handleSuperAdminCommands = async (__, msg, result) => {
	// ##cr set <user_id> <amount>
	if (matchCmd(msg, 'cr', 'set')) {
		if (!permissions.isSuperAdmin(msg.author.id)) {
			return respond.error(msg, 'This command is restricted to super admins and developers.');
		}

		const userId = validate.userId(msg.args[2]);
		// positiveInt, not parseInt: a negative amount here writes a negative balance straight past every
		// transfer-side guard. It returns 0 for a valid zero, so the check is against null.
		const amount = validate.positiveInt(msg.args[3]);
		if (!userId || amount === null) {
			return respond.usage(msg, '##cr set', '<user_id> <amount>', '##cr set 338157353188982786 1000');
		}
		try {
			const updatedUser = await setCredits(userId, amount);
			await respond.success(msg, `User <@${userId}> credits have been set to ${updatedUser.credits}.`);
			await logStructured('CREDITS', {
				action: 'SET',
				category: 'Credits',
				executor: { id: msg.author.id, username: msg.author.username },
				target: { id: userId, type: 'user' },
				details: { 'New Balance': `${amount.toLocaleString()} credits` },
				reason: 'Staff adjustment'
			});
		} catch (error) {
			return respond.error(msg, error.message);
		}
		return true;
	}

	// ##sh restart <server_id>
	if (matchCmd(msg, 'sh', 'restart')) {
		const serverId = validate.userId(msg.args[2]);
		if (!serverId) return respond.usage(msg, '##sh restart', '<server_id>');

		const maxShards = bot.options.maxShards || 1;
		const shardId = Number((BigInt(serverId) >> 22n) % BigInt(maxShards));
		const shard = bot.shards.get(shardId);

		if (!shard) {
			return respond.error(msg, `Shard #${shardId} is not on this cluster.`);
		}

		const guildsOnShard = bot.guilds.filter(g =>
			Number((BigInt(g.id) >> 22n) % BigInt(maxShards)) === shardId
		).length;

		await msg.reply(`🔄 Reconnecting shard #${shardId}...\nThis will affect ${guildsOnShard} servers on this shard.`);

		try {
			shard.disconnect({ reconnect: false });
			setTimeout(() => {
				bot.shards.connect(shard);
				respond.success(msg, `Shard #${shardId} reconnection initiated.`);
			}, 5000);
		} catch (error) {
			respond.error(msg, `Failed to restart shard: ${error.message}`);
		}
		return true;
	}

	// ##xp mod <user_id> <+/-> <xp> [level]
	if (matchCmd(msg, 'xp', 'mod')) {
		const userId = validate.userId(msg.args[2]);
		const operation = msg.args[3]; // + or -
		const xpAmount = parseInt(msg.args[4]) || 0;
		const levelAmount = parseInt(msg.args[5]) || 0;

		if (!userId || (operation !== '+' && operation !== '-')) {
			return respond.usage(msg, '##xp mod', '<user_id> <+/-> <xp> [level]', '##xp mod 338157353188982786 + 1000 5');
		}
		if (xpAmount === 0 && levelAmount === 0) {
			return respond.error(msg, 'Please provide XP or level amount.');
		}
		if (xpAmount < 0 || levelAmount < 0) {
			return respond.error(msg, 'Values must be positive (use +/- for direction).');
		}

		const isAdding = operation === '+';

		try {
			// Get current XP
			const currentXp = Number((await redis.zscore('users_text_xp', userId)) || 0);

			// Calculate current level
			let currentLevel = 0;
			for (let i = 0; i < levels.length; i++) {
				if (currentXp > Number(levels[i])) {
					currentLevel = i;
				}
			}

			let totalXpChange = xpAmount;

			if (isAdding) {
				// Adding: calculate XP needed to reach target level
				if (levelAmount > 0) {
					const targetLevel = currentLevel + levelAmount;
					if (targetLevel >= levels.length) {
						return respond.error(msg, `Target level ${targetLevel} exceeds max level ${levels.length - 1}.`);
					}
					const targetLevelXp = Number(levels[targetLevel]);
					const xpNeededForLevels = Math.max(0, targetLevelXp - currentXp + 1);
					totalXpChange += xpNeededForLevels;
				}
			} else {
				// Deducting: calculate XP to remove to drop N levels
				if (levelAmount > 0) {
					const targetLevel = Math.max(0, currentLevel - levelAmount);
					const targetLevelXp = Number(levels[targetLevel]);
					// Remove enough XP to drop to start of target level
					const xpToRemoveForLevels = Math.max(0, currentXp - targetLevelXp);
					totalXpChange += xpToRemoveForLevels;
				}
				// Ensure we don't remove more XP than the user has (floor at 0)
				totalXpChange = Math.min(totalXpChange, currentXp);
				totalXpChange = -totalXpChange; // Make negative for zincrby
			}

			// Apply XP change using zincrby (atomic increment/decrement)
			await redis.zincrby('users_text_xp', totalXpChange, userId);

			// Get new totals for confirmation message
			let newXp = Number((await redis.zscore('users_text_xp', userId)) || 0);
			// Ensure XP doesn't go below 0 (safety check)
			if (newXp < 0) {
				await redis.zadd('users_text_xp', 0, userId);
				newXp = 0;
			}

			let newLevel = 0;
			for (let i = 0; i < levels.length; i++) {
				if (newXp > Number(levels[i])) {
					newLevel = i;
				}
			}

			const actionWord = isAdding ? 'Added' : 'Deducted';
			const displayXpChange = Math.abs(totalXpChange);

			await respond.success(msg,
				`${actionWord} **${displayXpChange.toLocaleString()}** XP ${isAdding ? 'to' : 'from'} <@${userId}>.\n` +
				`Before: Level **${currentLevel}** (${currentXp.toLocaleString()} XP)\n` +
				`After: Level **${newLevel}** (${newXp.toLocaleString()} XP)`
			);

			// Log to webhook
			await logToWebhook('GLOBAL_XP',
				`${msg.author.username} ${actionWord.toLowerCase()} ${displayXpChange} global XP ${isAdding ? 'to' : 'from'} <@${userId}> (${xpAmount} XP ${operation} ${levelAmount} levels). New total: ${newXp} XP (Level ${newLevel})`
			);
		} catch (error) {
			respond.error(msg, `Error: ${error.message}`);
		}
		return true;
	}

	// Development/testing commands (internal, not in help)
	if (msg.content === `${msg.prefix}wlc`) {
		require('./modules/welcome')(__, bot, msg.channel.guild, msg.member, result, undefined);
		return true;
	}
	if (msg.content === '#checkbanlimit') {
		protection.limit(__, bot, result, 'ban', msg.channel.guild, msg.author.id);
		return true;
	}
	if (msg.content === '#removeall') {
		protection.removeAllAdministrative(__, 'by request', msg.channel.guild);
		return true;
	}
	if (msg.content === '#checkmemberroles') {
		protection.removeAdminRolesFromMember(__, msg.member);
		return true;
	}

	if (msg.content == '#pm2restoreall') {
		let premium = await database.premium.findMany({
			where: {
				n: { gt: 1 },
				end: { gte: new Date() },
				token: { not: null },
			},
		});

		let exec = require('child_process').exec;
		premium.forEach((p) => {
			exec(`pm2 start index.js -n premium${p.n}`, function (error, stdout, stderr) {
				logger.info('stdout: ' + stdout);
				logger.error('stderr: ' + stderr);
				if (error !== null) {
					logger.error('exec error: ' + error);
				}
			});
		});
		return true;
	}

	// ##bot rs
	if (matchCmd(msg, 'bot', 'rs')) {
		try {
			await msg.channel.createMessage('🔄 Restarting...');
			logger.info('Bot restarting...');

			const { exec } = require('child_process');
			exec('pm2 restart startShards', async (error, stdout, stderr) => {
				if (error) {
					logger.error(`Failed to restart main process: ${error.message}`);
					await respond.error(msg, `Failed to restart main process: ${error.message}`);
				} else {
					logger.info('startShards process successfully restarted');
					await respond.success(msg, 'The main process is restarting. All shards will be reconnected shortly.');
				}
			});
		} catch (error) {
			logger.error(`Error when restarting the bot: ${error.message}`);
			await respond.error(msg, `Error when restarting the bot: ${error.message}`);
		}
		return true;
	}

	if (msg.content == '#restartall') {
		msg.reply('🔄 Restarting all premium bots **but not this one!**.....');

		let premium = await database.premium.findMany({
			where: {
				token: { not: null },
				n: { not: global.botnumber },
			},
		});
		let exec = require('child_process').exec;
		premium.forEach((p) => {
			exec(`pm2 restart premium${p.n}`, function (error, stdout, stderr) {
				logger.info(`Premium ${p.n} restarted.`);
				if (error !== null) {
					logger.error('exec error: ' + error);
				}
			});
		});
		return true;
	}


	// ##refund stat <invoice_number> - MUST be checked BEFORE ##refund
	if (matchCmd(msg, 'refund', 'stat')) {
		if (!msg.args[2]) {
			return respond.usage(msg, '##refund stat', '<invoice_number>');
		}

		const invoiceNumber = msg.args[2];

		try {
			const { data } = await axios.get(`${config.API_URL}/stripe/refund/status/${encodeURIComponent(invoiceNumber)}`, {
				headers: { "x-api-token": config.BOT_API_TOKEN }
			});

			// Build timeline display
			const timelineStr = data.timeline.map(t =>
				`${t.status === 'FOUND' || t.status === 'SUCCEEDED' || t.status === 'FIXED' ? '✅' : t.status === 'ERROR' || t.status === 'NOT_FOUND' || t.status === 'FAILED' ? '❌' : '⏳'} **${t.step}**: ${t.status}${t.details ? ` - ${t.details}` : ''}`
			).join('\n');

			const embed = {
				title: `Refund Status: ${invoiceNumber}`,
				color: data.diagnosis === 'COMPLETE' ? 0x00FF00 : data.diagnosis.includes('ERROR') || data.diagnosis.includes('FAILED') ? 0xFF0000 : 0xFFAA00,
				fields: [
					{ name: 'Provider', value: data.provider.toUpperCase(), inline: true },
					{ name: 'Diagnosis', value: `\`${data.diagnosis}\``, inline: true },
					{ name: 'Timeline', value: timelineStr || 'No steps recorded', inline: false }
				]
			};

			if (data.action_needed) {
				embed.fields.push({ name: '⚠️ Action Needed', value: data.action_needed, inline: false });
			}

			if (data.provider_refund) {
				const refundInfo = data.provider === 'stripe'
					? `ID: \`${data.provider_refund.id}\`\nStatus: ${data.provider_refund.status}\nAmount: ${(data.provider_refund.amount / 100).toFixed(2)} ${data.provider_refund.currency?.toUpperCase() || 'USD'}`
					: `Sub Status: ${data.provider_refund.subscription_status}`;
				embed.fields.push({ name: `${data.provider.charAt(0).toUpperCase() + data.provider.slice(1)} Details`, value: refundInfo, inline: false });
			}

			if (data.db_record) {
				embed.fields.push({
					name: 'DB Record',
					value: `User: <@${data.db_record.user_id}>\nAdmin: <@${data.db_record.admin_id}>\nCreated: ${new Date(data.db_record.created_at).toISOString()}`,
					inline: false
				});
			}

			return msg.reply({ embeds: [embed] });
		} catch (error) {
			logger.error(`error checking refund status: ${error}`);
			return respond.error(msg, `Error checking refund status: ${error.response?.data?.error || error.message}`);
		}
	}

	// ##refund <user_id> <invoice_id>
	if (msg.args[0] === '##refund') {
		if (!msg.args[1] || !msg.args[2]) {
			return respond.usage(msg, '##refund', '<user_id> <invoice_id>');
		}

		// validate refund
		try {
			const payload = {
				"invoiceNumber": msg.args[2],
				"userId": msg.args[1],
			};
			const url = `${config.API_URL}/stripe/refund/validate`;

			const response = await axios.post(url, payload, {
				headers: {
					"x-api-token": config.BOT_API_TOKEN
				}
			});


			const data = response.data;

			// Determine tier name for display
			const tierNames = { 1: 'Prime', 2: 'Premium', 1001: 'Silver', 1002: 'Gold', 1003: 'Diamond' };
			const tierDisplay = tierNames[data.tier] || String(data.tier ?? 'none');

			// Format provider for display
			const providerDisplay = data.provider === 'paypal' ? '🅿️ PayPal' : '💳 Stripe';

			const embed = {
				title: "Refund Request",
				color: data.provider === 'paypal' ? 0x003087 : 0x36ba59,
				fields: [
					{ name: "Provider", value: providerDisplay, inline: true },
					{ name: "Tier", value: tierDisplay, inline: true },
					{ name: "Is membership", value: data.isMembership != null ? String(data.isMembership) : "none", inline: true },
					{ name: "User Id", value: data.userId ?? "none", inline: true },
					{ name: "Invoice/Sub Id", value: data.invoiceId ?? "none", inline: true },
					{ name: "Bot Identifier", value: data.identifier != null ? String(data.identifier) : "none", inline: true },
					{ name: "Used in server", value: data.usedInServer ?? "none", inline: true },
					{ name: "Created At", value: data.createdAt ?? "none", inline: true },
					{ name: "End At", value: data.endsAt ?? "none", inline: true }
				]
			};

			// Add warning for PayPal refunds
			if (data.provider === 'paypal') {
				embed.footer = { text: '⚠️ PayPal refunds must be processed manually in PayPal dashboard' };
			}

			const components = [
				{
					type: 1, components: [
						{ type: 2, style: 3, label: "Yes (Keep cycle)", custom_id: `refund_yes:${data.invoiceId}` },
						{ type: 2, style: 3, label: "Yes (End cycle)", custom_id: `refund_yes_end:${data.invoiceId}` },
						{ type: 2, style: 4, label: "No", custom_id: "refund_no" }
					]
				}
			];
			return msg.reply({
				content: "Do you want to refund this?",
				embeds: [embed],
				components: components
			});
		} catch (error) {
			logger.error(`error while validating refund ${error}`);
			return respond.error(msg, `Error validating refund: ${error.response?.data?.status || error.message}`);
		}
	}


	// ##user mv <old_user_id> <new_user_id> [force] [skip_date]
	if (matchCmd(msg, 'user', 'mv')) {
		if (msg.args[2] && msg.args[3]) {
			let oldUser = await databaseService.users.get(msg.args[2]);
			let newUser = await databaseService.users.get(msg.args[3]);

			if (!oldUser || !newUser) return respond.error(msg, `Invalid ${oldUser ? 'new' : 'old'} user ID`);
			if (!newUser.rep) newUser.rep = 0;
			if (oldUser.moved && !msg.args[5]) return respond.error(msg, 'This user already moved!');
			let d = new Date();
			d.setDate(d.getDate() - 3);
			if (!msg.args[4] && oldUser.lastModified && new Date(oldUser.lastModified) > d) {
				return respond.error(msg, 'This user was active in the last 3 days. Pass a 3rd argument to skip this check.');
			}

			let target = await getTargetMember(bot, msg, false, 3);
			if (!target) return respond.error(msg, 'Error getting target user');

			let oldScore = Number((await redis.zscore('users_text_xp', msg.args[2])) || 0);
			let newScore = Number((await redis.zscore('users_text_xp', msg.args[3])) || 0);
			if (oldScore > newScore) {
				await redis.zrem('users_text_xp', msg.args[2]);
				await redis.zrem('users_text_xp', msg.args[3]);
				await redis.zadd('users_text_xp', oldScore, msg.args[3]);
			}
			try {
				// `##move <old> <new> <skip_online> force` deliberately re-runs a move; without that flag
				// the moved=1 guard inside is what stops a second run duplicating the balance.
				const moved = await moveUserBalances(oldUser.id, newUser.id, Boolean(msg.args[5]));
				if (!moved.moved) return respond.error(msg, 'This user already moved!');
				await database.premium.updateMany({
					where: { billing: oldUser.id },
					data: { billing: newUser.id },
				});
				await database.prime.updateMany(
					{
						where: { user: oldUser.id },
						data: { user: newUser.id },
					}
				);
			} catch (err) {
				logger.error(err);
				return respond.error(msg, err.toString());
			}
			return respond.success(msg, 'User data moved successfully.');
		}
		return respond.usage(msg, '##user mv', '<old_user_id> <new_user_id> [skip_date] [force]');
	}

	return false;
};

// ============================================================================
// SECTION 9: Admin Commands
// ============================================================================
const handleAdminCommands = async (__, msg, result) => {
	// ##help [command]
	if (msg.args[0] === '##help') {
		// Combine args[1] and args[2] if present (e.g., "sub create")
		const cmdName = msg.args[1] && msg.args[2]
			? `${msg.args[1]} ${msg.args[2]}`
			: msg.args[1];
		const userLevel = permissions.getLevel(msg.author.id);

		if (cmdName && COMMANDS[cmdName]) {
			const cmd = COMMANDS[cmdName];
			// Check if user has permission to view this command
			if (!permissions.hasPermission(msg.author.id, cmd.permission)) {
				return respond.error(msg, 'You do not have permission to view this command.');
			}

			const fields = [
				{ name: 'Usage', value: `\`##${cmdName} ${cmd.usage}\``, inline: false },
			];
			if (cmd.example) {
				fields.push({ name: 'Example', value: `\`${cmd.example}\``, inline: false });
			}
			fields.push({
				name: 'Permission',
				value: getPermissionBadge(cmd.permission),
				inline: true
			});

			return msg.channel.createMessage({
				embeds: [{
					title: `##${cmdName}`,
					description: cmd.description,
					color: 8387074,
					fields,
				}]
			});
		}

		// Build help embed with categories - filter based on user's permission level
		let accessibleCount = 0;
		const fields = Object.entries(HELP_CATEGORIES)
			.map(([category, cmds]) => {
				const filtered = cmds.filter(c => {
					const cmd = COMMANDS[c];
					return cmd && permissions.hasPermission(msg.author.id, cmd.permission);
				});
				if (!filtered.length) return null;
				accessibleCount += filtered.length;
				return {
					name: category,
					value: filtered.map(c => `\`##${c}\``).join('\n'),
					inline: true,
				};
			})
			.filter(Boolean);

		return msg.channel.createMessage({
			embeds: [{
				title: `📋 Admin Commands | ${getPermissionBadge(userLevel)}`,
				description: 'Use `##help <command>` for detailed info and examples.\n' +
					'Commands requiring confirmation will show `(y)` prompt.\n' +
					'Confirmations expire after **5 minutes**.',
				color: 8387074,
				fields,
				footer: { text: `${accessibleCount} commands available to you` },
				timestamp: new Date().toISOString(),
			}]
		});
	}

	// ##user scan <user_id>
	if (matchCmd(msg, 'user', 'scan')) {
		const userId = validate.userId(msg.args[2]);
		if (!userId) return respond.usage(msg, '##user scan', '<user_id>');

		const user = await databaseService.users.get(userId);
		if (!user) return respond.error(msg, 'User not found');

		const getBlacklistReason = (code) => {
			switch (code) {
				case undefined:
				case 0: return 'Not blacklisted';
				case 2: return '#daily spam';
				case 3: return '#rep spam';
				case 7: return '#credits spam';
				case 8: return 'top.gg spam';
				case 10: return 'Massive messages per day';
				case 20: return 'Manual blacklist (user/server)';
				case 55: return 'Possible vote bot';
				case 1005: return 'Daily md5 abuse';
				case 1010: return 'api.probot.io blacklist';
				case 429: return 'Transfer bad actor';
				default: return 'Unknown reason';
			}
		};

		// // Build the current blacklist reason display
		// let currentBlacklistDisplay = getBlacklistReason(user.blacklist);
		// if (user.blacklist && user.last_blacklist_reason) {
		// 	currentBlacklistDisplay += ` — ${user.last_blacklist_reason}`;
		// }

		// Remove current blacklist code from history if present
		if (user.blacklist && user.blacklists) {
			const index = user.blacklists.indexOf(user.blacklist);
			if (index > -1) {
				user.blacklists.splice(index, 1);
			}
		}

		// Separate windows so a burst of deposits cannot push the payouts out of view, or the reverse.
		const recentTransfers = (where) => database.transactions.findMany({ where, orderBy: { time: 'desc' }, take: 100 });
		// Self-transfer rows from old staff edits are excluded here so they don't take window slots.
		const [outgoing, incoming] = await Promise.all([
			recentTransfers({ from: user.id, NOT: { to: user.id } }),
			recentTransfers({ to: user.id, NOT: { from: user.id } }),
		]);
		const suspicionReport = analyzeTransfers(outgoing, incoming);

		const blacklistHistory = user.blacklists && user.blacklists.length
			? `-- ${user.blacklists.filter(o => o !== 0).length} previous blacklist records:\n` +
			user.blacklists
				.filter(o => o !== 0)
				.map((o, i) => `#${i + 1} – ${getBlacklistReason(o)}`)
				.join('\n')
			: `-- No past blacklists found.`;

		const reply = `**🔍 Blacklist Reason:** ${getBlacklistReason(user.blacklist)}

${blacklistHistory}

${suspicionReport}`;

		return msg.reply(reply);
	}

	// ##user info <user_id> [transfers|delete]
	if (matchCmd(msg, 'user', 'info')) {
		const targetId = msg.args[2];
		const action = msg.args[3]; // "transfers" or "delete"

		if (!targetId) {
			return respond.usage(msg, '##user info', '<user_id> [transfers|delete]');
		}

		const userInfo = await database.user.findUnique({ where: { id: targetId } });
		if (!userInfo) {
			return respond.info(msg, `No user found with ID ${targetId}.`);
		}
		if (userInfo.access) {
			let expiresIn = null;
			try {
				expiresIn = JSON.parse(userInfo.access).expires_in ?? null;
			} catch (e) {
				console.error("Failed to parse access data", e);
			}
			userInfo.access = JSON.stringify({ linked: true, expires_in: expiresIn, tokens: '[REDACTED]' });
		}

		// Immediate feedback to show the command is running
		const workingMsg = await respond.loading(msg, 'Processing your request...');

		// DELETE USER DATA
		if (action === 'delete') {
			await msg.channel.createMessage(
				`⚠️ <@${msg.author.id}>, are you sure you want to **permanently delete** all data for user ID \`${targetId}\` (email: ${userInfo.email ?? "N/A"})?\n` +
				`Type \`yes\` within **30 seconds** to confirm.`
			);

			const confirmation = await new Promise((resolve) => {
				const listener = (m) => {
					if (m.author.id === msg.author.id && m.channel.id === msg.channel.id) {
						bot.removeListener("messageCreate", listener);
						resolve(m.content.toLowerCase());
					}
				};

				bot.on("messageCreate", listener);

				setTimeout(() => {
					bot.removeListener("messageCreate", listener);
					resolve(null);
				}, 30000);
			});

			if (confirmation !== "yes") {
				await respond.error(msg, 'Deletion cancelled.');
				await workingMsg.delete().catch(() => { });
				return;
			}

			await database.user.delete({ where: { id: targetId } });
			await invalidateUser(targetId);
			await respond.success(msg, `All information for user ID ${targetId} has been permanently deleted.`);
			await workingMsg.delete().catch(() => { });
			return;
		}

		// USER TRANSFERS
		if (action === 'transfers') {
			const transactions = await database.transactions.findMany({
				where: {
					OR: [{ from: targetId }, { to: targetId }]
				},
				orderBy: { time: 'desc' }
			});

			if (!transactions.length) {
				await respond.info(msg, `No transfer records found for <@${targetId}>.`);
				await workingMsg.delete().catch(() => { });
				return;
			}

			// Collect unique user IDs involved in transactions
			const userIds = new Set();
			transactions.forEach(tx => {
				if (tx.from !== targetId) userIds.add(tx.from);
				if (tx.to !== targetId) userIds.add(tx.to);
			});

			// Fetch usernames (limit concurrent requests to avoid rate limits)
			const usernames = new Map();
			const userIdArray = Array.from(userIds);
			for (let i = 0; i < userIdArray.length; i += 10) {
				const batch = userIdArray.slice(i, i + 10);
				await Promise.all(batch.map(async (userId) => {
					try {
						const user = await bot.getUser(userId);
						if (user?.username) usernames.set(userId, user.username);
					} catch (e) {
						// User not found, will display ID only
					}
				}));
			}

			// Calculate summary statistics
			let totalSent = 0;
			let totalReceived = 0;
			let sentCount = 0;
			let receivedCount = 0;
			transactions.forEach(tx => {
				if (tx.from === targetId) {
					totalSent += tx.credits;
					sentCount++;
				} else {
					totalReceived += tx.credits;
					receivedCount++;
				}
			});

			// Build formatted output
			const lines = [];
			lines.push('═'.repeat(90));
			lines.push(`CREDIT TRANSFER HISTORY`);
			lines.push(`User: ${targetId}`);
			lines.push('═'.repeat(90));
			lines.push('');
			lines.push('SUMMARY');
			lines.push('─'.repeat(45));
			lines.push(`Total Transactions: ${transactions.length}`);
			lines.push(`Sent:     ${sentCount.toString().padStart(6)} transactions    ${totalSent.toLocaleString().padStart(12)} ₺`);
			lines.push(`Received: ${receivedCount.toString().padStart(6)} transactions    ${totalReceived.toLocaleString().padStart(12)} ₺`);
			lines.push(`Net:      ${' '.repeat(6)}                  ${(totalReceived - totalSent).toLocaleString().padStart(12)} ₺`);
			lines.push('');
			lines.push('═'.repeat(90));
			lines.push('TRANSACTIONS (Newest First)');
			lines.push('─'.repeat(90));
			lines.push(`${'#'.padStart(6)} | ${'Date'.padEnd(19)} | ${'Type'.padEnd(8)} | ${'Amount'.padStart(12)} | Other Party`);
			lines.push('─'.repeat(90));

			transactions.forEach((tx, idx) => {
				const isSender = tx.from === targetId;
				const otherPartyId = isSender ? tx.to : tx.from;
				const otherPartyName = usernames.get(otherPartyId);
				const otherParty = otherPartyName
					? `${otherPartyName} (${otherPartyId})`
					: otherPartyId;

				const direction = isSender ? 'SENT' : 'RECEIVED';
				const dateStr = moment(tx.time).format('YYYY-MM-DD HH:mm:ss');
				const amountStr = `${tx.credits.toLocaleString()} ₺`;

				lines.push(`${(idx + 1).toString().padStart(6)} | ${dateStr} | ${direction.padEnd(8)} | ${amountStr.padStart(12)} | ${otherParty}`);
			});

			lines.push('─'.repeat(90));
			lines.push(`Generated: ${moment().format('YYYY-MM-DD HH:mm:ss')}`);
			lines.push('═'.repeat(90));

			const fileContent = lines.join('\n');
			const fileBuffer = Buffer.from(fileContent, 'utf-8');

			await bot.createMessage(
				msg.channel.id,
				{ content: `📄 Credit transfer history for <@${targetId}> (**${transactions.length}** transactions):` },
				{ name: `transfers_${targetId}.txt`, file: fileBuffer }
			);

			await workingMsg.delete().catch(() => { });
			return;
		}

		await msg.channel.createMessage(`📋 User info for ID ${targetId}:`);
		await msg.channel.createMessage('```json\n' + JSON.stringify(userInfo, null, 2) + '\n```');
		await workingMsg.delete().catch(() => { });
		return;
	}

	// ##bl add <user_id/guild_id> <reason>
	if (matchCmd(msg, 'bl', 'add')) {
		if (!msg.args[2]) {
			return respond.usage(msg, '##bl add', '<user_id/guild_id> <reason>');
		}

		let target = await bot.getUser(msg.args[2]);
		if (target) {
			let score = Number((await redis.zscore('users_text_xp', target.id)) || 0);
			await redis.zrem('users_text_xp', target.id);
			await redis.set(`blacklist_${target.id}`, `${new Date()}`, 'EX', 259200);

			await databaseService.users.get(target.id, target);

			// Awaited: this used to be a bare .then() with no catch, so the success reply could be sent
			// before (or without) the write landing, and a rejection became an unhandled rejection.
			await database.user.update({
				where: { id: target.id },
				data: {
					blacklist: 20,
					blacklists: { push: 20 },
					blacklist_scores: { push: score }
				}
			});
			// `users:<id>` is cached for 30 minutes; without this the blacklist does not take effect
			// anywhere until that expires.
			await invalidateUser(target.id);
			await respond.success(msg, `${target.username} (${target.mention}) has been blacklisted.`);
			await logStructured('BLACKLIST', {
				action: 'BLACKLIST',
				category: 'User',
				executor: { id: msg.author.id, username: msg.author.username },
				target: { id: target.id, type: 'user' },
				details: { 'Username': `${target.username}#${target.discriminator}` },
				reason: msg.args.slice(3).join(' ')
			});
		} else {
			const updated = await database.guild.updateMany({
				where: { id: msg.args[2] },
				data: { blacklist: 1 },
			});

			if (updated.count) {
				let data = await database.guild.findUnique({ where: { id: msg.args[2] } });
				await logStructured('BLACKLIST', {
					action: 'BLACKLIST',
					category: 'Server',
					executor: { id: msg.author.id, username: msg.author.username },
					target: { id: msg.args[2], type: 'server' },
					details: { 'Server Name': data.name },
					reason: msg.args.slice(3).join(' ')
				});
				await invalidateGuild(msg.args[2]);
				return respond.success(msg, `**${data.name}** (${msg.args[2]}) has been blacklisted.`);
			} else {
				return respond.error(msg, 'User/guild not found.');
			}
		}
		return;
	}

	// ##srv unprot <guild_id>
	if (matchCmd(msg, 'srv', 'unprot')) {
		if (!msg.args[2]) {
			return respond.usage(msg, '##srv unprot', '<guild_id>');
		}
		// updateMany, not update: `update` throws P2025 on a missing row rather than returning a falsy
		// value, so `if (updated)` could never be false and the error reply was unreachable. With no
		// try/catch here that throw became an unhandled rejection — mistyping a guild id was silent.
		const updated = await database.guild.updateMany({
			where: { id: msg.args[2] },
			data: { protection: null },
		});
		if (updated.count) {
			await invalidateGuild(msg.args[2]);
			return respond.success(msg, 'Protection removed.');
		} else {
			return respond.error(msg, 'Guild not found or update failed.');
		}
	}

	// ##bl rm <user_id/guild_id> <reason>
	if (matchCmd(msg, 'bl', 'rm')) {
		if (!msg.args[2]) {
			return respond.usage(msg, '##bl rm', '<user_id/guild_id> <reason>');
		}

		let target;
		try {
			target = await bot.getUser(msg.args[2]);
		} catch (e) {
			target = null;
		}

		if (target) {
			let user = await databaseService.users.get(target.id);
			if (!user || !user.blacklist) {
				return respond.error(msg, 'User is not blacklisted.');
			}

			// Restore XP if available
			if (user.blacklist_scores && user.blacklist_scores.length) {
				let maxScore = Math.max(...user.blacklist_scores);
				await redis.zrem('users_text_xp', target.id);
				await redis.zadd('users_text_xp', maxScore, target.id);
				user.blacklist_scores = user.blacklist_scores.filter(score => score !== maxScore);
			}

			await redis.unlink(`blacklist_${target.id}`);

			await database.user.update({
				where: { id: target.id },
				data: {
					blacklist: 0,
					blacklist_scores: user.blacklist_scores,
					last_unblacklist_reason: `by ${msg.author.id} - reason ${msg.args.slice(3).join(" ")}`,
					blacklists: { push: user.blacklist }
				}
			});
			await invalidateUser(target.id);

			await respond.success(msg, `${target.username} (${target.mention}) has been unblacklisted.`);

			await logStructured('BLACKLIST', {
				action: 'UNBLACKLIST',
				category: 'User',
				executor: { id: msg.author.id, username: msg.author.username },
				target: { id: target.id, type: 'user' },
				details: { 'Username': `${target.username}#${target.discriminator}` },
				reason: msg.args.slice(3).join(' ')
			});

			return;
		}

		try {
			let updated = await database.guild.update({
				where: { id: msg.args[2] },
				data: { blacklist: 0 }
			});

			if (!updated) {
				return respond.error(msg, 'Guild not found or update failed.');
			}

			let data = await database.guild.findUnique({ where: { id: msg.args[2] } });

			if (!data) {
				return respond.error(msg, 'Guild not found after update.');
			}

			await invalidateGuild(msg.args[2]);

			await logStructured('BLACKLIST', {
				action: 'UNBLACKLIST',
				category: 'Server',
				executor: { id: msg.author.id, username: msg.author.username },
				target: { id: msg.args[2], type: 'server' },
				details: { 'Server Name': data.name },
				reason: msg.args.slice(3).join(' ') || 'No reason provided'
			});

			return respond.success(msg, `**${data.name}** (${msg.args[2]}) has been unblacklisted.`);

		} catch (error) {
			console.error("Guild unblacklist error:", error);
			return respond.error(msg, 'Guild not found or database error.');
		}
	}

	// ##srv set <guild_id> <bot_number>
	if (matchCmd(msg, 'srv', 'set')) {
		const guildIdArg = String(msg.args[2]);
		const botNumberArg = parseInt(msg.args[3], 10);
		if (!msg.args[2] || !msg.args[3]) {
			return respond.usage(msg, '##srv set', '<guild_id> <bot_number>');
		}
		if (!Number.isInteger(botNumberArg) || botNumberArg < 1) {
			return respond.error(msg, 'Bot number must be a positive integer.');
		}
		const guildData = await database.guild.findUnique({ where: { id: guildIdArg } });
		if (!guildData) return respond.error(msg, 'Guild not found');
		try {
			await database.guild.update({
				where: { id: guildIdArg },
				data: { botnumber: botNumberArg }
			});
			await invalidateGuild(guildIdArg);
			return respond.success(msg, 'Bot number updated.');
		} catch (err) {
			return respond.error(msg, `\n\`\`\`${err.message ?? err}\`\`\``);
		}
	}

	// ##sub new <tier> <user_id> <duration> <reason>
	if (matchCmd(msg, 'sub', 'new')) {
		if (global.botnumber <= 2) return respond.error(msg, 'Only available on premium bots.');
		const tier = validate.tier(msg.args[2]);
		const userId = validate.userId(msg.args[3]);
		const duration = validate.duration(msg.args[4]);
		const reason = msg.args.slice(5).join(" ");

		if (!tier) return respond.error(msg, 'Invalid tier. Use 1 (Prime) or 2 (Premium).');
		if (!userId) return respond.error(msg, 'Invalid user ID.');
		if (!duration) return respond.error(msg, 'Invalid duration. Use: 10m, 2h, 7d, 3w, 1mo, 1y');
		if (!reason) return respond.error(msg, 'Reason is required.');

		const endDate = moment().add(duration.value, duration.unit).toDate();
		createWaitingEntry(msg.author.id, {
			type: 'new',
			tier: tier,
			user: userId,
			duration: duration,
			endDate: endDate,
			reason: reason,
		});
		return msg.reply(
			`\`USER:\` <@!${userId}>\n` +
			`\`Duration:\` ${duration.value} ${duration.unit}\n` +
			`\`End Date:\` ${moment(endDate).format('YYYY-MM-DD HH:mm')}\n` +
			`\`Tier:\` ${tier === 1 ? 'Prime' : 'Premium'}\n\n` +
			`**To confirm type (y), to cancel type anything else.**`
		);
	}

	// ##mod rl <bot_number> <file>
	if (matchCmd(msg, 'mod', 'rl')) {
		if (!msg.args[2] || !msg.args[3]) {
			return respond.usage(msg, '##mod rl', '<bot_number> <file>');
		}
		try {
			requireUncached(msg.args[3]);
			let gg = {
				n: parseInt(msg.args[2]) === 0 ? global.botnumber : parseInt(msg.args[2]),
				content: msg.args[3],
			};
			await msg.reply('🔄 Reloading ....');
			await redis.publish('reload', signPublish(JSON.stringify(gg)));
		} catch (err) {
			respond.error(msg, err.toString());
		}
		return;
	}

	// ##sub list <user_id>
	if (matchCmd(msg, 'sub', 'list')) {
		if (!msg.args[2]) {
			return respond.usage(msg, '##sub list', '<user_id>');
		}
		let id = validate.userId(msg.args[2]);
		if (!id) return respond.usage(msg, '##sub list', '<user_id>');
		const user = await databaseService.users.get(id);
		if (!user) return respond.error(msg, 'User not found');

		const tier1 = await database.prime.findMany({ where: { user: id } });
		const tier2 = await database.premium.findMany({ where: { billing: id } });

		// Helper function to format remaining time
		const formatTimeRemaining = (endDate) => {
			if (!endDate) return 'N/A';
			const now = moment();
			const end = moment(endDate);
			const diff = end.diff(now);

			if (diff <= 0) return '**EXPIRED**';

			const duration = moment.duration(diff);
			const days = Math.floor(duration.asDays());
			const hours = duration.hours();
			const minutes = duration.minutes();

			if (days > 0) {
				return `**${days}d ${hours}h ${minutes}m**`;
			} else if (hours > 0) {
				return `**${hours}h ${minutes}m**`;
			} else {
				return `**${minutes}m**`;
			}
		};

		// Helper function to format auto-renew status
		const formatAutoRenew = (autorenew) => {
			if (autorenew === true || autorenew === 1) return '\u2705 ON';
			return '\u274C OFF';
		};

		// Helper function to get membership tier name
		const getMembershipTierName = (tier) => {
			const tiers = { 1001: 'Silver', 1002: 'Gold', 1003: 'Diamond' };
			return tiers[tier] || 'Unknown';
		};

		const outputString = functions.splitter(
			`\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501
**USER SUBSCRIPTIONS**
User: \`${id}\`
Balance: **$${user.balance || '0.00'}**
\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501

\u2B50 **PRIME (Tier 1)** ${tier1.length > 0 ? `[${tier1.length}]` : ''}
${tier1 && tier1.length
				? tier1
					.map((p) => {
						const isExpired = moment(p.end).isBefore(moment());
						const subId = p.sub_id || p.paypal_sub_id;
						const provider = p.sub_id ? 'Stripe' : (p.paypal_sub_id ? 'PayPal' : 'N/A');
						return `\u251C ID: \`${p.id}\`
\u251C Expires: ${moment(p.end).format('YYYY-MM-DD HH:mm')} UTC
\u251C Time Left: ${formatTimeRemaining(p.end)}
\u251C Auto-Renew: ${formatAutoRenew(p.autorenew)}
\u251C Guild: \`${p.guild || 'Not assigned'}\`
\u251C Sub ID: \`${subId || 'N/A'}\` (${provider})
\u2514 Status: ${isExpired ? '\u274C Expired' : '\u2705 Active'}`;
					})
					.join(`\n\n`)
				: '\u2514 No Prime subscriptions'
			}

\u2B50 **PREMIUM (Tier 2)** ${tier2.length > 0 ? `[${tier2.length}]` : ''}
${tier2 && tier2.length
				? tier2
					.map((p) => {
						const isExpired = p.end ? moment(p.end).isBefore(moment()) : false;
						const subId = p.sub_id || p.paypal_sub_id;
						const provider = p.sub_id ? 'Stripe' : (p.paypal_sub_id ? 'PayPal' : 'N/A');
						return `\u251C Bot: **${p.name || 'Unnamed'}** (#${p.n})
\u251C Bot ID: \`${displayBotid(p.botid)}\`
\u251C Expires: ${p.end ? moment(p.end).format('YYYY-MM-DD HH:mm') + ' UTC' : 'N/A'}
\u251C Time Left: ${formatTimeRemaining(p.end)}
\u251C Auto-Renew: ${formatAutoRenew(p.autorenew)}
\u251C Server: \`${p.serverid || 'Not assigned'}\`
\u251C Sub ID: \`${subId || 'N/A'}\` (${provider})
\u2514 Status: ${isExpired ? '\u274C Expired' : '\u2705 Active'}`;
					})
					.join(`\n\n`)
				: '\u2514 No Premium subscriptions'
			}

\u2B50 **MEMBERSHIP**
${[1001, 1002, 1003].includes(user.membership_tier)
				? (() => {
					const isExpired = user.membership_end ? moment(user.membership_end).isBefore(moment()) : false;
					const subId = user.membership_sub_id || user.paypal_membership_sub_id;
					const provider = user.membership_sub_id ? 'Stripe' : (user.paypal_membership_sub_id ? 'PayPal' : 'N/A');
					return `\u251C Tier: **${getMembershipTierName(user.membership_tier)}**
\u251C Expires: ${user.membership_end ? moment(user.membership_end).format('YYYY-MM-DD HH:mm') + ' UTC' : 'N/A'}
\u251C Time Left: ${formatTimeRemaining(user.membership_end)}
\u251C Auto-Renew: ${formatAutoRenew(user.membership_autorenew)}
\u251C Sub ID: \`${subId || 'N/A'}\` (${provider})
\u2514 Status: ${isExpired ? '\u274C Expired' : '\u2705 Active'}`;
				})()
				: '\u2514 No Membership'
			}
\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`,
			1950,
		);
		for (const text of outputString) {
			msg.reply(text);
		}
		return;
	}

	// ##mem new <user_id> <tier: s/g/d> <duration> <reason>
	if (matchCmd(msg, 'mem', 'new')) {
		const userId = validate.userId(msg.args[2]);
		const tier = validate.membershipTier(msg.args[3]);
		const duration = validate.duration(msg.args[4]);
		const reason = msg.args.slice(5).join(" ");

		if (!userId) return respond.error(msg, 'Invalid user ID.');
		if (!tier) return respond.error(msg, 'Invalid tier. Use s (Silver), g (Gold), or d (Diamond).');
		if (!duration) return respond.error(msg, 'Invalid duration. Use: 10m, 2h, 7d, 3w, 1mo, 1y');
		if (!reason) return respond.error(msg, 'Reason is required.');

		const user = await database.user.findUnique({ where: { id: userId } });
		if (!user) return respond.error(msg, 'User not found in database.');

		// Check if user already has a membership - mem new should FAIL
		if (user.membership_tier > 0) {
			return respond.error(msg, `User already has a membership (tier ${user.membership_tier}). Use \`##mem add\` to extend instead.`);
		}

		const tierNames = { 1001: "Silver", 1002: "Gold", 1003: "Diamond" };
		const endDate = moment().add(duration.value, duration.unit).toDate();

		createWaitingEntry(msg.author.id, {
			type: "new_membership",
			user,
			end: endDate,
			tier,
			duration,
			reason
		});
		return msg.reply(
			`**Membership Tier:** ${tierNames[tier]}\n` +
			`**Duration:** ${duration.value} ${duration.unit}\n` +
			`**Ends:** ${moment(endDate).format("YYYY-MM-DD HH:mm")}\n` +
			`**User:** <@!${userId}>\n\n` +
			`**To confirm type (y), to cancel type anything else.**`
		);
	}

	// ##mem add <user_id> <duration> <reason>
	if (matchCmd(msg, 'mem', 'add')) {
		const userId = validate.userId(msg.args[2]);
		const duration = validate.duration(msg.args[3]);
		const reason = msg.args.slice(4).join(" ");

		if (!userId) return respond.error(msg, 'Invalid user ID.');
		if (!duration) return respond.error(msg, 'Invalid duration. Use: 10m, 2h, 7d, 3w, 1mo, 1y');
		if (!reason) return respond.error(msg, 'Reason is required.');

		const user = await database.user.findUnique({ where: { id: userId } });
		if (!user) return respond.error(msg, 'User not found in database.');

		// Check if user has an existing membership - mem add requires one
		if (!user.membership_tier || user.membership_tier === 0) {
			return respond.error(msg, 'User has no membership to extend. Use `##mem new` to create one first.');
		}

		const tierNames = { 1001: "Silver", 1002: "Gold", 1003: "Diamond" };

		// Calculate new end date: if expired start from now, otherwise add to current end
		const currentEnd = user.membership_end;
		const baseDate = currentEnd && moment(currentEnd).isAfter()
			? moment(currentEnd)
			: moment();
		const newEndDate = baseDate.add(duration.value, duration.unit).toDate();

		createWaitingEntry(msg.author.id, {
			type: "mem_add",
			userId,
			newEnd: newEndDate,
			currentTier: user.membership_tier,
			duration,
			reason
		});
		return msg.reply(
			`**Membership Tier:** ${tierNames[user.membership_tier]}\n` +
			`**Current End:** ${currentEnd ? moment(currentEnd).format("YYYY-MM-DD HH:mm") : 'Expired'}\n` +
			`**Duration:** +${duration.value} ${duration.unit}\n` +
			`**New End:** ${moment(newEndDate).format("YYYY-MM-DD HH:mm")}\n` +
			`**User:** <@!${userId}>\n\n` +
			`**To confirm type (y), to cancel type anything else.**`
		);
	}

	// ##sub add <tier> <bot_id/number> <duration> <reason>
	if (matchCmd(msg, 'sub', 'add')) {
		if (global.botnumber <= 2) return respond.error(msg, 'Only available on premium bots.');

		const tier = validate.tier(msg.args[2]);
		const botId = msg.args[3];
		const duration = validate.duration(msg.args[4]);
		const reason = msg.args.slice(5).join(" ");

		if (!tier) return respond.error(msg, 'Invalid tier. Use 1 (Prime) or 2 (Premium).');
		if (!botId) return respond.error(msg, 'Bot ID/number is required.');
		if (!duration) return respond.error(msg, 'Invalid duration. Use: 10m, 2h, 7d, 3w, 1mo, 1y');
		if (!reason) return respond.error(msg, 'Reason is required.');

		let sub = tier === 1
			? await database.prime.findUnique({ where: { id: botId } })
			: await database.premium.findFirst({
				where: { OR: [{ n: parseInt(botId) }, { botid: botId }] },
			});

		if (!sub) return respond.error(msg, 'Subscription not found with that ID/number.');
		if (sub.n && sub.n <= 2) return respond.error(msg, 'Cannot modify this bot.');

		// Calculate new end date: if expired start from now, otherwise add to current end
		const currentEnd = sub.end;
		const baseDate = currentEnd && moment(currentEnd).isAfter()
			? moment(currentEnd)
			: moment();
		const newEndDate = baseDate.add(duration.value, duration.unit).toDate();

		createWaitingEntry(msg.author.id, {
			type: 'renew',
			tier: tier,
			bot: botId,
			duration: duration,
			newEnd: newEndDate,
			reason: reason
		});
		return msg.reply(
			`**Tier:** ${tier === 1 ? 'Prime' : 'Premium'}\n` +
			(!isPendingBotid(sub.botid) ? `**BOT:** <@!${sub.botid}> (${sub.name}#${sub.discriminator})\n` : `**ID:** ${sub.id}\n`) +
			`**Current End:** ${currentEnd ? moment(currentEnd).format('YYYY-MM-DD HH:mm') : 'Expired'}\n` +
			`**Duration:** +${duration.value} ${duration.unit}\n` +
			`**New End:** ${moment(newEndDate).format('YYYY-MM-DD HH:mm')}\n\n` +
			`**To confirm type (y), to cancel type anything else.**`
		);
	}

	// ##sub sub <tier> <bot_id/number> <duration> <reason> - Reduce subscription
	if (matchCmd(msg, 'sub', 'sub')) {
		if (global.botnumber <= 2) return respond.error(msg, 'Only available on premium bots.');

		const tier = validate.tier(msg.args[2]);
		const botId = msg.args[3];
		const duration = validate.duration(msg.args[4]);
		const reason = msg.args.slice(5).join(" ");

		if (!tier) return respond.error(msg, 'Invalid tier. Use 1 (Prime) or 2 (Premium).');
		if (!botId) return respond.error(msg, 'Bot ID/number is required.');
		if (!duration) return respond.error(msg, 'Invalid duration. Use: 10m, 2h, 7d, 3w, 1mo, 1y');
		if (!reason) return respond.error(msg, 'Reason is required.');

		let sub = tier === 1
			? await database.prime.findUnique({ where: { id: botId } })
			: await database.premium.findFirst({
				where: { OR: [{ n: parseInt(botId) }, { botid: botId }] },
			});

		if (!sub) return respond.error(msg, 'Subscription not found with that ID/number.');
		if (sub.n && sub.n <= 2) return respond.error(msg, 'Cannot modify this bot.');

		const currentEnd = sub.end;
		if (!currentEnd || moment(currentEnd).isBefore()) {
			return respond.error(msg, 'Subscription is already expired. Nothing to reduce.');
		}

		const newEndDate = moment(currentEnd).subtract(duration.value, duration.unit).toDate();
		if (moment(newEndDate).isBefore()) {
			return respond.error(msg, `Cannot reduce below current date (result: ${moment(newEndDate).format('YYYY-MM-DD HH:mm')}). Use \`##sub del\` to delete.`);
		}

		createWaitingEntry(msg.author.id, {
			type: 'sub_reduce',
			tier: tier,
			bot: botId,
			duration: duration,
			previousEnd: currentEnd,
			newEnd: newEndDate,
			reason: reason
		});
		return msg.reply(
			`**Tier:** ${tier === 1 ? 'Prime' : 'Premium'}\n` +
			(!isPendingBotid(sub.botid) ? `**BOT:** <@!${sub.botid}> (${sub.name}#${sub.discriminator})\n` : `**ID:** ${sub.id}\n`) +
			`**Current End:** ${moment(currentEnd).format('YYYY-MM-DD HH:mm')}\n` +
			`**Duration:** -${duration.value} ${duration.unit}\n` +
			`**New End:** ${moment(newEndDate).format('YYYY-MM-DD HH:mm')}\n\n` +
			`**To confirm type (y), to cancel type anything else.**`
		);
	}

	// ##sub del <tier> <bot_id/number> <reason>
	if (matchCmd(msg, 'sub', 'del')) {
		const reason = msg.args.slice(5).join(" ");
		if (msg.args[2] && msg.args[3] && msg.args[4]) {
			let sub =
				msg.args[2] === '1'
					? await database.prime.findUnique({ where: { id: msg.args[3] } })
					: await database.premium.findFirst({
						where: premiumRefFilter(msg.args[3]),
					});
			if (sub) {
				if (sub.n <= 2) return respond.error(msg, 'Cannot modify this bot.');

				createWaitingEntry(msg.author.id, { type: 'delete', tier: parseInt(msg.args[2]), bot: msg.args[3], reason: reason || msg.args[4] });
				return msg.reply(
					`⚠️ **WARNING:** This command DELETES the bot from database.\n` +
					`Use \`##sub renew\` with negative days instead to make the bot recyclable.\n\n` +
					`**Tier:** ${msg.args[2]}\n` +
					(!isPendingBotid(sub.botid) ? `**BOT:** <@!${sub.botid}> (${sub.name}#${sub.discriminator})\n` : `**ID:** ${sub.id}\n`) +
					`**ENDS:** ${moment(sub.end).format('YYYY/MM/DD')}\n\n` +
					`**To confirm type (y), to cancel type anything else.**`
				);
			} else {
				return respond.error(msg, 'Bot not found with that ID/number.');
			}
		}
		return respond.usage(msg, '##sub del', '<tier> <bot_id/number> <reason>');
	}

	// ##sh list
	if (matchCmd(msg, 'sh', 'list')) {
		let shards = await database.proShards.findMany();
		return respond.info(msg,
			`Total servers: ${shards
				.filter((s) => s.guild_count)
				.map((s) => parseInt(s.guild_count))
				.reduce((a, b) => a + b, 0)} in ${shards.length} shards`
		);
	}

	// ##clust info [server_id]
	if (matchCmd(msg, 'clust', 'info')) {
		const serverID = msg.args[2] ? validate.userId(msg.args[2]) : msg.channel.guild.id;
		if (!serverID) return respond.usage(msg, '##clust info', '[server_id]');
		const serverIDBigInt = BigInt(serverID);
		const cluster = (serverIDBigInt >> 22n) % BigInt(config.maxShards);
		const clusterPerServer = cluster / BigInt(config.shardsPerCluster);
		const serverDedi = Math.ceil(Number(clusterPerServer) / config.clustersPerServer);
		const idPerServer = Number(clusterPerServer) - (serverDedi - 1) * config.clustersPerServer;
		return respond.info(msg, `Cluster ID: ${cluster} on server ${serverDedi}\nIDPS: ${idPerServer}`);
	}

	// ##clust calc [server_id]
	if (matchCmd(msg, 'clust', 'calc')) {
		const serverID = msg.args[2] ? validate.userId(msg.args[2]) : msg.channel.guild.id;
		if (!serverID) return respond.usage(msg, '##clust calc', '[server_id]');
		const serverIDBigInt = BigInt(serverID);
		const SHARDS_PER_CLUSTER = config.shardsPerCluster || 16;
		const CLUSTERS_PER_SERVER = config.clustersPerServer || 4;
		const shardID = Number((serverIDBigInt >> 22n) % BigInt(config.maxShards));
		const clusterID = Math.floor(shardID / SHARDS_PER_CLUSTER);
		const serverIDNumber = Math.floor(clusterID / CLUSTERS_PER_SERVER);
		const idPerServer = clusterID % CLUSTERS_PER_SERVER;
		return respond.info(msg,
			`🔹 **Shard ID**: ${shardID}\n` +
			`🔹 **Cluster ID**: ${clusterID}\n` +
			`🔹 **Server ID**: ${serverIDNumber}\n` +
			`🔹 **IDPS (Cluster per Server)**: ${idPerServer}`
		);
	}

	// ##srv stat <server_id>
	if (matchCmd(msg, 'srv', 'stat')) {
		const serverId = validate.userId(msg.args[2]);
		if (!serverId) return respond.usage(msg, '##srv stat', '<server_id>');

		// Fetch database info first to determine correct bot
		const { default: getGuildSettings } = require('../shared_functions');
		const guildResult = await getGuildSettings(serverId);
		const assignedBot = guildResult?.botnumber || 1;
		const isAssignedToThisBot = assignedBot === global.botnumber;

		const maxShards = bot.options.maxShards || 1;
		const shardId = Number((BigInt(serverId) >> 22n) % BigInt(maxShards));
		const shard = bot.shards.get(shardId);
		const guild = bot.guilds.get(serverId);

		// Determine bot status
		let botStatus = '❌ Offline';
		let botStatusReason = '';

		if (!isAssignedToThisBot) {
			botStatus = 'ℹ️ Served by different bot';
			botStatusReason = `This server is assigned to Bot #${assignedBot} (you are on Bot #${global.botnumber})`;
		} else if (!shard) {
			botStatus = '❔ Unknown';
			botStatusReason = 'Shard not on this cluster';
		} else if (shard.status !== 'ready') {
			botStatus = '⚠️ Degraded';
			botStatusReason = `Shard is ${shard.status}`;
		} else if (!guild) {
			botStatus = '❌ Not in server';
			botStatusReason = 'Bot is not in this server or guild not cached';
		} else {
			botStatus = '✅ Online';
			botStatusReason = 'Connected and operational';
		}

		let statusLines = [
			`**Server Status Report**`,
			`Server ID: \`${serverId}\``,
			`Checking from: Bot #${global.botnumber}`,
			``,
			`**Bot Status:** ${botStatus}`,
			botStatusReason ? `> ${botStatusReason}` : '',
		];

		// Only show connection details if this bot should serve this server
		if (isAssignedToThisBot) {
			statusLines.push(``);
			statusLines.push(`**Connection Details:**`);
			statusLines.push(`Shard: #${shardId} (${shard?.status || 'not on this cluster'})${shard ? ` | Latency: ${shard.latency}ms` : ''}`);
			statusLines.push(`Guild cached: ${guild ? '✅ Yes' : '❌ No'}`);

			// Add guild info if available
			if (guild) {
				statusLines.push(`Guild name: ${guild.name}`);
				statusLines.push(`Members: ${guild.memberCount || guild.members?.size || 'N/A'}`);
			}
		}

		statusLines.push(``);
		statusLines.push(`**Database Info:**`);

		if (guildResult) {
			statusLines.push(`Bot assignment: #${assignedBot}`);
			statusLines.push(`Blacklisted: ${guildResult.blacklist ? '🚫 Yes' : 'No'}`);
		} else {
			statusLines.push(`No database record found (defaults to Bot #1)`);
		}

		// Check premium
		const premium = await database.premium.findFirst({ where: { serverid: serverId } });
		if (premium && new Date(premium.end) > new Date()) {
			statusLines.push(`Premium: ✅ Active (expires ${moment(premium.end).format('YYYY-MM-DD')})`);
		}

		return msg.reply(statusLines.filter(line => line !== '').join('\n'));
	}

	// ##srv prem <server_id>
	if (matchCmd(msg, 'srv', 'prem')) {
		const serverId = validate.userId(msg.args[2]);
		if (!serverId) return respond.usage(msg, '##srv prem', '<server_id>', '##srv prem 1449476131291140119');

		// Check Tier 2 (Premium Bot)
		const tier2 = await database.premium.findFirst({ where: { serverid: serverId } });

		// Check Tier 1 (Prime)
		const tier1 = await database.prime.findFirst({ where: { guild: serverId } });

		// No premium found
		if (!tier2 && !tier1) {
			return respond.info(msg, `Server \`${serverId}\` has no premium subscription.`);
		}

		const fields = [];
		const now = new Date();

		// Tier 2 info
		if (tier2) {
			const isActive = tier2.end && new Date(tier2.end) > now;
			const daysRemaining = tier2.end ? moment(tier2.end).diff(now, 'days') : 0;

			fields.push({
				name: '🤖 Tier 2 (Premium Bot)',
				value: [
					`**Status:** ${isActive ? '✅ Active' : '❌ Expired'}`,
					`**Bot:** ${tier2.name || 'Unknown'} (#${tier2.n})`,
					`**Bot ID:** \`${displayBotid(tier2.botid)}\``,
					`**Expires:** ${tier2.end ? moment(tier2.end).format('YYYY-MM-DD') : 'N/A'} (${daysRemaining} days)`,
					`**Billing:** <@${tier2.billing}> (\`${tier2.billing}\`)`,
					tier2.autorenew ? '🔄 Auto-renew enabled' : '⏸️ Auto-renew disabled',
				].join('\n'),
				inline: false
			});
		}

		// Tier 1 info
		if (tier1) {
			const isActive = tier1.end && new Date(tier1.end) > now;
			const daysRemaining = tier1.end ? moment(tier1.end).diff(now, 'days') : 0;

			fields.push({
				name: '⭐ Tier 1 (Prime)',
				value: [
					`**Status:** ${isActive ? '✅ Active' : '❌ Expired'}`,
					`**Subscription ID:** \`${tier1.id}\``,
					`**Expires:** ${moment(tier1.end).format('YYYY-MM-DD')} (${daysRemaining} days)`,
					`**Billing:** <@${tier1.user}> (\`${tier1.user}\`)`,
					tier1.autorenew ? '🔄 Auto-renew enabled' : '⏸️ Auto-renew disabled',
				].join('\n'),
				inline: false
			});
		}

		return msg.channel.createMessage({
			embeds: [{
				title: `💎 Premium Status`,
				description: `Server: \`${serverId}\``,
				color: (tier2 && new Date(tier2.end) > now) || (tier1 && new Date(tier1.end) > now)
					? 0x57F287  // Green for active
					: 0xED4245, // Red for expired
				fields,
				footer: { text: 'BadBot Premium System' },
				timestamp: new Date().toISOString(),
			}]
		});
	}

	// ##sub mv <tier> <bot_id/number> <new_user> <reason>
	if (matchCmd(msg, 'sub', 'mv')) {
		if (!msg.args[2] || !msg.args[3] || !msg.args[4] || !msg.args[5]) {
			return respond.usage(msg, '##sub mv', '<tier> <bot_id/number> <new_user> <reason>');
		}
		if (!['1', '2'].includes(msg.args[2])) return respond.error(msg, 'Invalid tier');
		const user = await bot.getUser(msg.args[4]);
		if (!user) return respond.error(msg, 'User not found');
		let sub =
			msg.args[2] === '1'
				? await database.prime.findUnique({ where: { id: msg.args[3] } })
				: await database.premium.findFirst({
					where: premiumRefFilter(msg.args[3]),
				});

		if (sub) {
			if (sub.n <= 2) return respond.error(msg, 'Cannot modify this bot.');

			createWaitingEntry(msg.author.id, { type: 'transfer', tier: parseInt(msg.args[2]), bot: msg.args[3], owner: user.id, reason: msg.args[5] });
			return msg.reply(
				`**Tier:** ${msg.args[2]}\n` +
				(!isPendingBotid(sub.botid) ? `**BOT:** <@!${sub.botid}> (${sub.name}#${sub.discriminator})\n` : `**ID:** ${sub.id}\n`) +
				`**ENDS:** ${moment(sub.end).format('YYYY/MM/DD')}\n` +
				`**OLD OWNER:** <@${sub.user || sub.billing}> (${sub.user || sub.billing})\n` +
				`**NEW OWNER:** ${user.username} (${user.id})\n\n` +
				`**To confirm type (y), to cancel type anything else.**`
			);
		} else {
			return respond.error(msg, 'Bot not found with that ID/number.');
		}
	}

	// ##mem mv <from_user> <to_user>
	if (matchCmd(msg, 'mem', 'mv')) {
		const tiers = {
			1001: "Silver",
			1002: "Gold",
			1003: "Diamond"
		};
		if (!msg.args[2] || !msg.args[3]) {
			return respond.usage(msg, '##mem mv', '<from_user> <to_user>');
		}
		const fromId = validate.userId(msg.args[2]);
		const toId = validate.userId(msg.args[3]);
		if (!fromId || !toId) return respond.usage(msg, '##mem mv', '<from_user> <to_user>');
		if (fromId === toId) return respond.error(msg, 'Source and destination are the same user.');

		const user = await database.user.findUnique({ where: { id: fromId } });
		if (!user) return respond.error(msg, 'User not found');
		if (!user.membership_tier) return respond.error(msg, 'Source user has no membership to move.');

		const destination = await database.user.findUnique({ where: { id: toId }, select: { id: true } });
		if (!destination) return respond.error(msg, 'Destination user not found in database.');

		createWaitingEntry(msg.author.id, { type: "membership", movedUser: user, user: toId });
		return msg.reply(
			`**Membership Tier:** ${tiers[user.membership_tier]}\n\n` +
			`**Ends:** ${moment(user.membership_end).format("YYYY/MM/DD")}\n` +
			`**User:** <@!${msg.args[2]}> => <@${msg.args[3]}>\n\n` +
			`**To confirm type (y), to cancel type anything else.**`
		);
	}

	// ##mem del <user_id>
	if (matchCmd(msg, 'mem', 'del')) {
		if (!msg.args[2]) {
			return respond.usage(msg, '##mem del', '<user_id>');
		}
		// A non-numeric argument makes validate.userId return null, which reaches Prisma as
		// `where: { id: null }` — a validation error rather than a miss, and therefore silence.
		let id = validate.userId(msg.args[2]);
		if (!id) return respond.usage(msg, '##mem del', '<user_id>');
		const user = await database.user.findUnique({ where: { id } });
		if (!user) return respond.error(msg, 'User not found');
		if (!user.membership_tier) return respond.error(msg, 'User has no membership to delete.');
		createWaitingEntry(msg.author.id, { type: "delete_membership", user: id });
		return msg.reply(
			`⚠️ **DELETE MEMBERSHIP** for <@${id}>\n\n` +
			`**To confirm type (y), to cancel type anything else.**`
		);
	}

	// ##error (testing - internal)
	if (msg.args[0] === '##error') {
		throw Error('Test error triggered');
	}

	return false;
};

// ============================================================================
// SECTION 10: Main Handler Export
// ============================================================================
module.exports = async (__, msg, result) => {
	if (!msg.channel.guild) return; // skip non-guild messages

	// Developer Commands (highest priority)
	if (permissions.isDeveloper(msg.author.id)) {
		const handled = await handleDeveloperCommands(__, msg, result);
		if (handled) return;
	}

	// Super Admin Commands
	if (permissions.isSuperAdmin(msg.author.id)) {
		const handled = await handleSuperAdminCommands(__, msg, result);
		if (handled) return;
	}

	// Admin Commands
	if (permissions.isAdmin(msg.author.id)) {
		// Handle pending confirmations with TTL-aware getter
		const myWaiting = getWaitingEntry(msg.author.id);
		if (myWaiting) {
			delete waiting[msg.author.id];
			if (msg.content === 'y') {
				return handleConfirmation(msg, myWaiting);
			}
			return msg.reply('**Cancelled**');
		}

		await handleAdminCommands(__, msg, result);
	}
};

// ============================================================================
// SECTION 11: Refund Handler Export
// ============================================================================
module.exports.refund = async (interaction, id) => {
	if (!permissions.isSuperAdmin(interaction.member.id)) return;

	if (id === "refund_no") {
		return interaction.message.edit({ content: "❌ Refund cancelled", components: [], embeds: [] });
	}

	const invoiceId = id.split(":")[1];

	await interaction.deferUpdate();
	// refund
	try {
		const payload = {
			"invoiceId": invoiceId,
			"adminId": interaction.member.id,
			"endNow": id.startsWith("refund_yes_end")
		};

		const { data } = await axios.post(`${config.API_URL}/stripe/refund`, payload, {
			headers: {
				"x-api-token": config.BOT_API_TOKEN
			}
		});


		// Handle PayPal refund response
		if (data.provider === 'paypal') {
			return interaction.message.edit({
				content: `⚠️ **PayPal Subscription Revoked**\n\nSubscription \`${data.subscription_id}\` has been revoked in the database.\n\n**IMPORTANT:** You must process the actual refund manually in the PayPal dashboard.`,
				components: [],
				embeds: []
			});
		}

		// Handle Stripe refund response
		const amount = data.amount ? (data.amount / 100).toFixed(2) : 'unknown';
		const currency = data.currency?.toUpperCase() || 'USD';
		return interaction.message.edit({
			content: `✅ Refund of ${amount} ${currency} has been processed. It should take 5-10 business days to arrive to the customer.`,
			components: [],
			embeds: []
		});
	} catch (error) {
		logger.error(`error while refunding ${error}`);
		return interaction.message.edit({
			content: `❌ Error refunding: ${error.response?.data?.status || error.message}`,
			components: [],
			embeds: []
		});
	}
};

// ============================================================================
// SECTION 12: Token Audit Handler Export
// ============================================================================
module.exports.tokenAudit = async (interaction, customId) => {
	// Only the developer who triggered the audit can press buttons
	if (!permissions.isDeveloper(interaction.member.id)) return;

	const parts = customId.split(':');
	const action = parts[1];       // "delete" or "cancel"
	const executorId = parts[2];   // original command user

	if (interaction.member.id !== executorId) {
		return interaction.reply?.({ content: '❌ Only the user who ran this audit can use these buttons.', flags: 64 });
	}

	if (action === 'cancel') {
		await redis.del(`token_audit:${executorId}`);
		return interaction.message.edit({ content: '❌ Token audit cancelled.', components: [], embeds: [] });
	}

	if (action === 'delete') {
		await interaction.deferUpdate();

		try {
			const auditKey = `token_audit:${executorId}`;
			const stored = await redis.get(auditKey);
			if (!stored) {
				return interaction.message.edit({
					content: '❌ Audit data expired. Please run `##dev audit` again.',
					components: [], embeds: []
				});
			}

			const parsed = JSON.parse(stored);
			await redis.del(auditKey);

			// Backward compat: if stored value is a flat array, treat as legacy invalidTokenSlots only
			const invalidTokenSlotNumbers = Array.isArray(parsed) ? parsed : (parsed.invalidTokenSlots || []);
			const nullTokenSlotNumbers = Array.isArray(parsed) ? [] : (parsed.nullTokenSlots || []);

			// --- Re-validate invalid tokens via Discord API ---
			const stillInvalid = [];
			const nowValid = [];
			const inconclusive = [];

			if (invalidTokenSlotNumbers.length > 0) {
				const currentSlots = await database.premium.findMany({
					where: { n: { in: invalidTokenSlotNumbers } },
					select: { n: true, token: true, name: true, botid: true }
				});

				const revalidationResults = await Promise.allSettled(
					currentSlots.filter(s => s.token).map(async (slot) => {
						let plain;
						try {
							plain = decryptToken(slot.token);
						} catch (decryptErr) {
							return { slot, outcome: 'invalid', error: 'undecryptable' };
						}

						const controller = new AbortController();
						const hardTimeout = setTimeout(() => controller.abort(), 12000);
						try {
							await axios.get('https://discord.com/api/v10/users/@me', {
								headers: { Authorization: `Bot ${plain}` },
								timeout: 10000,
								signal: controller.signal
							});
							return { slot, outcome: 'valid' };
						} catch (err) {
							const httpStatus = err.response?.status;
							if (httpStatus === 401 || httpStatus === 403) {
								return { slot, outcome: 'invalid', error: httpStatus };
							}
							return { slot, outcome: 'inconclusive' };
						} finally {
							clearTimeout(hardTimeout);
						}
					})
				);

				for (const r of revalidationResults) {
					if (r.status === 'fulfilled') {
						if (r.value.outcome === 'valid') nowValid.push(r.value.slot);
						else if (r.value.outcome === 'invalid') stillInvalid.push({ ...r.value.slot, error: r.value.error });
						else inconclusive.push(r.value.slot);
					}
				}
			}

			// --- Re-check null-token rows (confirm they still have no token or empty token) ---
			const confirmedNullToken = [];
			if (nullTokenSlotNumbers.length > 0) {
				const nullCheck = await database.premium.findMany({
					where: { n: { in: nullTokenSlotNumbers } },
					select: { n: true, token: true, botid: true }
				});
				const confirmed = nullCheck.filter(s => !s.token || s.token.trim().length === 0);
				confirmedNullToken.push(...confirmed.map(s => ({ n: s.n, botid: s.botid })));
			}

			// If nothing to delete, report and exit
			if (stillInvalid.length === 0 && confirmedNullToken.length === 0) {
				let reason = '✅ All previously flagged bots are now clean. No changes needed.';
				if (inconclusive.length > 0) {
					reason = `✅ No tokens confirmed invalid. ${inconclusive.length} could not be re-checked (rate limit/timeout) and were left untouched. Run \`##dev audit\` again later.`;
				}
				if (nowValid.length > 0) {
					reason += `\nℹ️ ${nowValid.length} token(s) recovered since scan.`;
				}
				return interaction.message.edit({
					content: reason,
					components: [], embeds: []
				});
			}

			// These rows belong to customers now. A dead token means the customer rotated or reset it,
			// not that the subscription is void — so unlink the bot and let the dashboard ask for a
			// new one. Deleting here would destroy a paying subscriber's entitlement.
			const invalidNumbers = stillInvalid.map(s => s.n);
			const nullTokenNumbers = confirmedNullToken.map(s => s.n);

			// One row at a time: botid is UNIQUE and a single updateMany would write the same
			// sentinel to every matched row, violating the index.
			// One row at a time is required only in the sense that each needs its OWN sentinel — botid
			// is UNIQUE, so a single updateMany would write the same value to every row. The updates
			// are independent, so they run together rather than serially.
			await Promise.all(invalidNumbers.map(async (n) => {
				await database.premium.update({
					where: { n },
					data: { token: null, botid: newPendingBotid() }
				});
				await setTokenStatus(n, 'invalid');
			}));

			await Promise.all(nullTokenNumbers.map(async (n) => {
				await database.premium.update({
					where: { n },
					data: { botid: newPendingBotid() }
				});
				await setTokenStatus(n, 'pending_token');
			}));

			// Only rows with no entitlement and no subscription left to protect are removed outright.
			const removed = await database.premium.deleteMany({
				where: {
					n: { in: [...invalidNumbers, ...nullTokenNumbers].filter(n => n > 2) },
					end: null,
					billing: null,
					billing2: null,
					sub_id: null,
					paypal_sub_id: null
				}
			});

			// Log invalid token unlinks
			for (const slot of stillInvalid) {
				await logStructured('PREMIUM_LOGS', {
					action: 'MODIFY',
					category: 'Token Audit',
					executor: { id: interaction.member.id, username: interaction.member.username },
					target: { id: String(slot.n), type: 'bot' },
					details: {
						'Bot ID': slot.botid,
						'Bot Name': slot.name || 'N/A',
						'HTTP Status': String(slot.error),
					},
					reason: 'Invalid token — bot unlinked by ##dev audit'
				});
			}

			// Log null-token row unlinks
			for (const slot of confirmedNullToken) {
				await logStructured('PREMIUM_LOGS', {
					action: 'MODIFY',
					category: 'Token Audit',
					executor: { id: interaction.member.id, username: interaction.member.username },
					target: { id: String(slot.n), type: 'bot' },
					details: {
						'Bot ID': slot.botid || 'N/A',
					},
					reason: 'Null token — bot unlinked by ##dev audit'
				});
			}

			// Build summary with separate counts for each type
			const summaryParts = [];
			if (stillInvalid.length > 0) {
				summaryParts.push(`**${stillInvalid.length}** invalid token row(s): ${invalidNumbers.map(n => `#${n}`).join(', ')}`);
			}
			if (confirmedNullToken.length > 0) {
				summaryParts.push(`**${confirmedNullToken.length}** null-token row(s): ${nullTokenNumbers.map(n => `#${n}`).join(', ')}`);
			}
			let summary = `✅ Unlinked ${summaryParts.join(' and ')}`;
			if (removed.count > 0) {
				summary += `\n🗑️ ${removed.count} orphaned row(s) with no entitlement were removed.`;
			}
			if (nowValid.length > 0) {
				summary += `\nℹ️ ${nowValid.length} token(s) recovered since scan and were left untouched.`;
			}
			if (inconclusive.length > 0) {
				summary += `\n⚠️ ${inconclusive.length} token(s) could not be re-checked (rate limit/timeout) and were left untouched.`;
			}

			return interaction.message.edit({
				content: summary,
				components: [],
				embeds: []
			});
		} catch (err) {
			logger.error(`[token audit] Delete failed: ${err.stack || err}`);
			return interaction.message.edit({
				content: `❌ Delete failed: ${err.message || 'Unknown error'}`,
				components: [],
				embeds: []
			}).catch(() => { });
		}
	}
};
