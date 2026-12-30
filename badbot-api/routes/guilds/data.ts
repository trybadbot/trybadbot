import { checkGuildPremiumStatus } from "../../_utils/premium_check";

const FREE_RESPONSE_LIMIT = 10;

export default async function GuildData(_req: any, res: any) {
	const settings = res.locals.serverSettings;

	// Enforce auto-response disabled state for the dashboard
	if (settings.responses?.length > FREE_RESPONSE_LIMIT) {
		const premium = await checkGuildPremiumStatus(
			_req.params.guild_id,
			settings.botnumber
		);
		if (!premium.allowed) {
			settings.responses.forEach((r: any, i: number) => {
				if (i < FREE_RESPONSE_LIMIT) {
					delete r.disabled;
				} else {
					r.disabled = true;
				}
			});
		} else {
			settings.responses.forEach((r: any) => { delete r.disabled; });
		}
	}

	return res.json(settings);
};
