import { logForDebugging } from "../../_utils/utils";
import configs from "../../configs";
import fetch from "node-fetch";
import { computeDailyReward, isGrantableReward } from "../../_utils/dailyReward";
import { prisma } from "../../base/prisma";
import { invalidateUserEverywhere } from "../../_utils/userCache";
import { request_logger } from "../../base/logger";
import { redis } from "../../base/redis";
import { SHA256, enc } from "crypto-js";
import { Request, Response } from "express";

const domains = [
  /* Default domains included */
  "aol.com",
  "att.net",
  "comcast.net",
  "facebook.com",
  "gmail.com",
  "gmx.com",
  "googlemail.com",
  "google.com",
  "hotmail.com",
  "mac.com",
  "me.com",
  "mail.com",
  "msn.com",
  "live.com",
  "sbcglobal.net",
  "verizon.net",
  "yahoo.com",
  "windowslive.com",

  /* Other global domains */
  "email.com",
  "fastmail.fm",
  "games.com",
  "gmx.net",
  "hush.com",
  "hushmail.com",
  "icloud.com",
  "iname.com",
  "inbox.com",
  "lavabit.com",
  "love.com",
  "outlook.com",
  "pobox.com",
  "protonmail.ch",
  "protonmail.com",
  "tutanota.de",
  "tutanota.com",
  "tutamail.com",
  "tuta.io",
  "keemail.me",
  "rocketmail.com",
  "safe-mail.net",
  "wow.com",
  "ygm.com",
  "ymail.com",
  "zoho.com",
  "yandex.com",

  /* United States ISP domains */
  "hotmail.co.uk",
  "bellsouth.net",
  "charter.net",
  "cox.net",
  "earthlink.net",
  "juno.com",

  /* British ISP domains */
  "btinternet.com",
  "virginmedia.com",
  "blueyonder.co.uk",
  "freeserve.co.uk",
  "live.co.uk",
  "ntlworld.com",
  "o2.co.uk",
  "orange.net",
  "sky.com",
  "talktalk.co.uk",
  "tiscali.co.uk",
  "virgin.net",
  "wanadoo.co.uk",
  "bt.com",
  "yahoo.co.uk",

  /* Domains used in Asia */
  "098.com",
  "sina.com",
  "sina.cn",
  "qq.com",
  "naver.com",
  "hanmail.net",
  "daum.net",
  "nate.com",
  "yahoo.co.jp",
  "yahoo.co.kr",
  "yahoo.co.id",
  "yahoo.co.in",
  "yahoo.com.sg",
  "yahoo.com.ph",
  "163.com",
  "yeah.net",
  "126.com",
  "21cn.com",
  "aliyun.com",
  "foxmail.com",

  /* French ISP domains */
  "outlook.fr",
  "hotmail.fr",
  "live.fr",
  "laposte.net",
  "yahoo.fr",
  "wanadoo.fr",
  "orange.fr",
  "gmx.fr",
  "sfr.fr",
  "neuf.fr",
  "free.fr",

  /* German ISP domains */
  "gmx.de",
  "hotmail.de",
  "live.de",
  "online.de",
  "t-online.de",
  "web.de",
  "yahoo.de",

  /* Italian ISP domains */
  "libero.it",
  "virgilio.it",
  "hotmail.it",
  "aol.it",
  "tiscali.it",
  "alice.it",
  "live.it",
  "yahoo.it",
  "email.it",
  "tin.it",
  "poste.it",
  "teletu.it",
  "alu.isfalcone.edu.it",

  /* Russian ISP domains */
  "mail.ru",
  "rambler.ru",
  "yandex.ru",
  "ya.ru",
  "list.ru",
  "bk.ru",

  /* Belgian ISP domains */
  "hotmail.be",
  "live.be",
  "skynet.be",
  "voo.be",
  "tvcablenet.be",
  "telenet.be",

  /* Argentinian ISP domains */
  "hotmail.com.ar",
  "live.com.ar",
  "yahoo.com.ar",
  "fibertel.com.ar",
  "speedy.com.ar",
  "arnet.com.ar",

  /* Domains used in Mexico */
  "yahoo.com.mx",
  "live.com.mx",
  "hotmail.es",
  "hotmail.com.mx",
  "prodigy.net.mx",

  /* Domains used in Canada */
  "yahoo.ca",
  "hotmail.ca",
  "bell.net",
  "shaw.ca",
  "sympatico.ca",
  "rogers.com",

  /* Domains used in Brazil */
  "yahoo.com.br",
  "hotmail.com.br",
  "outlook.com.br",
  "uol.com.br",
  "bol.com.br",
  "terra.com.br",
  "ig.com.br",
  "itelefonica.com.br",
  "r7.com",
  "zipmail.com.br",
  "globo.com",
  "globomail.com",
  "oi.com.br",

  /* Domains used in Turkish */
  "hotmail.com.tr",

  /* Domains used in Saudi Arabia */
  "outlook.sa",
  "gov.sa",
  "edu.sa",

  /* Domains used in Israel */
  "outlook.co.il",

  /* Domains used in UAE */
  "moe.ae",

  /* Domains used in Japan */
  "live.jp",

  /* Other domains */
  "probot.io",
  "sallebello.edu.co",
  "op.pl",
  "wp.pl",
  "onet.pl",
  "stjoseph-lasalle.fr",

  /* edu emails */
  "edu.co",
  "gov.br",

  /* TYPO */
  "gamil.com",
  "ail.com",
  "ghil.com",
];

