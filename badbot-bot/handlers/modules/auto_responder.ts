import Logger from '@ayanaware/logger';
import { redis } from '../../base/redis';
import { GuildResult, AutoResponseResponse } from './../../types/guild_result';
import config from '../../base/config';
const _ = require("lodash");
const fetch = require("node-fetch");
const isImageUrl = require("is-image-url");
const fileType = require("file-type");

const logger = Logger.get();

const checkAllowAutoResponder = (msg: any, settings: AutoResponseResponse) => {
	settings = {
		enabledRoles: [],
		disabledRoles: [],
		disabledChannels: [],
		enabledChannels: [],
		...settings,
	};
	let command = settings.trigger.toLowerCase().trim();

	if (settings.disabledChannels?.length && settings.disabledChannels.includes(msg.channel.id)) {
		logger.info(`[AutoResponder] [${command}] CHANNEL DISABLED`);
		return false;
	}

	if (settings.enabledChannels?.length && !settings.enabledChannels.includes(msg.channel.id)) {
		logger.info(`[AutoResponder] [${command}] CHANNEL NOT ENABLED`);
		return false;
	}

	if (msg.author.id === msg.channel.guild.ownerID) {
		logger.info(`[AutoResponder] [${command}] OWNER SKIPING`);
		return true;
	}

	if (msg.member.permissions && msg.member.permissions.has("administrator")) {
		logger.info(`[AutoResponder] [${command}] Administrator  SKIPING`);
		return true;
	}

	if (settings.disabledRoles?.length && settings.disabledRoles.some((r) => msg.member.roles.includes(r))) {
		logger.info(`[AutoResponder] [${command}] ROLE DISABLED`);
		return false;
	}

	if (settings.enabledRoles?.length && settings.enabledRoles.some((r) => msg.member.roles.includes(r))) {
		logger.info(`[AutoResponder] [${command}] ENABLED ROLE SKIPPING`);
		return true;
	}

	if (!settings.enabledRoles?.length) {
		//logger.info(`[AutoResponder] [${command}] EVERYONE COMMAND`);
		return true;
	}

	return false;
};

export default async function AutoResponderModule(msg: any, result: GuildResult){
	if (!result.modules.auto_responder && typeof result.modules.auto_responder != "undefined") return;
	if (!result.responses) return;
	const perms = msg.channel.guild.channels.get(msg.channel.parentID || msg.channel.id)?.permissionsOf(msg.channel.client.user.id);
	// If no perms in this channel, why even do all the db fetching
	if (!perms?.has("sendMessages")) return;

	const content = msg.cleanContent
		.replace(/@\u200bhere/g, "@here")
		.replace(/@\u200beveryone/g, "@everyone")
		.toLowerCase()
		.trim();
	
	const value = result.responses.find((value) => {
		if (!value || typeof value.trigger === "undefined") return false;
		if (value.disabled) return false;
		if (!_.isPlainObject(value)) return false;
		if (!value.response) return false;

		const trigger = String(value.trigger).toLowerCase().trim();
		return value.wildcard ? content.includes(trigger) : trigger === content;
	});

	if (!value || !checkAllowAutoResponder(msg, value)) return;

	let filejson;
	let response = value.response.filter(g => g)[Math.floor(Math.random() * value.response.filter(g => g).length)]
		.replace(/\[user\]/g, msg.member.mention)
		.replace(/\[userName\]/g, msg.member.username)
		.replace(/\[server\]/g, msg.member.guild.name)
		.replace(/\[memberCount\]/g, msg.member.guild.memberCount);

	if (response.includes("[invites]")) {
		if (global.botnumber === 1) {
			response = response.replace(/\[invites\]/g, "Premium Only feature");
		} else {
			response = response.replace(/\[invites\]/g, (await redis.zscore(`members_invites_${msg.channel.guild.id}`, msg.author.id) || "0"));
		}
	}

	let theArray = response.trim().split(/\s+/);
	if (isImageUrl(theArray[theArray.length - 1])) {
		let imageBuff;
		try {
			let imageUrl = theArray[theArray.length - 1];

			// proxy unsafe images
			if (!["https://media.discordapp.net/", "https://cdn.discordapp.com", "https://probot.media/", "https://cdn.probot.io/" ].some(link => imageUrl.startsWith(link))) {
				imageUrl = `${config.HTTP_PROXY}?url=${encodeURIComponent(imageUrl)}`;
			}

			imageBuff = await fetch(imageUrl).then((r: any) => r.buffer());
		} catch (err) {
			return console.error("auto_responder request error", err);
		}
		let bgType = fileType(imageBuff);
		if (bgType && bgType.mime.startsWith("image")) {
			response = response.replace(theArray[theArray.length - 1], "");
			filejson = { file: imageBuff, name: `${msg.author.id}.${bgType.ext}` };
		}
	}
	if (filejson && !perms.has("attachFiles")) return;
	return msg.channel
		.createMessage({ 
			content: response, 
			allowedMentions: { everyone: true, roles: true, users: true, repliedUser: value.ping_the_author },
			messageReference: value.send_as_reply ? {
				messageID: msg.id,
				failIfNotExists: false
			} : undefined
		}, filejson)
		.catch(() => undefined);
};
