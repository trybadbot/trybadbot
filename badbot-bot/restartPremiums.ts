import start from "./start";
import { database } from './base/prisma';
import { Premium } from "@prisma/client";
import Logger from '@ayanaware/logger';

const logger = Logger.get();

(async () => {
    const premium = await database.premium.findMany({
        where: {
            n: { gt: 2 },
            end: { gte: new Date() },
            token: { not: null },
        }
    });
    premium.forEach((p: Premium, index: number) => {
        setTimeout(() => {
			logger.info(`Restarting ${p.n}`);
            start(`${p.n}`);

        },index * 1000)

    });
})()
