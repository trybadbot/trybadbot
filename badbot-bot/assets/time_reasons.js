let awaiting = {};
const moment = require('moment');
module.exports = {
	returnTime : (__, msg, myFun, target, commandSettings, stringCommand, args) => {
		if(!args) args = msg.args;
		let command = {
			defaultTimeType: "time",
			time_duration: "m",
			time_number: false,
			...commandSettings
		};

		if(!stringCommand) return;
		let reason = [...args].splice(2).join(" ");
		let time = moment().add(3,"months"); // default
		let punishTime = {amount: 3, unit: "months" };

		if(stringCommand === "timeout") {
			time = moment().add(1,"week"); // default
			punishTime = {amount: 1, unit: "week" };
		}

		if (command.time_number) { // apply if set from dashboard
			if(!command.time_duration) command.time_duration = "minutes";
			time = moment().add(Number(command.time_number),command.time_duration);
			punishTime = {amount: Number(command.time_number), unit: command.time_duration};
		}


		if(args[2]) { // apply if the trigger has time
			let timeNumber = args[2].replace(/\D/g, "");
			let timeString = args[2].replace(/[^a-zA-Z]+/g, '').toLowerCase();
			if(!isNaN(args[2])) {
				time = moment().add(Number(args[2]),"minutes");
				reason = [...args].splice(3).join(" ");
			} else if(timeNumber && timeString) {
				if(timeString === "m" || timeString === "mo" || timeString === "h" || timeString === "d"  || timeString === "w" || timeString === "y") {
					if(timeString === "mo") timeString = "months";
					time = moment().add(Number(timeNumber),timeString);
					punishTime = {amount: Number(timeNumber), unit: timeString};
					reason = [...args].splice(3).join(" ");
				} else {
					msg.reply(__("time_reasons_limit")).catch((err) => console.warn(err));
					return false;
				}

			}

		} else if(command && command.defaultTimeType && command.defaultTimeType === "select") { //  from dashboard if there is reasons with times
			if(command.reasons && command.reasons.length > 0) {
				msg.reply({content:__("warn_select_description"),
					components: [
						{type: 1, components: [
							{
								"type": 3,
								"custom_id": stringCommand,
								"options":[
									...command.reasons.map((element,index) => ({
										label: element.reason_text.length > 100 ? String(element.reason_text).substring(0, 97).concat("...") : element.reason_text,
										value: index,
										...(stringCommand === "timeout" ? {description: moment().locale(__("getLanguage")).add(element.reason_number, element.reason_time).fromNow()} : {})
									})),
								],
								"placeholder": __("choose_reason"),
								"min_values": 1,
								"max_values": 1
							}

						]},
						{type: 1, components: [{
							"type": 2,
							"label": __("reason_cancel"),
							"style": 2,
							"custom_id": "reason_cancel"
						}]}
					]}
				).then(newMsg => {
					awaiting[msg.author.id+msg.channel.id] = {msg, target, newMsg, myFun};
					setTimeout(function(){
						if(awaiting[msg.author.id+msg.channel.id]) {
							delete awaiting[msg.author.id+msg.channel.id];
							newMsg.delete();
						}
					}, 120000);

				}).catch((err) => console.warn(err));
				return false;
			}

		}
		myFun(msg, (content) => msg.reply(content).catch((err) => console.warn(err)), time.toDate(),target,reason, punishTime);
	},
	await : (member,channel_id,data,result) => {

		const stringCommand = data.custom_id;
		const command = result.commands[stringCommand];

		if(!stringCommand) return;
		if(awaiting[member.user.id+channel_id]) {

			let {msg, target, newMsg, myFun} = awaiting[member.user.id+channel_id];

			delete awaiting[member.id+channel_id];
			if(data.custom_id === "reason_cancel") {
				newMsg.delete();
				return;
			}
			let foundReason = command.reasons.find((element,index) => String(index) === String(data.values[0]));
			if(foundReason) {
				myFun(msg, (content) => newMsg.edit(content), moment().add(foundReason.reason_number,foundReason.reason_time).toDate(),target,foundReason.reason_text, {amount: Number(foundReason.reason_number), unit: foundReason.reason_time});

			}


		}
	}

};
