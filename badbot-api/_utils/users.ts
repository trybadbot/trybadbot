import { prisma } from "../base/prisma";
import { Logger } from "../base/logger";
import { isDatabaseUnreachable } from "./httpErrors";

const logger = Logger.get('Users');

interface DiscordUser {
  id: string;
  name: string;
  avatarURL: string;
  discriminator: string;
}

export async function fetchUser(id: string, user?: DiscordUser) {
  const doc = await prisma.user.findUnique({where: {id}});
  if (doc?.id) return doc;

  // create user

  if (user) {
    try {
      return await prisma.user.create({
        data: {
          id: user.id,
          name: user.name,
          avatar: user.avatarURL,
          discriminator: parseInt(user.discriminator),
        },
      });
    } catch (error) {
      logger.error(`Error creating user ${user.id}: ${error}`);

      // Swallowing this returned undefined, and the caller's next write then failed on a missing row
      // — so a database outage surfaced to the OAuth callback as a credential problem (401) instead
      // of an outage (503). Anything the caller did wrong still falls through to undefined.
      if (isDatabaseUnreachable(error)) throw error;
    }
  }

  return undefined;
}

