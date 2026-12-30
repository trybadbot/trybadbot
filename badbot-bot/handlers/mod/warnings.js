const checkAllow = require("../../assets/command_allow");
const getTargetMember = require("../../assets/get_target_member");
const moment = require("moment");
const bot = require("../../base/bot");
const AutoDelete = require('../../assets/auto_delete');
const { database } = require("../../base/prisma");

module.exports = async (msg, result, __) => {
	if (checkAllow(msg, result, "kickMembers", "warnings", result.moderation.roles, "mod") !== true) return;

	const searchObject = { guild: msg.channel.guild.id };
	let page = 1;
	const target = await getTargetMember(bot, msg, false);
	if (target) {
		searchObject.member = target.id;
		if (msg.args[2] && !isNaN(msg.args[2])) page = parseInt(msg.args[2]).toFixed();
	} else if (msg.args[1] && !isNaN(msg.args[1])) {
		page = parseInt(msg.args[1]).toFixed();
	}
	const [count, warnings] = await Promise.all([
		database.warnings.count({ where: searchObject }),
		database.warnings.findMany({
			where: searchObject,
			// TODO: check if this is right
			orderBy: { last_modified: "desc" },
			skip: parseInt((page - 1) * 10),
			take: 10
		})
	]);

	const totalpages = Math.ceil(Number(count / 10));
	const embed = {
		title: __("Warnings_count", count, page, totalpages || 1),
		fields: warnings
			.map((warn) => ({
				name: `⏱ <t:${moment(warn.last_modified).unix()}>`,
				value: __(
					"Warnings_item",
					warn.custom_id || warn.id,
					`<@${warn.by}>`,
					!target ? __("Warnings_item_user", `<@${warn.member}>`) : "",
					warn.reason
				),
			})),
		footer: {
			icon_url: msg.author.avatarURL,
			text: __("points_requested", msg.author.username),
		},
	};

	if (parseInt(page) < totalpages) {
		embed.fields.push({
			name: `:sparkles: **${__("top_more")}**`,
			value: `/warnings ${target ? target.mention : ""} ${parseInt(page) + 1}`,
		});
	}

	msg.reply({ embed }).then((newMsg) => {
		AutoDelete.register(msg, newMsg, result.commands["warnings"]);
	});
};
