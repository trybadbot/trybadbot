import https from "https";
import randomstring from "randomstring";
import { Router, creds } from "..";
import { logForDebugging } from "../_utils/utils";
import { isDatabaseUnreachable, logInternalError } from "../_utils/httpErrors";
import { fetchWithRateLimit } from "../_utils/discordFetch";
import { fetchUser } from "../_utils/users";
import { isSnowflake } from "../_utils/snowflake";
import configs from  "../configs";
import { prisma } from "../base/prisma";

Router.set('authenticate', async function (req, res) {
  if (!req.query.code) return res.send('<script>window.close();</script>');

  const code = req.query.code;
  // Interpolated into the <script> below. Unchecked it breaks out of the string literal, and this
  // response is served from the dashboard's own origin, where localStorage holds the session token.
  const guildId = isSnowflake(req.query.guild_id) ? req.query.guild_id : undefined;

  try {
    const params = new URLSearchParams();
    params.append('grant_type', 'authorization_code');
    params.append('code', code.toString());
    params.append('redirect_uri', req.query.guild_id ? configs.client.redirect_uri_authBack : configs.client.redirect_uri_auth);

    const json = await fetchWithRateLimit('https://discord.com/api/oauth2/token', {
      method: 'POST',
      body: params,
      headers: {
        Authorization: `Basic ${creds}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      agent: new https.Agent(),
    });

    let t = new Date();
    t.setSeconds(t.getSeconds() + json.expires_in);
    json.expires_in = t;

    const getUserJSON = await fetchWithRateLimit('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${json.access_token}` },
      agent: new https.Agent(),
    });



    if (getUserJSON.id) {
      await fetchUser(getUserJSON.id, getUserJSON);
    } else {
      console.error('User not found, weird object', getUserJSON);
      return res.status(403).json({ error: 'User bad request' });
    }

    let randomS = randomstring.generate(Math.floor(Math.random() * 128) + 15);
    logForDebugging('Cookie created successfully');

    await Promise.all([
      prisma.users_Tokens.create({ data: { id: randomS, user: getUserJSON.id } }),
      prisma.user.update({
        where: { id: getUserJSON.id },
        data: {
          access: JSON.stringify({ access_token: json.access_token, refresh_token: json.refresh_token, expires_in: json.expires_in }),
          ...(getUserJSON.email && { email: getUserJSON.email }),
          name: getUserJSON.username,
          discriminator: parseInt(getUserJSON.discriminator),
          avatar: getUserJSON.avatar ? `https://cdn.discordapp.com/avatars/${getUserJSON.id}/${getUserJSON.avatar}.png?size=1024` : `https://cdn.discordapp.com/embed/avatars/${(getUserJSON.id >> 22) % 6}.png`,
        },
      }),
    ]);

    return res.send(`
      <script>
        if(!window.opener && window.parent === window) {
          window.location.href = '${configs.env === 'local' ? 'http://localhost:8888' : configs.client.web_url}/login/${randomS}/${guildId ?? ``}';
        } else {
          (window.opener || window.parent).postMessage('Bearer ${randomS}', '*');
          ${guildId ? `(window.opener || window.parent).postMessage('InvitedBotToGuild_${guildId}','*');` : ``}
          window.close();
        }
      </script>
    `);
  } catch (error) {
    // console.error is what the Sentry CaptureConsoleIntegration in index.ts is bound to; the logger
    // line carries the request context an operator needs to correlate it.
    console.error('[Auth] Authentication failed:', error);
    logInternalError('authenticate', error, { path: req.path, guild_id: guildId });

    // A database outage is not a credential problem. Answering 401 made the dashboard log the user
    // out and kept the failure out of 5xx alerting, and echoing error.message returned the driver's
    // text — internal host, port and container path — to an unauthenticated caller.
    if (isDatabaseUnreachable(error)) {
      return res.status(503).json({ error: 'Service temporarily unavailable' });
    }

    return res.status(401).json({ error: 'Authentication failed' });
  }
});
