import { Request, Response } from "express";
import { xml2js, ElementCompact } from "xml-js";
import { io } from "../../index";
import crypto from "crypto";
import configs from '../../configs';
import { findChannelInfo } from "./youtube-channels";
import { prisma } from '../../base/prisma';
import { Logger } from "../../base/logger";
import { signEmit } from "../../_utils/internalSign";

const logger = Logger.get('YoutubeWebhook');

const WEBHOOK_SECRET = configs.pubsubhub.secret;

export default async function YoutubeWebhook(req: Request, res: Response) {
    // GET Challenge
    if (req.method === "GET" && req.query["hub.challenge"]) {
        return res.status(200).send(req.query["hub.challenge"]);
    }

    // POST Notifications
    if (req.method === "POST") {
        const signature = req.headers["x-hub-signature"] as string;
        const rawBody = req.body.toString();

        if (!verifySignature(rawBody, signature)) {
            logger.warn("Invalid signature.");
            return res.status(401).send("Unauthorized");
        }

        try {
            const parsed = xml2js(rawBody, { compact: true }) as ElementCompact;
            const feed = parsed.feed;
            if (!feed) return res.sendStatus(204);

            const entries = feed.entry ? (Array.isArray(feed.entry) ? feed.entry : [feed.entry]) : [];

            for (const entry of entries) {
                const videoId = entry["yt:videoId"]?._text;
                const channelId = entry["yt:channelId"]?._text;
                const title = entry.title?._text;

                if (videoId && channelId && title) {
                    logger.info(`New video: ${JSON.stringify({ videoId, channelId, title })}`);

                    const channelInfo = await findChannelInfo(channelId);
                    if (!channelInfo) {
                        logger.warn(`Channel info not found for: ${channelId}`);
                        continue;
                    }

                    const array = await prisma.youtubeSubscription.findMany({
                        where: { youtubeChannelId: channelId }
                    });

                    array.forEach((n: any) => {
                        io.to("bots-shards").emit("youtube_notification", signEmit({
                            ...n,
                            id: videoId,
                            name: title
                        }));
                    });
                }
            }

        } catch (err) {
            logger.error(`XML parse error: ${err}`);
            return res.status(500).send("Internal Server Error");
        }

        return res.sendStatus(204);
    }

    return res.sendStatus(405); // Method not allowed
}

function verifySignature(body: string, signature: string): boolean {
    if (!signature) return false;
    const expectedSignature = crypto.createHmac("sha1", WEBHOOK_SECRET).update(body).digest("hex");
    return `sha1=${expectedSignature}` === signature;
}