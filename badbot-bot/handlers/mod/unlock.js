const checkAllow = require('../../assets/command_allow');
const AutoDelete = require('../../assets/auto_delete');

module.exports = async function(__,msg,result) {
	if (checkAllow(msg, result, "manageChannels","unlock",result.moderation.roles, "mod") === true) {
		if(!msg.channel.guild.me.permissions.has("manageGuild")) return msg.reply(__("lock_must_has_manage_channels")).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['unlock']);
		});
		let lockChannels = [msg.channel.type === 11 ? msg.channel.parentID : msg.channel.id];
		if(msg.channelMentions.length > 0) lockChannels = msg.channelMentions;

		lockChannels.forEach(ch => {
			const getChannel = msg.channel.guild.channels.get(ch);
			if (!getChannel) return msg.reply(':x: channel not found.')
			let perm = msg.channel.guild.channels.get(ch).permissionOverwrites.get(msg.channel.guild.id);
			if(!perm) perm = {allow: 0n, deny: 0n};
			msg.channel.guild.channels.get(ch).editPermission(msg.channel.guild.id, perm.allow & ~377957124096n, perm.deny & ~377957124096n, "role", `#unlock command by ${msg.author.username}`);
		});

		msg.reply(__(`channel_has_been_unlocked`,lockChannels.map(ch => msg.channel.guild.channels.get(ch).mention).join(", "))).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['unlock']);
		});
	}

};
