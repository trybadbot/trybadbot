import Logger from '@ayanaware/logger';
import bot from '../../base/bot';
import { database } from '../../base/prisma';
import redisLockHandler from '../../base/redis_lock';
import { LockAcquisitionError } from 'ioredis-lock';
import { User } from 'eris';

const logger = Logger.get();
export default async function userUpdateEvent(user: User,oldUser: User){
    if(!user.id) return;
    try {
        await redisLockHandler.holdLock(`userUpdate_${user.id}`, 5000, 0);
        if(oldUser && (oldUser.username !== user.username || oldUser.avatar !== user.avatar || oldUser.discriminator !== user.discriminator) ) {
            if(global.botnumber > 1 && user.id === bot.user.id) {
                await database.premium.update({
                    where: { n: global.botnumber },
                    data: {
                        botid: bot.user.id,
                        avatar: user.staticAvatarURL,
                        discriminator: parseInt(bot.user.discriminator),
                        name: bot.user.username
                    }
                })
            }
            if(user.bot) return;
            await database.user.update({ // DO NOT UPSERT WHILE MIGRATION BE CARFUL
                where: { id: user.id },
                data: {
                    avatar: user.staticAvatarURL,
                    discriminator: parseInt(user.discriminator),
                    name: user.username
                }
            }).catch(() => null); // TODO: Why is this not an upsert, does it need to be, do we need this update at all?
        } 
    } catch(err: any) {
		if (err instanceof LockAcquisitionError) {
			// Lock was not acquired; safe to ignore
			return;
		}

		logger.error("Err updating user, might be not exists? its okay don't upsert");
		logger.error(err);
    } finally {
        await redisLockHandler.releaseLock(`userUpdate_${user.id}`);
    }
}