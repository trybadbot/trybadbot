import { Router } from "..";
import { isSnowflake } from "../_utils/snowflake";

Router.set("back", async function (request, response) {
  // Interpolated into the script below, on the dashboard's own origin — anything that is not a
  // snowflake breaks out of the string literal.
  const guildId = isSnowflake(request.query.guild_id) ? request.query.guild_id : "";

  response.send(
    "<script>(window.opener || window.parent || window).postMessage('InvitedBotToGuild_" + guildId + "','*');window.close();</script>"
  );
});
