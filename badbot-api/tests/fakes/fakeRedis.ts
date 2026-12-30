import { RATE_LIMIT_SCRIPT } from "../../_utils/creditsApiRateLimit";

interface Entry {
  value: string;
  expiresAtMs: number | null;
}

/**
 * The slice of ioredis the Credits API uses — the one rate-limit script — with TTLs measured against
 * an injected clock. `failing` makes every command reject the way a client past its commandTimeout does.
 */
export class FakeRedis {
  readonly store = new Map<string, Entry>();
  failing = false;
  commands = 0;

  constructor(private readonly clock: () => number) {}

  private live(key: string): Entry | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAtMs !== null && entry.expiresAtMs <= this.clock()) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  private command() {
    this.commands++;
    if (this.failing) throw new Error("Command timed out");
  }

  async eval(script: string, numKeys: number, ...args: Array<string | number>): Promise<number[]> {
    this.command();
    if (script !== RATE_LIMIT_SCRIPT) throw new Error("FakeRedis: unknown script");

    const keys = args.slice(0, numKeys).map(String);
    const ttlSeconds = Number(args[numKeys]);
    return keys.map((key) => {
      const current = this.live(key);
      const count = (current ? Number(current.value) : 0) + 1;
      this.store.set(key, {
        value: String(count),
        expiresAtMs: current ? current.expiresAtMs : this.clock() + ttlSeconds * 1000,
      });
      return count;
    });
  }
}
