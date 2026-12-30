import bot from "../../base/bot";
import premiumCheckCron from "./check_end";
import membershipCheckCron from "./check_membership_end";
import primeCheckCron from "./check_prime_end";
import dailyReset from "./dailystats_reset";
import badBotSupportCron from "./badbot_support";
import sendStats from "./sendstats";
import unAction from "./unaction";
import ticketAutomation from "./ticket_automation";
export default async function() {
	if(global.botnumber === 1 && bot.options.firstShardID === 0) {
		sendStats();
	}

	// Daily stats reset and membership/prime check - all bots register, distributed lock ensures only one executes
	dailyReset();
	membershipCheckCron();
	primeCheckCron();

	// ALL bots run these with distributed lock - only one bot will actually perform each reset
	require('./reset_ping.js')();
	badBotSupportCron();
	unAction();
	require('./update_voice_xp.js')();

	if(global.botnumber > 2) {
		premiumCheckCron();
	}

	// Ticket automation (auto-close/auto-delete) - runs on premium bots only
	ticketAutomation();
};
