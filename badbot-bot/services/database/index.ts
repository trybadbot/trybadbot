import { Points } from '@prisma/client';
import { database } from '../../base/prisma';
import { redis } from '../../base/redis';
import { invalidateUser } from '../../base/cache_keys';
import { User } from 'eris';

export const databaseService = {
  /** User table */
    users: {
      get: async function (id: string, discordUser?: User) {
        const cacheKey = `users:${id}`;
        const cachedUser = await redis.get(cacheKey);
        if (cachedUser) return JSON.parse(cachedUser);

        let user = await database.user.findUnique({ where: { id } });

        if (!user && discordUser) {
          try {
            user = await database.user.create({
              data: {
                id: discordUser.id,
                name: discordUser.username,
                avatar: discordUser.avatarURL ?? "",
                discriminator: parseInt(discordUser.discriminator) || 0
              }
            });
          } catch (err) {
            console.error(`Error creating new user`, err);
          }
        }

        if (user) {
          await redis.setex(cacheKey, 60 * 30, JSON.stringify(user));
        }

        return user || null;
      },

    update: async function (
      where: Record<string, any>,
      data: Record<string, any>
    ) {
      const result = await database.user.updateMany({ where, data });

      if (where.id && !result.count) {
        // Will trigger the fallback create to insert this user in the database.
        await databaseService.users.get(where.id);
      } else if (where.id) {
        await invalidateUser(where.id);
      } else {
        // Updating by any field other than `id` used to fall into the branch above and delete
        // `users:undefined` — a no-op that left every affected row's cache stale for 30 minutes.
        // Without the ids we cannot target the keys, so re-read the rows we just changed.
        const touched = await database.user.findMany({ where, select: { id: true } });
        await Promise.all(touched.map((u) => invalidateUser(u.id)));
      }

      return {
        count: result?.count ?? result[1]?.modifiedCount,
      };
    },
  },
  /** Points table */
  points: {
    purge: async function (where: { guildId: string; userId?: string }) {
      // TODO: post-migration - remove promise.all
      await database.points.deleteMany({ where });
    },
    // TODO: post-migration - guildId and userId props are not needed
    delete: async function (guildId: string, userId: string) {
      // TODO: post-migration - remove promise.all
      await database.points.delete({ where: { guildId_userId: { guildId, userId } } });
    },

    get: async function (guildId: string, userId: string) {
      // Check current database if entry exists
      const points = await database.points.findUnique({ where: { guildId_userId: { guildId, userId } } });
      // If exists in current data
      return points;
    },

    findMany: {
      execute: async function (guildId: string) {
        const entries = await database.points.findMany({ where: { guildId }, orderBy: { points: 'desc' } });

        const perf = new Map();
        for (let e of entries) {
          perf.set(e.userId, e);
        }


        // Filter will remove any undefined
        return entries.filter((x) => x) as Points[];
      },
    },

    upsert: async function (where: { guildId: string; userId: string }, data: Record<string, any>, increment: boolean) {
      await database.points.upsert({
        where: {
          guildId_userId: {
            guildId: where.guildId,
            userId: where.userId,
          },
        },
        update: {
          points: increment ? { increment: data.points } : data.points,
        },
        create: {
          guildId: where.guildId,
          userId: where.userId,
          points: data.points,
        },
      })
    },
  },
  /** Embeds sent table */
  sentEmbeds: {
    create: async function (messageId: string, guildId: string, channelId: string, embedId: string) {
      await database.sentEmbeds.create({
        data: {
          messageId,
          guildId,
          channelId,
          embedId,
          date: new Date(),
          botnumber: global.botnumber || 1,
        }
      });
    },

    delete: async function (id: string) {
      await database.sentEmbeds.delete({ where: { messageId: id } });
    }
  }
};

export default databaseService;
