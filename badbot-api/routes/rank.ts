import { Router, levels } from "..";
// @ts-ignore
import { createCanvas, registerFont } from "canvas";
import { redis } from "../base/redis"
import { getUser } from "../_utils/userCache";
import { Logger } from "../base/logger";
import {
  createBudget,
  createTimer,
  requestContext,
  DATASTORE_TIMEOUT_MS,
  drawTextSafe,
  loadLocalImage,
  loadRemoteImageOrNull,
  REMOTE_IMAGE_TIMEOUT_MS,
  TEXT_RENDER_TIMEOUT_MS,
  withTimeout,
} from "../_utils/cardCanvas";

const logger = Logger.get("RankCard");
const DEFAULT_AVATAR = "https://cdn.discordapp.com/embed/avatars/1.png";
const RANK_DEFAULT_BG = "rank1.jpg"; // matches the schema default for user.current_id_bg
registerFont("./assets/dubai.ttf", {
  family: "Dubai"
});
registerFont("./assets/roboto.ttf", {
  family: "Roboto"
});

const rounded = (x: number, y: number, w: number, h: number, r: number, context: any) => {
  if (w < 2 * r) r = w / 2;
  if (h < 2 * r) r = h / 2;
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + w, y, x + w, y + h, r);
  context.arcTo(x + w, y + h, x, y + h, r);
  context.arcTo(x, y + h, x, y, r);
  context.arcTo(x, y, x + w, y, r);
  context.closePath();
}

const createBar = async (xp_name: string, context: any, user: any, req: any, barX: number, barY: number) => {
  let xpreached = 0;
  let nextlevelxp = 0;
  let currectlevel = 0;
  for (let x = 0, len = levels.length; x < len; x++) {
    let level = Number(levels[x]);
    if (xp_name === "xp") level = Math.floor(level / 2);
    if (user[xp_name] > level) {
      currectlevel = x;
      xpreached = Number(user[xp_name]) - Number(level);
      nextlevelxp = Number(levels[Number(x + 1)]) - Number(level);
      if (xp_name === "xp") nextlevelxp = Math.floor((Number(levels[Number(x + 1)]) / 2) - Number(level));
    }
  }


  let prnext = (xpreached * 100) / nextlevelxp;
  let prwidth = 226;
  let prnext2 = 100 - prnext;
  prwidth *= 1 - parseFloat("0." + Math.round(prnext2));

  // save
  context.textAlign = 'center';
  context.font = '14px Roboto';
  // enmd

  context.save();
  rounded(barX, barY, 226, 20, 10, context);

  context.clip();
  context.beginPath();
  context.rect(barX, barY, 226, 100);
  context.fillStyle = req.query.nocolor && Number(req.query.nocolor) === 1 ? '#cdcdcd' : "#d2cbf4";
  context.fill();
  context.closePath();

  context.fillStyle = '#37393D';
  let xpBar = `${xpreached} / ${nextlevelxp || "Max"}`;
  let xpBarX = barX + 100;
  let xpBary = barY + 15;
  await context.fillText(xpBar, xpBarX, xpBary);

  rounded(barX + 2, barY + 2, 222, 16, 10, context);

  context.clip();
  context.beginPath();
  context.rect(barX, barY, prwidth, 100);
  context.fillStyle = '#37393D';
  context.fill();
  context.closePath();
  context.clip();
  context.beginPath();
  context.fillStyle = req.query.nocolor && Number(req.query.nocolor) === 1 ? '#d2cbf4' : "#cdcdcd";
  await context.fillText(xpBar, xpBarX, xpBary);
  context.closePath();
  context.restore();
  context.fillStyle = '#FFF';

  context.font = '11px Roboto';
  context.textAlign = "right";
  await context.fillText("Total: " + user[xp_name], barX + 220, barY - 3);
  context.textAlign = "left";
  await context.fillText("Rank: #" + (user.rank[xp_name] + 1), barX + 5, barY - 3);
  context.font = '11px Dubai';
  context.textAlign = "center";
  await context.fillText("LVL", barX - 60, barY - 2);

  context.fillStyle = '#FFF';
  context.font = 'bold 25px Dubai';

  await context.fillText(currectlevel, barX - 60, barY + 18);


}

