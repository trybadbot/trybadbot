const knownAliases = require('../../assets/known_aliases');
const bot = require('../../base/bot');
const disableSpams = require('../../assets/spam_protection');
const AutoDelete = require('../../assets/auto_delete');
const {ex} = require('../../assets/locale_bot');
module.exports = async(msg,result,__, mainCommand) => {
	if(global.botnumber === 959 && msg.channel.guild.id === "729371524720754699") return;
	if(mainCommand || msg.data?.name === `help` || msg.args?.[0] === `${msg.prefix}help` || (msg.all_args === "help" && !msg.channel.guild) || (msg.content?.split(" ")[0].includes(bot.user.id) && msg.args?.[1] === "help")) {
		let command = mainCommand || msg.args?.[1] || msg.data?.options?.find(o => o.name === 'command')?.value;
		if(!msg.data && disableSpams(msg.member.id+"help",10,msg,__,result)) return;
		if(command && command !== "help") {

			if(__(`${command}_description`) !== `${command}_description`) {
				command = command;
			} else if (knownAliases.some(g => [...g.aliases,...g.arabic_aliases].includes(command))) {
				command = knownAliases.find(g => [...g.aliases,...g.arabic_aliases].includes(command)).command;
			} else {
				let commands = Object.keys(result.commands).map(key => ({key,...result.commands[key]}));
				let gc = commands.find(c => c?.aliases?.includes(command));
				command = gc?.key || undefined;
			}
			
			if(!command) return msg.reply({content: __(":rolling_eyes: - **I can't find this command.**"), flags: 64}).catch((err) => console.warn(err));
			
			let aliases = [];
			if(knownAliases.some(k => k.command === command && (k.aliases.length > 0 || (result.language === "ar" && k.arabic_aliases.length > 0)) )) {
				aliases= [...aliases,...knownAliases.find(g => g.command === command).aliases.map(ali => `${msg.prefix || "#"}${ali}`),...(result.language === "ar" ? knownAliases.find(g => g.command === command).arabic_aliases.map(ali => `${msg.prefix || "#"}${ali}`) : [])];
			}
			if(result.commands?.[command]?.aliases?.length) {
				aliases = [...aliases,...result.commands[command].aliases];
			}
			msg.reply({
				content : "",
				embed : {
					"title": `**Command: ${command}**`,
					"description": __(`${command}_description`),
					fields : [...(aliases.length > 0 ? [
						{name: `**${__("aliases")}**`,
							value: aliases.join(", ")
						}
					] : [] ),
					{name: `**${__("usage")}**`,
						value: ex(`usage_${command}`,`/${command}`)
					},...( __(`usage_${command}`).trim() !== __(`examples_${command}`).trim() ?  [{name: `**${__("examples")}**`,
						value: ex(`examples_${command}`,`/${command}`, msg.member.mention, bot.user.mention)
					}] : [])

					]
				},
				flags: 64
			}).then(newMsg => {
				AutoDelete.register(msg,newMsg,result.commands[mainCommand ? mainCommand : "help"]);
			}).catch((err) => console.warn(err));
			return;
		}

		let message = {
			content : `${msg.channel.guild ? `**${msg.channel.guild.name}** prefix is \`/\` \n` : ""}Commands list at <https://probot.io/commands>\nDashboard at <https://probot.io/>\nLooking for support? https://discord.gg/probot`,
			components: [
				{
					type: 1,
					components: [
						{
							type: 2,
							label: 'Add to your server',
							style: 5,
							url: 'https://probot.io/invite'
						},
						{
							type: 2,
							label: 'BadBot Dashboard',
							style: 5,
							url: 'https://probot.io/'
						}
					]
				}
			],
			flags: 64
		};
		
		if(msg.data) return msg.reply(message).catch((err) => console.warn(err));

		let DM = await msg.author.getDMChannel();
		DM.createMessage(message).then(() => {
			msg.addReaction("✅");
		}).catch(() => {
			msg.addReaction("❌");
		});
	}
};
