import moment from 'moment';
import { prisma } from '../../base/prisma';

export default async function BillingHistory(_req: any, res: any) {
		let orders = await prisma.order.findMany({
			where: {
			  user_id: res.locals.user_id,
			  created: {
				gte: moment().subtract(1, "year").toDate()
			  }
			},
			orderBy: {
			  created: "desc"
			},
			include: {
				items: true
			}
		  });
		return res.json(orders);
};