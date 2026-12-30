import { Router, levels } from "..";
import { redis } from "../base/redis"
import { getUser } from "../_utils/userCache";
// @ts-ignore
import { registerFont, createCanvas } from 'canvas';
import millify from "millify";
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
//import { prisma } from "../base/prisma";

const logger = Logger.get("ProfileCard");
const DEFAULT_AVATAR = "https://cdn.discordapp.com/embed/avatars/1.png";
const BADGE_TIMEOUT_MS = 1500;
const BADGES_BUDGET_MS = 4000;

registerFont("./assets/dubai.ttf", {
  family: "Dubai"
});
registerFont("./assets/roboto.ttf", {
  family: "Roboto"
});



// The description is user-controlled. The original recursed per wrapped line with no bound, and
// when a single glyph measured wider than fitWidth it re-entered with the *same* string — infinite
// recursion, a RangeError, and a 500 for that user on every render. Iterate, always consume at
// least one character, and stop once the card is full.
const MAX_DESCRIPTION_LINES = 6;

const printAt = (context: any, text: any, x: number, y: number, lineHeight: number, fitWidth: number) => {
  let remaining = String(text ?? "");
  if (!remaining) return;

  if (!fitWidth || fitWidth <= 0) {
    context.fillText(remaining, x, y);
    return;
  }

  for (let line = 0; line < MAX_DESCRIPTION_LINES && remaining.length; line++) {
    let cut = remaining.length;
    for (let idx = 1; idx <= remaining.length; idx++) {
      if (context.measureText(remaining.slice(0, idx)).width > fitWidth) {
        cut = idx - 1;
        break;
      }
    }
    if (cut < 1) cut = 1; // a glyph wider than the line still has to advance
    context.fillText(remaining.slice(0, cut), x, y + line * lineHeight);
    remaining = remaining.slice(cut);
  }
}

