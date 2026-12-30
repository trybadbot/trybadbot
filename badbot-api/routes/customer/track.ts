import { Request, Response, Router } from 'express';
import path from 'path';
import { prisma } from '../../base/prisma';

const Tracks = Router();

async function handlePixelRequest(req: Request, res: Response) {
  const userId = req.query.userId as string;
  const source = req.query.source as string;
  const membership = req.query.membership as string;
  const isMembership = (membership === 'true');

  if (!userId || typeof userId !== 'string') {
    return res.status(400).json({ error: "Missing or invalid params." });
  }

  const customerTrack = await prisma.customerTracking.findFirst({
    where: { user_id: userId, message_type: source, is_membership: isMembership, message_opened_at: null }
  });

  if (customerTrack) {
    await prisma.customerTracking.update({
      where: { id: customerTrack.id },
      data: { message_opened_at: new Date() }
    });
  }

  let imgPath = source === 'email' ? path.join(__dirname, '../../../assets/tracking/px.png') : path.join(__dirname, '../../../assets/tracking/happy.png');

  res.type('png');
  return res.sendFile(imgPath);
}

Tracks.get('/pixel.png', handlePixelRequest);
Tracks.get('/pixel', handlePixelRequest);

export default Tracks;
