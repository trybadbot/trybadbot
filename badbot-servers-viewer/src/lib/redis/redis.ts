
import { env } from '$env/dynamic/private'
import { Redis } from 'ioredis'

export const redis = new Redis({
    host: env.REDIS_HOST,
    port: Number(env.REDIS_PORT),
    password: env.REDIS_AUTH,
});