Router.set("profile", async function (req, res) {
  const timer = createTimer();
  const reqCtx = requestContext(req);
  const budget = createBudget();
  const userId = String(req.params.id);
  try {
    //let doc = await prisma.user.findUnique({where: {id: req.params.id}})
    if (!userId) {
      return res.status(400).json({ error: "No user id provided" });
    }
    // No row just means this user has never earned XP/credits/rep — a valid user with an empty
    // profile, not a missing one. /rank has always rendered defaults here; 404ing surfaced on the bot
    // as "the user could not be found" for anyone not yet written to the `user` table.
    // Bounded, but NOT swallowed: this row carries rep and credits, so a lookup that *failed* must
    // not be rendered as a card reading "REP +0, CREDITS 0". Only a genuine null — no row yet — is
    // safe to draw as zeros, because then zero is the truth.
    const doc = (await withTimeout(getUser(userId, reqCtx), budget.slice(DATASTORE_TIMEOUT_MS), "getUser")) || { id: userId };
    timer.mark("user");

    if (!req.query.nocolor && doc.profile_noColor) req.query.nocolor = `1`;
    // XP *is* the card — a timeout here must surface as an error, not a card claiming zero XP.
    const [textXp, textRank] = await withTimeout(Promise.all([
      redis.zscore(`users_text_xp`, userId),
      redis.zrevrank(`users_text_xp`, userId),
    ]), budget.slice(DATASTORE_TIMEOUT_MS), "xp lookup");
    // @ts-ignore
    doc.xp = Number(textXp || 0);
    let n = Number(textRank || 0);
    let globalrank = n + 1; // Your doc is next in a ranking
    timer.mark("redis");

    let ctxWidth = 400;
    let ctxHeight = 400;

    const canvas = createCanvas(ctxWidth, ctxHeight)
    const ctx = canvas.getContext('2d')

    // Draw cat with lime helmet

    ctx.save();
    // background
    const backgroundUrl = doc.current_bg?.startsWith("a_") && new Date(doc.membership_end!).getTime() > Date.now()
      ? `https://probot.media/membership/${req.query.background ? req.query.background : (doc.current_bg ? doc.current_bg : "default.png")}`
      : `https://probot.media/store/${req.query.background ? req.query.background : (doc.current_bg && !doc.current_badge?.startsWith("a_") ? doc.current_bg : "default.png")}`;
    let background = await loadRemoteImageOrNull(backgroundUrl, budget.slice(REMOTE_IMAGE_TIMEOUT_MS));
    if (!background) background = await loadRemoteImageOrNull(`https://probot.media/store/default.png`, budget.slice(REMOTE_IMAGE_TIMEOUT_MS));
    if (background) ctx.drawImage(background, 0, 0, ctxWidth, ctxHeight);
    timer.mark("background");
    // mask
    ctx.globalCompositeOperation = 'destination-atop';
    let back = await loadLocalImage('./assets/profile/back.png');
    ctx.drawImage(back, 0, 0, ctxWidth, ctxHeight);
    ctx.restore();
    // above background
    let above = await loadLocalImage(`./assets/profile/${req.query.nocolor && Number(req.query.nocolor) === 1 ? "grey" : "colored"}.png`);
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

    let avatarImg = await loadRemoteImageOrNull((req.query.avatar as string) || doc.avatar || DEFAULT_AVATAR, budget.slice(REMOTE_IMAGE_TIMEOUT_MS));
    if (!avatarImg && (req.query.avatar || doc.avatar)) avatarImg = await loadRemoteImageOrNull(DEFAULT_AVATAR, budget.slice(REMOTE_IMAGE_TIMEOUT_MS));
    if (avatarImg) ctx.drawImage(avatarImg, centerX - radius, centerY - radius, (radius * 2), (radius * 2));

    ctx.restore();
    // end avatar
    timer.mark("avatar");
    // server icon
    if (typeof req.query.serverIcon === "string" && req.query.serverIcon.startsWith("http")) {
      let iconCenterX = 212;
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

    // server icon

    //LVL
    let xpreached = 0;
    let nextlevelxp = 0;
    let currectlevel = 0;
    for (let x = 0, len = levels.length; x < len; x++) {
      // @ts-ignore
      if (doc.xp > levels[x]) {
        currectlevel = x;
        // @ts-ignore
        xpreached = Number(doc.xp) - Number(levels[x]);
        nextlevelxp = Number(levels[Number(x + 1)]) - Number(levels[x]);
      }
    }

    let up = 160;
    ctx.font = '15px Roboto';
    ctx.fillText('LVL', 25, up);
    ctx.font = 'bold 30px Dubai';
    ctx.fillText(String(currectlevel || 0), 25, up + 27);
    // rep
    up = up + 60;
    ctx.font = '15px Roboto';
    ctx.fillText('REP', 25, up);
    ctx.font = 'bold 30px Dubai';
    ctx.fillText(`+${doc.rep || 0}`, 25, up + 27);
    // Credits
    up = up + 60;
    ctx.font = '12px Roboto';
    ctx.fillText('CREDITS', 25, up);
    ctx.font = 'bold 20px Dubai';
    ctx.fillText(millify(doc.credits || 0), 25, up + 20);
    // Rank
    up = up + 60;
    ctx.font = '12px Roboto';
    ctx.fillText('RANK', 25, up);
    ctx.font = 'bold 20px Dubai';
    ctx.fillText(globalrank.toString(), 25, up + 20);


    // name
    ctx.font = 'bold 30px Dubai';
    await drawTextSafe(ctx, req.query.name || doc.name, 158, 75, budget.slice(TEXT_RENDER_TIMEOUT_MS));
    timer.mark("name");

    // badges
    let badges = doc.current_badge ? doc.current_badge.split(",") : [];
    if (req.query[`badge${badges.length}`]) badges.push("fill");
    let index = 0;
    const badgesDeadline = Date.now() + BADGES_BUDGET_MS;
    for (const badge of badges) {
      if (index === 5) break;
      if (Date.now() > badgesDeadline) {
        logger.warn(`[profile] badge budget exhausted user=${userId} drawn=${index}/${badges.length}`);
        break;
      }
      let image = await loadRemoteImageOrNull(`https://probot.media/badges/${req.query[`badge${index}`] || badge}`, budget.slice(BADGE_TIMEOUT_MS));
      if (!image) continue;
      index++;
      ctx.drawImage(image, 200 - ((badges.length - 1) * 21) + (index * 45), 230, 40, 40)
    }
    timer.mark("badges");
    //

    // title
    if (doc.description) {
      doc.description = doc.description.replace(/(\r\n\t|\n|\r\t)/gm, "");
      ctx.textAlign = 'center';
      ctx.font = 'bold 12pt Dubai';
      ctx.fillStyle = '#fff';
      await printAt(ctx, doc.description, 252, 170, 15, 278)
      // while (ctx.measureText(doc.description).width > 276) doc.description = doc.description.substring(0, doc.description.length - 1);
      // await ctx.fillText(doc.description, 252, 170);
    }

    // end title
    let context = ctx;
    function rounded(x: number, y: number, w: number, h: number, r: number) {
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
    // xp
    let barX = 165;
    let barY = 317;
    let prnext = (xpreached * 100) / nextlevelxp;
    let prwidth = 196;
    let prnext2 = 100 - prnext;
    prwidth *= 1 - parseFloat("0." + Math.round(prnext2));

    context.textAlign = 'center';
    context.font = '14px Roboto';

    context.save();
    rounded(barX, barY, 196, 20, 10);

    context.clip();
    context.beginPath();
    context.rect(barX, barY, 196, 100);
    context.fillStyle = req.query.nocolor && Number(req.query.nocolor) === 1 ? '#cdcdcd' : "#d2cbf4";
    context.fill();
    context.closePath();

    context.fillStyle = '#37393D';
    let xpBar = `${xpreached} / ${nextlevelxp || "Max"}`;
    let xpBarX = barX + 100;
    let xpBary = barY + 15;
    await context.fillText(xpBar, xpBarX, xpBary);

    rounded(barX + 2, barY + 2, 192, 16, 10);

    context.clip();
    context.beginPath();
    context.rect(barX, barY, prwidth, 100);
    context.fillStyle = '#37393D';
    context.fill();
    context.closePath();
    context.clip();
    context.beginPath();
    context.fillStyle = req.query.nocolor && Number(req.query.nocolor) === 1 ? '#cdcdcd' : "#d2cbf4";
    await context.fillText(xpBar, xpBarX, xpBary);
    context.closePath();
    context.restore();


    context.font = '12px Dubai';
    // @ts-ignore
    await context.fillText("TOTAL XP: " + doc.xp, barX + 100, barY + 35);

    const png = canvas.toBuffer();
    timer.mark("encode");

    logger.info(`[profile] rendered ${reqCtx} user=${userId} bytes=${png.length} ${timer.report()}`);
    res.header('content-type', 'image/png')
    return res.send(png)

  } catch (e: any) {
    logger.error(`[profile] render failed ${reqCtx} user=${userId} ${timer.report()} error=${e?.message || e}`);
    return res.status(500).json({ error: "profile card render failed" })
  }
});
