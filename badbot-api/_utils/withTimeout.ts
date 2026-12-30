export class StepTimeoutError extends Error {}

/**
 * Converts a promise that may never settle into one that always does. Needed because several
 * clients here can hang rather than error: ioredis queues commands offline until a connection
 * returns, and Prisma has no query timeout.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const guard = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new StepTimeoutError(`${label} exceeded ${ms}ms`)), ms);
  });
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer)) as Promise<T>;
}
