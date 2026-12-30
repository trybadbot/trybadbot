import { Request, Response, Router } from 'express';
import { fetchAndInsertCustomerBots, fetchAndInsertCustomersMemberships, sendOneTrackingEmail, sendOneTrackingMessages, sendTrackingEmails, sendTrackingMessages } from '../../services/customer/customer_tracking';

const Samples = Router();

Samples.post('/', async function (req: Request, res: Response) {
  const memberships = req.body.memberships;

  const sampleSize = req.body.sample_size ?? 50;

  let sampledUsers;

  if (memberships && memberships === true) {
    sampledUsers = await fetchAndInsertCustomersMemberships(sampleSize);
  } else {
    sampledUsers = await fetchAndInsertCustomerBots(sampleSize);
    }

  return res.json({status: `sampled ${sampledUsers} users`});

});

Samples.post('/email/send', async function (req: Request, res: Response) {

  const { text, subject, memberships } = req.body;

  const emailsSent = await sendTrackingEmails(subject, text, memberships);

  return res.json({status: `sent ${emailsSent} emails to customers`});

});

Samples.post('/dms/send', async function (req: Request, res: Response) {

  const { memberships } = req.body;

  const messagesSent = await sendTrackingMessages(memberships);

  return res.json({status: `sent ${messagesSent} dms to customers`});

});

Samples.post('/:userId/email/send', async function (req: Request, res: Response) {
  const userId = req.params.userId;
  const { text, subject } = req.body;

  const emailsSent = await sendOneTrackingEmail(userId, subject, text);

  return res.json({status: `sent ${emailsSent} emails to customers`});

});

Samples.post('/:userId/dms/send', async function (req: Request, res: Response) {
  const userId = req.params.userId;
  const dmsSent = await sendOneTrackingMessages(userId);

  return res.json({status: `sent ${dmsSent} emails to customers`});

});

export default Samples;