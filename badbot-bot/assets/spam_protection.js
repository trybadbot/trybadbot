const moment = require('moment');
const spams = new Map();
module.exports = (key,seconds,msg,__,result) => {
	if(spams.has(key)) {
		if(!spams.get(key).printed) {
			spams.get(key).printed = msg.interactionCommand ? !msg.interactionCommand : !msg.data;
			msg.reply({
				content: __("clear_cooldown_description",msg.member.username,spams.get(key).time.locale(result.language || "en").fromNow(true)),
				flags: 64
			}).then(newMsg => {
				setTimeout(function(){ newMsg?.delete(); }, 1500);
			}).catch((err) => console.warn(err));
		}
		return true;
	} else {

		spams.set(key, {
			printed : false,
			time: moment(Date.now()).add(seconds, 'seconds')
		});
		setTimeout(function(){ spams.delete(key); }, seconds * 1000);
		return false;
	}
};
