//const tg = require('../../base/telegram');
const bot = require('../../base/bot');
const { Logger } = require('@ayanaware/logger');
const redis = require('../../base/redis').redis;

const logger = Logger.get();

module.exports = async (message, id) => {
	if(global.botnumber === 2) logger.debug(message);
	if(process.env.DEV || message.includes("WS close")) logger.info(message);
	if(global.botnumber == 0) return;
	if(!id) id = 0;
	if(message.includes("Duplicate presence update")) return;
	if(message.includes("Global 429")) {
		tg.sendMessage(-237544077, "Bot "+global.botnumber+" ("+bot.options.ws.localAddress+") - Shard -\n"+message);
		logger.error(message);
		if(message.includes("Global")) {
			let parser = JSON.parse(message.match(/{([^}]+)}/g)[0]);
			if(parser.retry_after && global.botnumber === 1) {
				//tg.sendMessage(-237544077, parser.retry_after);
				redis.publish('global_ratelimit', JSON.stringify({cluster: process.env.NODE_APP_INSTANCE, retry_after: parseInt(parser.retry_after)}));
			}
		}
	}
	if(message.includes(" UNAUTHORIZED ") && global.botnumber > 1) {
		await tg.sendMessage(-237544077, "Bot "+global.botnumber+" got banned - Shard -\n"+message);
		console.error("bot got banned",message);
		let sys = require('sys');
		let exec = require('child_process').exec;
		exec("pm2 stop premium"+global.botnumber, function (error, stdout, stderr) {
			logger.info('stdout: ' + stdout);
			logger.error('stderr: ' + stderr);
			if (error !== null) {
				logger.error('exec error: ' + error);
			}
		});

	}
};
