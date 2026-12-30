const bot = require("../../base/bot");
const cache = require("../../base/cache");
const limiter = require('../../base/limiter');
const { canGive } = require('../../assets/functions');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

async function tryAddRole(member, role, attempt = 1) {
	if (!member || !member.guild) return;
	if (!canGive(role)) return;

	try {
		await limiter.roleChange
			.key(member.guild.id)
			.schedule({ expiration: 120 * 1000 }, async () => {
				await member.addRole(role.id, "AutoRole");
			});

		logger.info(`✅ AutoRole success | MEMBER: ${member.id} | ROLE: ${role.id}`);
	} catch (err) {
		logger.warn(`⚠️ AutoRole failed (Attempt ${attempt}) | MEMBER: ${member.id} | ROLE: ${role.id} | ERROR: ${err.message}`);

		if (attempt < 3) {
			logger.info(`↩️ Retrying in 10s for MEMBER: ${member.id} | ROLE: ${role.id}`);
			await new Promise(res => setTimeout(res, 10_000))
			return tryAddRole(member, role, attempt + 1);
		}

		logger.error(`❌ AutoRole permanently failed | MEMBER: ${member.id} | ROLE: ${role.id} | GUILD: ${member.guild.id}`);
		logger.error(err);
	}
}

module.exports = async (guild, member, result) => {
	if (result.modules.autoroles || typeof result.modules.autoroles === "undefined") {
		if (!result.autoroles) return;

		let autoArray = result.autoroles.roles;
		const botsArray = result.autoroles.bots_roles;

		// if user is bot
		if (member.user.bot) {
			if (!botsArray || botsArray.length < 1) return;

			const botsRoles = guild.roles.filter(r => r && botsArray.includes(r.id) && canGive(r));
			for (const role of botsRoles) {
				if (!guild.members.has(member.id)) continue;
				cache.roleChanges.set(`${member.id}-${role.id}`, { user: bot.user.id, reason: "AutoRole" });
				await tryAddRole(member, role);
			}
			return;
		}

		// For normal users
		if (!autoArray || autoArray.length < 1) return;
		if (!guild.me.permissions.has("manageRoles")) return;

		const roles = guild.roles.filter(r => r && autoArray.includes(r.id) && canGive(r));
		for (const role of roles) {
			if (!guild.members.has(member.id)) continue;
			cache.roleChanges.set(`${member.id}-${role.id}`, { user: bot.user.id, reason: "AutoRole" });
			await tryAddRole(member, role);
		}
	}
};
