import { Request, Response } from 'express';
import { io } from './../../index';
import { prisma } from '../../base/prisma';
import configs from '../../configs';
import crypto from 'crypto';
import { Logger } from '../../base/logger';
import { safeEqual } from '../../_utils/safeEqual';
import { signEmit } from '../../_utils/internalSign';

const logger = Logger.get('KickWebhook');

const KICK_SIGNATURE_HEADER = 'X-Kick-Signature';
const KICK_WEBHOOK_SECRET = configs.kick.webhook_secret;

export default async function KickWebhook(req: Request, res: Response) {
  try {
    const signature = req.headers[KICK_SIGNATURE_HEADER.toLowerCase()] as string | undefined;

    // Fail closed: a missing signature must be rejected, not treated as trusted.
    if (!signature) {
      logger.info('Kick webhook missing signature');
      return res.status(401).send('Unauthorized');
    }

    const computedSignature = crypto
      .createHmac('sha256', KICK_WEBHOOK_SECRET)
      .update(JSON.stringify(req.body))
      .digest('hex');

    if (!safeEqual(computedSignature, signature)) {
      logger.info('Kick webhook signature mismatch');
      return res.status(403).send('Forbidden');
    }

    const event = req.body;

    logger.info(`Received Kick webhook event: ${JSON.stringify(event)}`);

    switch (event.type) {
      case 'stream.online':
        logger.info(`Kick Channel ${event.channel.name} is now live!`);
        const notifications = await prisma.kickNotification.findMany({
          where: { channel: event.channel.id }
        });
        notifications.forEach((n :any) => {
          io.to('bots-shards').emit('kick_notification', signEmit(n));
        });

        break;

      case 'stream.offline':
        logger.info(`Kick Channel ${event.channel.name} went offline.`);
        break;

      default:
        logger.info(`Unhandled Kick event type: ${event.type}`);
    }

    return res.status(200).send('OK');
  } catch (error) {
    logger.error(`Error handling Kick webhook: ${error}`);
   return res.status(500).send('Internal Server Error');
  }
}
