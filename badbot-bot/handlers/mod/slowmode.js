const checkAllow = require('../../assets/command_allow');
const moment = require('moment');
const humanizeDuration = require('humanize-duration');
const AutoDelete = require('../../assets/auto_delete');
const { Logger } = require('@ayanaware/logger');

const logger = Logger.get();

module.exports = async function(msg,result,__) {
	if (checkAllow(msg, result, {channel: true, permission: "manageChannels"}, "slowmode", result.moderation.roles, "mod") === true) {

		if(msg.args[1]) {
			let time_number = msg.args[1].replace(/\D/g,'');
			let time_string = msg.args[1].replace(/[^a-zA-Z]+/g, '');

			let seconds = undefined;

			if(time_number && time_string) {
				if(time_string === "s") seconds = parseInt(time_number);
				if(time_string === "m") seconds = parseInt(time_number) * 60;
				if(time_string === "h") seconds = parseInt(time_number) * 3600;
				if(time_string === "d") seconds = parseInt(time_number) * 3600 * 24;
				if(time_string === "mo") seconds = parseInt(time_number) * 3600 * 24 * 30;
				if(time_string === "y") seconds = parseInt(time_number) * 3600 * 24 * 30 * 12;
			} else if (time_number && !time_string) {
				seconds = parseInt(time_number);
			} else if(time_string && time_string.toLowerCase()) {
				seconds = 0;
			}

			if(seconds !== undefined) {

				if(seconds > 21600) return msg.reply({
					content: `:x: `+__("slowmode_should", `**${humanizeDuration(21600 * 1000)}**`),
					flags: 64
				}); 
				msg.channel.edit({rateLimitPerUser: seconds}).then(() => {
					msg.reply({
						content: seconds === 0 ? `:stopwatch: `+ __("slowmode_disabled") : `:stopwatch: `+ __("slowmode_set", `**${humanizeDuration(seconds * 1000)}**`),
					}).then((newMsg) => {
						AutoDelete.register(msg, newMsg, result.commands["slowmode"]);
					});
				}).catch((err) => {
					logger.error(err);
					msg.reply({
						content: ":x: "+ err.toString(),
						flags: 64
					});
				});
                
			} else {
				return require('../utility/help')(msg,result,__,"slowmode");
			}

		} else {
			msg.reply({
				content: `:stopwatch: `+ __("slowmode_is", `**${humanizeDuration(msg.channel.rateLimitPerUser * 1000)}**`),
				flags: 64
			});
		}
	}
};