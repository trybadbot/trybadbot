import { io } from "./../../index";
import crypto from "crypto";
import configs from "../../configs";
import { prisma } from "../../base/prisma";
import { redis } from "../../base/redis";
import { Logger } from "../../base/logger";
import { signEmit } from "../../_utils/internalSign";

const logger = Logger.get('TwitchWebhook');

// Notification request headers
const TWITCH_MESSAGE_ID = 'Twitch-Eventsub-Message-Id'.toLowerCase();
const TWITCH_MESSAGE_TIMESTAMP = 'Twitch-Eventsub-Message-Timestamp'.toLowerCase();
const TWITCH_MESSAGE_SIGNATURE = 'Twitch-Eventsub-Message-Signature'.toLowerCase();
const MESSAGE_TYPE = 'Twitch-Eventsub-Message-Type'.toLowerCase();

// Notification message types
const MESSAGE_TYPE_VERIFICATION = 'webhook_callback_verification';
const MESSAGE_TYPE_NOTIFICATION = 'notification';
const MESSAGE_TYPE_REVOCATION = 'revocation';

// Prepend this string to the HMAC that's created from the message
const HMAC_PREFIX = 'sha256=';




export default async function TwitchWebhook(req: any, res: any){
    let message = getHmacMessage(req);
    let hmac = HMAC_PREFIX + getHmac(message);  // Signature to compare

    if (verifyMessage(hmac, req.headers[TWITCH_MESSAGE_SIGNATURE])) {
        logger.debug("Signatures match");

        // Get JSON object from body, so you can process the message.
        let notification = JSON.parse(req.body);
        const messageId = req.headers[TWITCH_MESSAGE_ID];

        if (MESSAGE_TYPE_NOTIFICATION === req.headers[MESSAGE_TYPE]) {
            // Atomic deduplication using SET NX - prevents race condition between workers
            const dedupKey = `twitch:dedup:${messageId}`;
            const lockAcquired = await redis.set(dedupKey, '1', 'EX', 300, 'NX');
            if (!lockAcquired) {
                logger.info(`Duplicate webhook ignored: ${messageId}`);
                return res.sendStatus(204);
            }

            logger.info(`Event type: ${notification.subscription.type}`);
            logger.debug(`Event data: ${JSON.stringify(notification.event)}`);
            if(notification.subscription.type === "stream.online") {
                let array = await prisma.twitchNotification.findMany({where: {id: notification.event.broadcaster_user_id}});
                // Include stream_id for stream-session-unique deduplication
                // Twitch's event.id is unique per stream session and consistent across retries
                const streamId = notification.event.id;
                array.forEach((n: any) => {
                    io.to("bots-shards").emit("twitch_notification", signEmit({
                        ...n,
                        channel: typeof n.channel === 'string' ? JSON.parse(n.channel) : n.channel,
                        stream_id: streamId
                    }))
                })
            }
            res.sendStatus(204);
        }
        else if (MESSAGE_TYPE_VERIFICATION === req.headers[MESSAGE_TYPE]) {
            res.set("Content-Type", "text/plain").status(200).send(notification.challenge);
        }
        else if (MESSAGE_TYPE_REVOCATION === req.headers[MESSAGE_TYPE]) {
            res.sendStatus(204);

            logger.warn(`${notification.subscription.type} notifications revoked! Reason: ${notification.subscription.status}`);
            logger.debug(`Condition: ${JSON.stringify(notification.subscription.condition)}`);
        }
        else {
            res.sendStatus(204);
            logger.warn(`Unknown message type: ${req.headers[MESSAGE_TYPE]}`);
        }
    }
    else {
        logger.warn('403 - Signatures didn\'t match.');
        res.sendStatus(403);
    }
};

// Build the message used to get the HMAC.
function getHmacMessage(request: any) {
    return (request.headers[TWITCH_MESSAGE_ID] + 
        request.headers[TWITCH_MESSAGE_TIMESTAMP] + 
        request.rawBody);
}

// Get the HMAC.
function getHmac(message: any) {
    return crypto.createHmac('sha256', configs.twitch.webhook_secret)
    .update(message)
    .digest('hex');
}

// Verify whether our hash matches the hash that Twitch passed in the header.
function verifyMessage(hmac: any, verifySignature: any) {
    return crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(verifySignature));
}