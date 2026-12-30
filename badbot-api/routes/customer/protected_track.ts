import { Request, Response, Router } from "express";
import { prisma } from "../../base/prisma";

const ProtectedTracks = Router();

ProtectedTracks.post("/link_clicked", async function(req: Request, res: Response) {
	const userId = res.locals.user_id;

	const source = req.body.source as string;

	const memberships = req.body.memberships as boolean ?? false;


	if (!source) {
		return res.status(400).send("Invalid or missing required parameters");
	}

	const customerTrack = await prisma.customerTracking.findFirst({
		where: {
			user_id: userId,
			message_type: source,
			is_membership: memberships
		}
	});

	if (!customerTrack) {
		return res.status(400).send("User cannot access this stage");
	}

	await prisma.customerTracking.update({ where: { id: customerTrack?.id }, data: { link_clicked_at: new Date() } });

	return res.json({ status: "success - link acknowledged" });
});

ProtectedTracks.post("/stripe_initiated", async function(req: Request, res: Response) {
	const userId = res.locals.user_id;

	const source = req.body.source as string;


	if (!source) {
	  return res.status(400).send('Invalid or missing required parameters');
	}

	const customerTrack = await prisma.customerTracking.findFirst({ where: { user_id: userId, message_type: source }});

	if (customerTrack) {
	  await prisma.customerTracking.update({ where: { id: customerTrack.id }, data: { stripe_flow_started_at: new Date() } });
	}

	return res.json({status: "success - stripe initiated"});

});


export default ProtectedTracks;
