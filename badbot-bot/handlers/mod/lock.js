const checkAllow = require('../../assets/command_allow');
const AutoDelete = require('../../assets/auto_delete');

module.exports = async function(__,msg,result) {
	if (checkAllow(msg, result, "manageChannels","lock",result.moderation.roles, "mod") === true) {
		if(!msg.channel.guild.me.permissions.has("manageGuild")) return msg.reply(__("lock_must_has_manage_channels")).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['lock']);
		});
		let lockChannels = [msg.channel.type === 11 ? msg.channel.parentID : msg.channel.id];
		if(msg.channelMentions.length > 0) lockChannels = msg.channelMentions;

		let reasonSpliter = msg.args;
		reasonSpliter.shift();

		const reason = msg.channelMentions.length > 0 ? msg.args.slice(msg.channelMentions.length + 1).join(' ').trim() : reasonSpliter.join(" ");
		const notLocked = [];
		const locked = [];

		lockChannels.forEach(ch => {
			const getChannel = msg.channel.guild.channels.get(ch);
			if (!getChannel) return msg.reply(':x: channel not found.')
			let perm = msg.channel.guild.channels.get(ch).permissionOverwrites.get(msg.channel.guild.id);
			if(!perm) perm = {allow: 0n, deny: 0n};
			if ((perm.deny & 309237647360n) === 309237647360n) return locked.push(ch);
			return notLocked.push(ch);
		});

		if (notLocked.length) {
			notLocked.forEach(ch => {
				const getChannel = msg.channel.guild.channels.get(ch);
				if (!getChannel) return msg.reply(':x: channel not found.')
				let perm = msg.channel.guild.channels.get(ch).permissionOverwrites.get(msg.channel.guild.id);
				if (!perm) perm = {allow: 0n, deny: 0n};
				msg.channel.guild.channels.get(ch).editPermission(msg.channel.guild.id, perm.allow & ~377957124096n, perm.deny | 377957124096n, "role", reason);
			})

			return msg.reply({
				content: __(`channel_has_been_locked`, notLocked.map(ch => msg.channel.guild.channels.get(ch).mention).join(", ")) + (reason ?  `\n Reason: **${reason || __("credits_no_reason")}**` : ``)
			}).then(newMsg => {
				AutoDelete.register(msg, newMsg, result.commands['lock']);
			})
		}

		if (locked.length) {
			return msg.reply({
				content: __("lock_already_locked", locked.map(ch => msg.channel.guild.channels.get(ch).mention).join(", "))
			}).then(newMsg => {
				AutoDelete.register(msg, newMsg, result.commands['lock']);
			})
		}

		const fields = [];
		if (reason) fields.push({ name: "Reason:", value: reason || __("credits_no_reason") })

		// ignore channel that's has sent in command.
		if (!lockChannels.filter(r => r.id !== msg.channel.id).includes(msg.channel.id)) {
			lockChannels.forEach((ch) => {
				const channel = msg.channel.guild.channels.get(ch);
				if (!channel) return;

				channel.createMessage({
					embeds: [{
						description: __("channel_has_been_locked", lockChannels.map(ch => msg.channel.guild.channels.get(ch).mention).join(", ")),
						color: 0x70f20c,
						fields,
						timestamp: new Date().toISOString(),
						footer: { text: msg.channel.guild.name, icon_url: msg.channel.guild.iconURL }
					}]
				})
			})
		}
	}

};
