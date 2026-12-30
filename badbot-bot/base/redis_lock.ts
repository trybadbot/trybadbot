import redisLock from 'ioredis-lock';
import { redis } from './redis';
import { Redis } from 'ioredis';

class RedisLockHelper {
  private _redis: Redis;
  private _locks: Map<string, redisLock.Lock>;
  
  constructor(redisInstance: Redis) {
    this._redis = redisInstance;
    this._locks = new Map();
  }

  async holdLock(key: string, timeout: number = 5000, retries: number = 10) {
    const timeoutDuration = timeout;
    const retryDelay = 100;
    const lock = require('ioredis-lock').createLock(this._redis, {
      timeout: timeoutDuration,
      retries: retries,
      delay: retryDelay,
    });

    try {
      await lock.acquire(key);
      this._locks.set(key, lock);
    } catch (err) {
      throw err;
    }
  }

  async releaseLock(key: string) {
    const lock = this._locks.get(key);
	if (!lock) return;

    this._locks.delete(key);
    try {
      await lock.release();
	} catch (err) {
	  // Swallow error; doesn't matter if we can't release the lock
    }
  }
}

const redisLockHandler = new RedisLockHelper(redis);
export default redisLockHandler;
