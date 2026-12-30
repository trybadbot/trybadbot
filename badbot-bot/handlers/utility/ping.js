const checkAllow = require('../../assets/command_allow');
const disableSpams = require('../../assets/spam_protection');
const AutoDelete = require('../../assets/auto_delete');
const { respond } = require('../events/rawWS');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

module.exports = async (msg, result, __, timeBeforeData) => {
	if (checkAllow(msg, result,undefined,"ping",undefined,"utility") === true) {
		if(disableSpams(msg.member.id+"ping",60,msg,__,result)) return;

		let timeNow = new Date().getTime();

		msg.reply('pong! :ping_pong:')
			.then(newMsg => {
				let newMsgTime = new Date().getTime();
				msg.editOriginalMessage({content:"",embeds:[{
					color: 8387074,
					timestamp: new Date().toISOString(),
					title: 'pong! :ping_pong:',
					description: `:hourglass: **Time:** ${newMsgTime - timeNow} ms\n:sparkles: **Micro:** ${timeNow - timeBeforeData} ms\n:stopwatch: **WS:** ${msg.channel.guild.shard.latency} ms`,
					footer: {
						text: `C${global.clusterID || 0}SH${msg.channel.guild.shard.id}`
					}
				}]
				})
					.then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands['ping']);
					})
					.catch((err) => console.warn(err));
			}).catch(err => logger.error(err));
	}
};
