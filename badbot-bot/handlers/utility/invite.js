
module.exports = async (msg) => {
	if(msg.args[0] !== msg.prefix + "invite") return;
	let message = {embed : {
		"title": "**Invite Links**",
		"description": "[Add To Your Server](https://discord.com/oauth2/authorize?client_id=282859044593598464&scope=bot+applications.commands+identify+guilds&response_type=code&permissions=2080374975)\n[BadBot Dashboard](https://probot.io)"
	},
	flags: 64};
	if(msg.interactionCommand) return msg.reply(message).catch((err) => console.warn(err));
	let DM = await msg.author.getDMChannel();
	DM.createMessage(message).then(() => {
		msg.addReaction("✅");
	}).catch(() => {
		msg.addReaction("❌");
	});


};
