const rp = require("request-promise-native");
const AutoDelete = require("../../assets/auto_delete");
const checkAllow = require("../../assets/command_allow");

module.exports = async (msg, result, __) => {
	if (!checkAllow(msg, result, undefined, "avatar", undefined, "utility")) return;

	let user = msg.member;
	const isServer = msg.args[1] === "server";
	const isBanner = msg.args[2] === "banner";

		if (msg.args[1] && !isServer && !isBanner) {
		user = (await msg.channel.guild.getMember(msg.args[1])) ||
			(global.botnumber > 1 ? (await msg.channel.client.getUser(msg.args[1])) : undefined);

		if (!user)
			return msg.embedMessage(__("cant_find_member", msg.author.username, msg.args[1]))
				.then(newMsg => AutoDelete.register(msg, newMsg, result.commands["avatar"]));
		}
		if (isBanner) {
		if (global.botnumber === 1) {
  		return msg.reply('❌ Banner is only available on Prime and Premium bots. https://probot.io/premium');
		}
		try {
			if (msg.args[1]) {
				user = (await msg.channel.guild.getMember(msg.args[1])) ||
					(global.botnumber > 1 ? (await msg.channel.client.getUser(msg.args[1])) : undefined);

				if (!user)
					return msg.embedMessage(__("cant_find_member", msg.author.username, msg.args[1]))
						.then(newMsg => AutoDelete.register(msg, newMsg, result.commands["avatar"]));
			} else {
				user = msg.member;
			}

			const freshUser = await msg.channel.client.getRESTUser(user.id);
			const bannerURL = freshUser.bannerURL;

			const embed = {
				title: `✨ ${freshUser.username}'s Banner`,
				url: bannerURL,
				author: {
				name: freshUser?.username || "Unknown",
				icon_url: freshUser.avatarURL,
				},
				image: { url: bannerURL },
				footer: {
				icon_url: msg.author.avatarURL,
				text: __("requested_by_embed", msg.author.username)
				}
			};

			return msg.reply({ embed })
				.then(newMsg => AutoDelete.register(msg, newMsg, result.commands["avatar"]));

		} catch (e) {
			return msg.embedMessage(__("avatar_error"))
				.then(newMsg => AutoDelete.register(msg, newMsg, result.commands["avatar"]));
		}
	}

		if (isServer) {
		const serverIcon = msg.channel.guild.iconURL;

		const embed = {
			title: __("Server Avatar"),
			url: serverIcon || undefined,
			author: {
				name: msg.channel.guild.name,
				icon_url: serverIcon || msg.author.avatarURL
			},
			footer: {
				icon_url: msg.author.avatarURL,
				text: __("requested_by_embed", msg.author.username)
			},
			...(serverIcon ? { image: { url: serverIcon } } : {})
		};

		return msg.reply({ embed })
			.then(newMsg => AutoDelete.register(msg, newMsg, result.commands["avatar"]));
	}

	const globalUser = user.user || user;
	let globalAvatar = globalUser.avatarURL;

	if (globalAvatar && !globalAvatar.includes(".gif")) {
		try {
		await rp.head(globalAvatar.replace("png", "gif"));
		globalAvatar = globalAvatar.replace("png", "gif");
		} catch {}
	}

	let guildAvatar = null;

	if (user.avatar) {
	const ext = user.avatar.startsWith("a_") ? "gif" : "png";
	guildAvatar = `https://cdn.discordapp.com/guilds/${msg.channel.guild.id}/users/${user.id}/avatars/${user.avatar}.${ext}?size=4096`;
	}

	const finalAvatar = guildAvatar || globalAvatar;
	const authorIcon = guildAvatar || globalAvatar;

	const embed = {
		title: "Avatar Link",
		url: finalAvatar,
		description: __("🌐 **Global & Server Avatar**"),
		author: {
		name: globalUser.username || "Unknown",
		icon_url: authorIcon 
		},
		thumbnail: {
		url: globalAvatar
		},
		image: {
		url: finalAvatar 
		},
		footer: {
			icon_url: msg.author.avatarURL,
			text: __("requested_by_embed", msg.author.username)
		}
	};


	msg.reply({ embed })
		.then(newMsg => AutoDelete.register(msg, newMsg, result.commands["avatar"]));
};