// const blacklist = async (doc: User): Promise<boolean> => {
//   try {
//     let score = Number((await redis.zscore("users_text_xp", doc.id)) || 0);

//     await redis.set(`blacklist_${doc.id}`, `${new Date()}`, "EX", 259200);

//     await prisma.user.update({
//       where: { id: doc.id },
//       data: {
//         blacklist: 1010,
//         blacklists: { push: 1010 },
//         blacklist_scores: { push: score },
//         lastModified: new Date(),
//       },
//     });
//     return true;
//   } catch (err) {
//     logForDebugging("Blacklist failed - user NOT blacklisted", { userId: doc.id, error: err });
//     return false;
//   }
// }


export default async function ClaimDaily(req: Request, res: Response) {
  logForDebugging("ClaimDaily: started");

  let success: boolean;
  // Get client IP safely (trust proxy is set in index.ts)
  // cf-connecting-ip is trusted Cloudflare header, but req.ip is safer
  const remoteIP = req.ip || "";

  const userAgent = req.headers["user-agent"] || "";
  if (!userAgent || /curl|python|scraper/i.test(userAgent)) {
    logForDebugging("Suspicious User-Agent detected", userAgent);
    return res.status(403).json({ success: false, error: 403, message: "Suspicious User-Agent" });
  }

  logForDebugging("Remote IP", remoteIP);

  try {
    logForDebugging("Verifying hCaptcha");
    const data = await fetch(`https://api.hcaptcha.com/siteverify`, {
      method: "POST",
      body: `secret=${configs.captchaSecret}&response=${req.body.captcha}&remoteip=${remoteIP}`,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    }).then((r) => r.json());

    logForDebugging("hCaptcha verification response", data);

    if (data && data.success) {
      success = true;
    } else {
      logForDebugging("hCaptcha failed");
      return res.status(400).json({ error: 400, success: false });
    }
  } catch (e) {
    logForDebugging("hCaptcha error", e);
    return res.status(400).json({ error: 400, success: false });
  }

  logForDebugging("Fetching user from DB", res.locals.user_id);
  const doc = await prisma.user.findUnique({ where: { id: res.locals.user_id } });
  if (!doc) {
    logForDebugging("User not found");
    return res.status(500).json({ success: false, error: 500, message: "user is not found" });
  }

  // IP and user rate limiting.
  // INCR and EXPIRE as one script: run separately, a process that died between them left a counter
  // with no TTL, locking that user or IP out permanently.
  const countWithTtl = (key: string, ttl: number) =>
    redis.eval(
      `local v = redis.call('incr', KEYS[1]) if v == 1 then redis.call('expire', KEYS[1], ARGV[1]) end return v`,
      1,
      key,
      String(ttl),
    ) as Promise<number>;

  // An absent IP must not collapse every such caller onto one shared counter.
  const ipCount = remoteIP ? await countWithTtl(`rate:ip:${remoteIP}`, 60) : 1;
  const userCount = await countWithTtl(`rate:user:${doc.id}`, 86400);

  // IP rate limit: max 5 requests per minute (potential bot/abuse)
  if (ipCount > 5) {
    logForDebugging("IP rate limit exceeded - rejecting without blacklist", { ipCount });
    return res.status(429).json({ success: false, error: 429, message: "Too many requests, try again later" });
  }
  // User limit: 5 attempts per 24h. This is an abuse ceiling on captcha solving, NOT the claim guard —
  // `next_daily` is. It used to reject on the second *attempt*, so a user whose first request failed
  // the integrity or email check was told "Already claimed" for 24 hours over a reward they never
  // received. Letting them retry is safe: the conditional write below grants at most once regardless.
  if (userCount > 5) {
    logForDebugging("User rate limit exceeded - rejecting without blacklist", { userCount });
    return res.status(429).json({ success: false, error: 429, message: "Too many attempts today" });
  }

  logForDebugging("User fetched", doc.id);
  request_logger("info", req, "daily claimed", { user: { id: doc.id, username: doc.name } });

  logForDebugging("Checking SHA256 integrity");
  if (
    !req.body.d ||
    !req.body.c ||
    SHA256(`Backlands-Magnetize2-Parkway${doc.id}${req.body.d}`).toString(enc.Hex) !== req.body.c
  ) {
    logForDebugging("SHA256 mismatch or tampering attempt");
    return res.status(500).json({ success: false, error: 1005, message: "nice try dumby :)" });
  }

  logForDebugging("Checking email validity");
  const emailAllow = (doc as any).email_allow;
  if (!doc.email || (!domains.some((domain) => doc?.email?.endsWith(domain)) && !emailAllow)) {
    let disposable: any;
    try {
      let json = await fetch(`https://open.kickbox.com/v1/disposable/${doc.email}`).then((r) => r.json());
      disposable = json.disposable;
    } catch (err: any) {
      // FAIL-SAFE: On API error, assume email is valid (fail-open)
      logForDebugging("Kickbox API error - failing open", err);
      disposable = false;
    }

    if (disposable === true) return res.status(401).json({ success: false, error: 401, message: "Forbidden" });
  }

  if (doc.next_daily && new Date(doc.next_daily) > new Date()) {
    logForDebugging("User has already claimed daily reward");
    return res.status(429).json({ error: 429, success: false });
  }

  // An in-flight lock, not the record of the claim — `next_daily` in Postgres is that, and the
  // conditional write below enforces it. SET NX because reading the key and then setting it leaves a
  // window where two requests both see "not claimed" and both proceed. The TTL is short on purpose:
  // at 24h, a process that died after taking the key locked the user out for a full day over a reward
  // that was never granted.
  const claimed = await redis.set(`daily_claimed_${doc.id}`, "1", "EX", 120, "NX");
  if (claimed === null) {
    // DO NOT blacklist for retrying claim - this is normal user behavior
    // The next_daily check above already handles this gracefully
    logForDebugging("User already claimed daily according to Redis (no blacklist)", doc.id);
    return res.status(429).json({ success: false, error: 429, message: "Already claimed today" });
  }

  logForDebugging("Marked user as claimed in Redis", doc.id);


  await redis.lpush(`claim_attempts:${doc.id}`, `${new Date().toISOString()}|${remoteIP}`);
  await redis.expire(`claim_attempts:${doc.id}`, 86400);

  logForDebugging("Calculating reward and streak bonus");
  const { dailyCredit, streak_count } = computeDailyReward(doc);

  if (!isGrantableReward(dailyCredit)) {
    logForDebugging("Refusing to grant a non-integer daily reward", { dailyCredit, tier: doc.membership_tier });
    await redis.del(`daily_claimed_${doc.id}`).catch(() => undefined);
    return res.status(500).json({ success: false, error: 500 });
  }

  if (success) {
    let myDate = new Date();
    myDate.setDate(myDate.getDate() + 1);

    if (doc.next_daily === null || isNaN(new Date(doc.next_daily).getTime())) {
      logForDebugging("Invalid next_daily date, resetting...");
      doc.next_daily = new Date();
    }

    if (doc.next_daily && new Date(doc.next_daily) > new Date()) {
      logForDebugging("User attempted to claim again before next_daily");
      return res.status(429).json({ error: 429, success: false });
    }

    logForDebugging("Updating user in database");

    // The claim and its precondition are one statement. Every check above reads `doc`, a snapshot
    // taken before the hCaptcha round-trip, so two requests in flight together both pass them and both
    // increment. Postgres re-evaluates `next_daily` against the committed row here, so whichever
    // request arrives second matches no row and grants nothing.
    let claim: { count: number };
    try {
      claim = await prisma.user.updateMany({
        where: {
          id: res.locals.user_id,
          OR: [{ next_daily: null }, { next_daily: { lte: new Date() } }],
        },
        data: {
          next_daily: myDate,
          daily_last_claim: dailyCredit,
          streak_count: streak_count,
          credits: { increment: dailyCredit },
          lastModified: new Date(),
        },
      });
    } catch (err) {
      // The Redis key was taken above as a fast path; the durable record of a claim is `next_daily`.
      // Leaving the key behind after a write that never landed locks the user out for 24h over a
      // reward they did not receive.
      await redis.del(`daily_claimed_${doc.id}`).catch(() => undefined);
      logForDebugging("Daily claim update failed", err);
      return res.status(500).json({ success: false, error: 500 });
    }

    if (claim.count === 0) {
      logForDebugging("Daily already claimed by a concurrent request", doc.id);
      return res.status(429).json({ error: 429, success: false });
    }

    const updatedDoc = await prisma.user.findUnique({ where: { id: res.locals.user_id } });
    if (!updatedDoc) return res.status(500).json({ success: false, error: 500 });

    // The balance just moved, so every cached copy of this row is now wrong.
    await invalidateUserEverywhere(res.locals.user_id);

    await prisma.transactions.create({
      data: {
        from: "282859044593598464",
        to: res.locals.user_id,
        credits: dailyCredit,
        balance: 0,
        to_balance: updatedDoc.credits,
        time: new Date(),
        reason: "Daily claimed",
      },
    });

    logForDebugging("Transaction recorded successfully");

    logForDebugging("Daily claim completed successfully for user", doc.id);
    return res.status(200).json({ success: dailyCredit, error: false });
  }

  logForDebugging("Reached end of ClaimDaily without success");
  return res.status(500).json({ success: false, error: 500 });
}

