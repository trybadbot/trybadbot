const checkAllow = require("../../assets/command_allow");
const { resetLimits } = require('../modules/protection');
const bot = require('../../base/bot');
const {redis} = require('../../base/redis');
const waiting = {};
const AutoDelete = require('../../assets/auto_delete');

module.exports = {
	newMsg: async (msg,result,__) => {
		if (checkAllow(msg, result,"administrator","reset") !== true) return;

			if(msg.args[1] && msg.args[2]) {
				if(msg.args[1] === "limits") {
					if(global.botnumber === 1) return msg.reply(":x: Premium Only!").then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands["reset"]);
					});
					if(msg.channel.guild.ownerID !== msg.author.id) return msg.reply(":x: Owner Only!").then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands["reset"]);
					});
					let member = await msg.channel.guild.getMember(msg.args[2]);
					if(member && !member.user.bot) {
						resetLimits(msg.channel.guild,member.id);
						msg.addReaction("✅").catch(err => {
							msg.reply("✅");
						});
					}
					return;
				} else if (msg.args[1] === "text" || msg.args[1] === "voice" || msg.args[1] === "inv" || msg.args[1] === "invites") {
					let newMsg;
					let type = msg.args[1] === "inv" ? "invites": msg.args[1];
					if(msg.args[2] === "all" || msg.args[2] === msg.channel.guild.id) {
						newMsg = await msg.reply({
							content: __(`reset_confirm_${type}`),
							components: [
								{
									type: 1,
									components: [
										{
											type: 2,
											style: 3,
											label: __("confirm"),
											custom_id: 'reset_confirm'
										},
										{
											type: 2,
											style: 2,
											label: __("reason_cancel"),
											custom_id: 'reset_cancel'
										}
									]
								}
							]
						});
						waiting[msg.author.id+msg.channel.id] = {msg: newMsg,type, member: "all"};

					} else if (msg.args[2]) {
						let user = await bot.getUser(msg.args[2]);
						if (user.bot) return msg.reply({ content: __("cant_bots"), flags: 64 })
						if(user) {
							newMsg = await msg.reply({
								content: __(`reset_confirm_member`,user.username),
								components: [
									{
										type: 1,
										components: [
											{
												type: 2,
												style: 3,
												label: __("confirm"),
												custom_id: 'reset_confirm'
											},
											{
												type: 2,
												style: 2,
												label: __("reason_cancel"),
												custom_id: 'reset_cancel'
											}
										]
									}
								]
							});
							waiting[msg.author.id+msg.channel.id] = { msg: newMsg,type, member: user.id };

						}
					}
					if(waiting[msg.author.id+msg.channel.id]) {
						setTimeout(function () {
							if (waiting[msg.author.id + msg.channel.id]) {
								waiting[msg.author.id + msg.channel.id].msg.delete();
								delete waiting[msg.author.id + msg.channel.id];
							}
						}, 120000);
						return;
					}
				}
			}
			// need to edit

			return require('../utility/help')(msg,result,__,"reset");
	},
};

module.exports.confirm = async (__, interaction, member, channel_id, data, result) => {
	if (waiting[member.id + channel_id]) {
		let awaited = waiting[member.id + channel_id];
		delete waiting[member.id + channel_id];

		if (data.custom_id === 'reset_cancel') {
			awaited.msg.delete();
			return;
		}

		if (data.custom_id === 'reset_confirm') {
			const type = awaited.type;
			// Build Redis key prefix correctly
			const keyPrefix = type === "invites" 
				? `members_invites` 
				: `members_${type}_xp`;
			
			 if (awaited.member === 'all') {
				redis.del(`${keyPrefix}_${interaction.member.guild.id}`);
				redis.del(`${keyPrefix}_day_${interaction.member.guild.id}`);
				redis.del(`${keyPrefix}_week_${interaction.member.guild.id}`);
				redis.del(`${keyPrefix}_month_${interaction.member.guild.id}`);
				awaited.msg.edit({
					content: __("reset_point_done_description"),
					components: []
				}).then((newMsg) => {
					AutoDelete.register(awaited.msg, newMsg, result.commands["reset"]);
				})
			} else if (['text', 'voice', "invites"].includes(type)) {
				redis.zrem(`${keyPrefix}_${member.guild.id}`, awaited.member);
				redis.zrem(`${keyPrefix}_day_${member.guild.id}`, awaited.member);
				redis.zrem(`${keyPrefix}_week_${member.guild.id}`, awaited.member);
				redis.zrem(`${keyPrefix}_month_${member.guild.id}`, awaited.member);
				awaited.msg.edit({
					content: __("reset_point_done_description"),
					components: []
				}).then((newMsg) => {
					AutoDelete.register(awaited.msg, newMsg, result.commands["reset"]);
				})
			}
		}
	}
}