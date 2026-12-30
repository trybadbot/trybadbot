const rany = require("randomcolor");
const moment = require("moment");
const getTargetMember = require('../../assets/get_target_member');
const checkAllow = require('../../assets/command_allow');
const AutoDelete = require('../../assets/auto_delete');
const bot = require("../../base/bot");
const { database } = require("../../base/prisma");
const { redis } = require("../../base/redis");

module.exports = async (__,msg,result) => {

	if (checkAllow(msg, result,undefined,"user",undefined,"utility") === true) {
		let member;
		if (msg.args[1]) {
			member = await getTargetMember(bot, msg, true);
			if(!member) return msg.embedMessage(__(`cant_find_member_search_term`,msg.author.username,msg.args[1])).then(newMsg => {
				AutoDelete.register(msg,newMsg,result.commands['user']);
			});
		} else {
			member = msg.member;
		}
		let colora = rany.randomColor({
			luminosity: 'bright'
		});
		let embed = {};
		embed.author = { // Author property
			name: member.nick,
			icon_url: member.avatarURL
		};
		embed.color = parseInt(colora.replace("#","0x")), // Color, either in hex (show), or a base-10 integer
		embed.thumbnail = {
			"url": member.avatarURL
		};
		embed.fields = [ // Array of field objects
			{
				name: `${__("Joined Discord")} :`, // Field title
				value: "**<t:"+moment(member.createdAt).unix()+":R>**",
				inline: true // Whether you want multiple fields in same line
			},
			{
				name: `${__("Joined Server")} :`, // Field title
				value: "**<t:"+moment(member.joinedAt).unix()+":R>**",
				inline: true
			}];
		embed.footer = {
			icon_url : member.avatarURL,
			text : 	member.username
		};


		if(global.botnumber >= 2) {
			let inviteCount = (await redis.zscore(`members_invites_${member.guild.id}`, member.id)) || 0;
			const invite = await database.invites_Uses.findFirst({
			where: {
				guild: member.guild.id,
				member: member.id
			},
			orderBy: {
				created: 'desc',
			  }
			});
			if (inviteCount) {
				if(global.botnumber > 1){
					if(inviteCount) {
						embed.fields.push({
							name: `${__("Invites")} :`,
							value: ` ** ${inviteCount} **`,
							inline: true
						});
					}
					if(invite?.inviter) {
						embed.fields.push({
							name: `${__("Invited By")} :`, // Field title
							value: " ** <@"+invite.inviter+"> **",
							inline: true
						});
					}
				}
			}
		}

		msg.reply({embed: embed}).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['user']);
		}).catch((err) => console.warn(err));





	}
};
