const express = require('express')
const BillingMethods = express.Router()

import { PaymentMethod } from "@prisma/client";
import { prisma } from '../../base/prisma';

BillingMethods.get("/", async (_req: any, res: any) => {
		let methods = await prisma.paymentMethod.findMany({
			where: {
				user_id: res.locals.user_id,
			},
		  });
		if(methods?.length && !methods.some(m => m.default)) methods[methods.length - 1].default = true;
		return res.json(methods.filter((method) => method.scheme !== "paypal").map((method: PaymentMethod) => ({
			id: method.id,
			expiry_month: method.expiry_month,
			expiry_year: method.expiry_year,
			scheme: method.scheme,
			last4: method.last4,
			type: method.type,
			default: method.default || false
		})));
});

BillingMethods.put("/:id/default", async (req: any, res: any) => {
	// Verify the target belongs to the caller BEFORE clearing their defaults, otherwise a bad/foreign
	// id clears every default and leaves the caller with none while still reporting success.
	const target = await prisma.paymentMethod.findFirst({ where: { id: req.params.id, user_id: res.locals.user_id } });
	if (!target) return res.status(404).json({ success: false, error: "payment method not found" });
	await prisma.paymentMethod.updateMany({
		where: {
			user_id: res.locals.user_id,
		},
		data: {
		  default: false,
		},
	  });
	  await prisma.paymentMethod.updateMany({
		where: {
			id: req.params.id,
			user_id: res.locals.user_id,
		},
		data: {
		  default: true,
		},
	  });
	  
	  res.json({ success: true });
})

BillingMethods.delete("/:id", async (req: any, res: any) => {
	 await prisma.paymentMethod.deleteMany({
		where: {
			id: req.params.id,
			user_id: res.locals.user_id,
		},
	});
	  
	  res.json({ success: true });
})

export default BillingMethods;