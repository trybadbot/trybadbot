const Roll = require('roll'),
	roll = new Roll();
const checkAllow = require('../../assets/command_allow');
const AutoDelete = require('../../assets/auto_delete');
const disableSpams = require('../../assets/spam_protection');
module.exports = async (msg,result,__) => {

	if (checkAllow(msg, result,undefined,"roll",undefined,"utility") === true) {
		if(disableSpams(msg.author.id+"roll",5,msg,__,result)) return;
		// SPAM DETECTOR
		let toDice = result.commands['roll'] && result.commands['roll'].roll_dice ? result.commands['roll'].roll_dice : 100;
		if(msg.args[1]) toDice = msg.args[1];
		let dice;
		try {
			dice = roll.roll(!isNaN(toDice) ? `d${toDice}` : toDice);
		} catch(err) {
			return msg.embedMessage( `:rolling_eyes: - ${err.message.replace("node-roll","#roll")}`);
		}
		return msg.reply(dice.result).then(newMsg => {
			AutoDelete.register(msg,newMsg,result.commands['roll']);
		}).catch((err) => console.warn(err));
		// END PROFILE

	}
};

