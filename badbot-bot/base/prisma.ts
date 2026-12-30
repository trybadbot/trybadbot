import { PrismaClient } from '@prisma/client'
import config from "./config";
import { bigIntToNumberMiddleware } from './prisma_bigint';

const database = new PrismaClient({
    datasources: {
        db: {
            url: config.prismaUrl
        }
    }
});

// Credits are BigInt columns; every model result reaches the app as a plain number. See prisma_bigint.ts.
database.$use(bigIntToNumberMiddleware);

export {
    database
}
module.exports = {
    database
}
