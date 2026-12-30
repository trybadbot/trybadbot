import { Router } from "..";
import { ensureActiveSubscription } from "../_utils/subscriptionGate";
import S3 from 'aws-sdk/clients/s3';
import mime from 'mime';
import configs from '../configs'
import { prisma } from "../base/prisma";
import { getGuilds } from "../_utils/guilds";
const randomId = (len = 30, pattern = 'aA0') => {
  let possibilities = {
    lowerCased: 'abcdefghijklmnopqrstuvwxyz',
    capitals: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    numbers: '0123456789',
    special: '~!@#$%^&()_+-={}[];\','
  };
  let chars = '';
  pattern.split('').forEach((a) => {
    if (!isNaN(parseInt(a))) {
      chars += possibilities.numbers;
    } else if (/[a-z]/.test(a)) {
      chars += possibilities.lowerCased;
    } else if (/[A-Z]/.test(a)) {
      chars += possibilities.capitals;
    } else {
      chars += possibilities.special;
    }
  });

  let result = '';
  for (let i = 0; i < len; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }

  return result;
}

const bucket = new S3(configs.aws);

const allowedTypes = ["guild", "premium"];
const allowedModules = ["welcome","colors", "embed", "avatar"];

Router.set("upload", async (req, res) => {
  const userIdQuery = await prisma.users_Tokens.findUnique({
    where: {
      id: req.headers.authorization,
    },
  });
  if (!userIdQuery) return res.status(401).json({ error: 1, message: "wrong token" });
  if(!allowedTypes.includes(req.body.type) || !allowedModules.includes(req.body.module)) return res.status(400).json({error: 2, message: "Not allowed type or module"});
  if(!req.body.id) return res.status(400).json({error: 3, message: "No id provided"});
  if (req.body.type === "guild" && !(await ensureActiveSubscription(String(req.body.id), res))) return;

  // A premium upload is attributed to a subscription, so the caller has to be entitled to it.
  // Previously any authenticated user could store media against any subscription id — harmless on its
  // own (applying an avatar is authorised separately in editPremium) but it let anyone write rows
  // into `media` tagged to a subscription they have nothing to do with.
  if (req.body.type === "premium") {
    const premiumId = Number(req.body.id);
    if (!Number.isInteger(premiumId)) return res.status(400).json({ error: 3, message: "Invalid premium id" });

    const row = await prisma.premium.findUnique({ where: { n: premiumId } });
    let allowed = Boolean(row && (row.billing === userIdQuery.user || row.billing2 === userIdQuery.user));

    // Mirror /edit_premium: an administrator of the guild the bot is BOUND to may customise it even
    // when they are not the payer. Without this the two halves of one workflow disagree — the upload
    // is refused and the very next step, applying that avatar, would have been authorised.
    // Owner check first, so the common path never pays for a Discord guild lookup.
    if (!allowed && row?.serverid) {
      const doc = await prisma.user.findUnique({ where: { id: userIdQuery.user } });
      const accessToken = JSON.parse(doc?.access || "{}").access_token;
      const guilds = accessToken ? await getGuilds(accessToken, false, userIdQuery) : null;
      if (guilds && !guilds.error) {
        const managed = guilds.find((g: any) => g.id === row.serverid);
        allowed = Boolean(managed && (managed.permissions & 8) === 8);
      }
    }

    if (!allowed) {
      console.warn(`[AUDIT] Upload denied - user ${userIdQuery.user} attempted to upload for premium #${premiumId}`);
      return res.status(403).json({ error: 6, message: "You do not have access to this subscription" });
    }
  }
  if (!req.files || Object.keys(req.files).length === 0) return res.status(400).json({error: 4, message: "No file provided"});
  let file = req.files.file;
  if("mimetype" in file && !file.mimetype.includes("image")) return res.status(400).json({error: 5, message: "File type not supported"});
  // @ts-ignore
  let filename = randomId(10) + "." + mime.getExtension(file.mimetype).replace("jpeg", "jpg");

  console.log("================= UPLOADING FILE ===================", filename, userIdQuery)
  if ("data" in file) {
    try {
      await prisma.media.create({
        data: {
          id: filename,
          some_id: req.body.id,
          type: req.body.type,
          module: req.body.module
        }
      });

      await bucket.putObject({
        Bucket: "probot.media",
        Key: filename,
        Body: file.data,
        ContentType: file.mimetype,
        ACL: "public-read",
      }).promise();
      return res.status(200).json({success: `https://probot.media/${filename}`});
    } catch (e) {
      console.error("======= Error Upload",e);
    }

  }
  return res.status(500).json({error: 500, message: "Internal Server Error"});

});
