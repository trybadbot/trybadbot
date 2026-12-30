import { PrismaClient } from "@prisma/client";
import configs from "../configs";
import { withConnectionLimits } from "../_utils/prismaUrl";
import { bigIntToNumberMiddleware } from "../_utils/prismaBigInt";

export const prisma = new PrismaClient({
    datasources: {
      db: {
        url: withConnectionLimits(configs.prismaUrl, {
          connection_limit: configs.prisma.connectionLimit,
          pool_timeout: configs.prisma.poolTimeout,
        }),
      },
    },
  });

// Credits are BigInt columns; every model result reaches the app as a plain number. See prismaBigInt.ts.
prisma.$use(bigIntToNumberMiddleware);