Router.set("rank", async function (req, res) {
  const timer = createTimer();
  const reqCtx = requestContext(req);
  const budget = createBudget();
  const guildId = String(req.params.guild_id);
  const userId = String(req.params.user_id);

  try {
    if (!userId || !guildId) return res.status(400).json({ error: "No guild_id/user_id provided" });

    // The user row only drives cosmetics (background, colour), so a slow lookup degrades to
    // defaults rather than failing the card.
    const user = await withTimeout(getUser(userId, reqCtx), budget.slice(DATASTORE_TIMEOUT_MS), "getUser").catch((err: any) => {
      logger.warn(`[rank] user lookup degraded guild=${guildId} user=${userId}: ${err?.message || err}`);
      return null;
    });
    timer.mark("user");

    if (!req.query.nocolor && user?.id_noColor) req.query.nocolor = `1`;

    // XP *is* the card — a timeout here must surface as an error, not a card claiming zero XP.
    const [voiceXp, textXp, textRank, voiceRank] = await withTimeout(Promise.all([
      redis.zscore(`members_voice_xp_${guildId}`, userId),
      redis.zscore(`members_text_xp_${guildId}`, userId),
      redis.zrevrank(`members_text_xp_${guildId}`, userId),
      redis.zrevrank(`members_voice_xp_${guildId}`, userId),
    ]), budget.slice(DATASTORE_TIMEOUT_MS), "xp lookup");
    timer.mark("redis");

    let doc = {
      voice_xp: Number(voiceXp || 0),
      xp: Number(textXp || 0),
      rank: {
        xp: Number(textRank || 0),
        voice_xp: Number(voiceRank || 0)
      }
    }

    let ctxWidth = 500;
    let ctxHeight = 188;

    const canvas = createCanvas(ctxWidth, ctxHeight)
    const ctx = canvas.getContext('2d')

    // Draw cat with lime helmet

    ctx.save();
    // background
    // current_id_bg defaults to rank1.jpg in the schema. Every fallback here used to be
    // "default.png", which is the *profile* default art — so any user whose row was missing, or who
    // owned an animated background without a membership, silently got the wrong background on their
    // rank card and read it as "my custom background is not applied".
    const chosenBg = (req.query.background as string) || user?.current_id_bg || RANK_DEFAULT_BG;
    const animatedBg = chosenBg.startsWith("a_");
    const backgroundUrl = animatedBg && user?.membership_tier
      ? `https://probot.media/membership/${chosenBg}`                 // animated art is a membership perk
      : `https://probot.media/store/${animatedBg ? RANK_DEFAULT_BG : chosenBg}`;
    let background = await loadRemoteImageOrNull(backgroundUrl, budget.slice(REMOTE_IMAGE_TIMEOUT_MS));
    if (!background) {
      logger.warn(`[rank] background fell back to default guild=${guildId} user=${userId} wanted=${backgroundUrl}`);
      background = await loadRemoteImageOrNull(`https://probot.media/store/${RANK_DEFAULT_BG}`, budget.slice(REMOTE_IMAGE_TIMEOUT_MS));
    }
    if (background) ctx.drawImage(background, 0, 0, ctxWidth, ctxHeight);
    timer.mark("background");
    // mask
    ctx.globalCompositeOperation = 'destination-atop';
    let back = await loadLocalImage('./assets/rank/back.png');
    ctx.drawImage(back, 0, 0, ctxWidth, ctxHeight);
    ctx.restore();
    // above background
    let above = await loadLocalImage(`./assets/rank/${req.query.nocolor && Number(req.query.nocolor) === 1 ? "grey" : "colored"}.png`);
    ctx.drawImage(above, 0, 0, ctxWidth, ctxHeight);
    // end above
    timer.mark("frame");

    // AVATAR
    let centerX = 80;
    let centerY = 65;
    let radius = 60;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI, false);
    ctx.fillStyle = 'white';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#b2bfc7';
    ctx.stroke();
    ctx.closePath();
    ctx.save();
    ctx.clip();
    let avatar = await loadRemoteImageOrNull(req.query.avatar as string || user?.avatar || DEFAULT_AVATAR, budget.slice(REMOTE_IMAGE_TIMEOUT_MS));
    if (!avatar && (req.query.avatar || user?.avatar)) avatar = await loadRemoteImageOrNull(DEFAULT_AVATAR, budget.slice(REMOTE_IMAGE_TIMEOUT_MS));
    if (avatar) ctx.drawImage(avatar, centerX - radius, centerY - radius, (radius * 2), (radius * 2));
    ctx.restore();
    // end avatar
    timer.mark("avatar");
    // server icon
    if (typeof req.query.serverIcon === "string" && req.query.serverIcon.startsWith("http")) {
      let iconCenterX = 203;
      let iconCenterY = 20;
      let iconRadius = 15;
      ctx.beginPath();
      ctx.arc(iconCenterX, iconCenterY, iconRadius, 0, 2 * Math.PI, false);
      ctx.fillStyle = 'white';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#3a3639';
      ctx.stroke();
      ctx.closePath();
      ctx.save();
      ctx.clip();
      let icon = await loadRemoteImageOrNull(req.query.serverIcon, budget.slice(REMOTE_IMAGE_TIMEOUT_MS));
      if (icon) ctx.drawImage(icon, iconCenterX - iconRadius, iconCenterY - iconRadius, (iconRadius * 2), (iconRadius * 2));
      ctx.restore();
    }
    timer.mark("serverIcon");

    // name
    ctx.font = 'bold 30px Dubai';
    await drawTextSafe(ctx, req.query.name, 245, 40, budget.slice(TEXT_RENDER_TIMEOUT_MS));
    timer.mark("name");

    // icons
    let icons = await loadLocalImage('./assets/rank/icons.png');
    ctx.drawImage(icons, 215, 83);


    // bar
    await createBar("xp", ctx, doc, req, 258, 96);
    await createBar("voice_xp", ctx, doc, req, 258, 143);

    const png = canvas.toBuffer();
    timer.mark("encode");

    logger.info(`[rank] rendered ${reqCtx} user=${userId} bytes=${png.length} ${timer.report()}`);
    res.header('content-type', 'image/png')
    return res.send(png)

  } catch (e: any) {
    logger.error(`[rank] render failed ${reqCtx} user=${userId} ${timer.report()} error=${e?.message || e}`);
    return res.status(500).json({ error: "rank card render failed" })
  }
});
