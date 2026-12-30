import { Prisma } from "@prisma/client";

export interface FakeUser {
  id: string;
  credits: number;
  blacklist: number;
  [column: string]: unknown;
}

export interface FakeLedgerRow {
  id: string;
  from: string;
  to: string;
  credits: number;
  balance: number;
  to_balance: number;
  tax: number;
  time: Date;
  reason: string | null;
}

function duplicateKey() {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields: (`id`)", {
    code: "P2002",
    clientVersion: "fake",
    meta: { target: ["id"] },
  });
}

// The only raw statements the ledger issues. Pinned so a change to either is a deliberate change here too.
const LOCK_TIMEOUT_SQL = "SET LOCAL lock_timeout = '3s'";
const LOCK_SQL = "SELECT credits, blacklist FROM users WHERE id = ? FOR UPDATE";

const normalise = (strings: TemplateStringsArray) => strings.join("?").replace(/\s+/g, " ").trim();

function lockNotAvailable() {
  return new Prisma.PrismaClientKnownRequestError("Raw query failed. Code: `55P03`. Message: `canceling statement due to lock timeout`", {
    code: "P2010",
    clientVersion: "fake",
    meta: { code: "55P03", message: "canceling statement due to lock timeout" },
  });
}

/**
 * The slice of PrismaClient the Credits API uses, with Postgres' semantics where they matter: the
 * FOR UPDATE select takes a per-user lock held until the transaction ends, a transaction's writes are
 * invisible to others until it commits and are discarded if it throws, and a duplicate ledger id is
 * P2002 — whether it collides at insert or at commit.
 */
export class FakePrisma {
  readonly users = new Map<string, FakeUser>();
  readonly ledger = new Map<string, FakeLedgerRow>();
  /** Runs before each ledger insert, so a test can commit a competing row at the worst moment. */
  onLedgerInsert?: (id: string) => void;
  failLedgerInsert?: Error;
  /** Makes the row lock time out the way Postgres reports a `lock_timeout`. */
  lockTimeout = false;
  /** Every raw statement, in the order transactions issued them. */
  readonly statements: string[] = [];
  transactionsStarted = 0;
  private readonly locks = new Map<string, Promise<void>>();

  /** Rows created by user.createMany, in order — including the ones skipped as duplicates. */
  readonly createAttempts: string[] = [];

  readonly user = {
    findUnique: async ({ where }: { where: { id: string } }) => {
      const row = this.users.get(where.id);
      return row ? { ...row } : null;
    },
    findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
      where.id.in.filter((id) => this.users.has(id)).map((id) => ({ id })),
    // Postgres' INSERT ... ON CONFLICT DO NOTHING, with the schema's defaults for what is not given.
    createMany: async ({ data, skipDuplicates }: { data: Array<Record<string, unknown> & { id: string }>; skipDuplicates?: boolean }) => {
      let count = 0;
      for (const row of data) {
        this.createAttempts.push(row.id);
        if (this.users.has(row.id)) {
          if (!skipDuplicates) throw duplicateKey();
          continue;
        }
        this.users.set(row.id, { credits: 0, blacklist: 0, ...row });
        count++;
      }
      return { count };
    },
  };

  readonly transactions = {
    findUnique: async ({ where }: { where: { id: string } }) => {
      const row = this.ledger.get(where.id);
      return row ? { ...row } : null;
    },
  };

  async $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    this.transactionsStarted++;
    const pendingCredits = new Map<string, number>();
    const pendingLedger: FakeLedgerRow[] = [];
    const releases: Array<() => void> = [];
    const creditsOf = (id: string) => pendingCredits.get(id) ?? this.users.get(id)?.credits;

    const tx = {
      $executeRaw: async (strings: TemplateStringsArray) => {
        const sql = normalise(strings);
        if (sql !== LOCK_TIMEOUT_SQL) throw new Error(`FakePrisma: unexpected SQL: ${sql}`);
        this.statements.push(sql);
        return 0;
      },
      $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = normalise(strings);
        if (sql !== LOCK_SQL) throw new Error(`FakePrisma: unexpected SQL: ${sql}`);
        this.statements.push(sql);
        if (this.lockTimeout) throw lockNotAvailable();
        const id = String(values[0]);
        releases.push(await this.lock(id));
        const row = this.users.get(id);
        // BigInt, as production returns them: its `users.credits` and `users.blacklist` are int8, and a raw
        // query hands back the column's own type rather than the Prisma schema's Int.
        return row ? [{ credits: BigInt(creditsOf(id)!), blacklist: BigInt(row.blacklist) }] : [];
      },
      user: {
        updateMany: async ({ where, data }: { where: { id: string; credits: number }; data: { credits: number } }) => {
          if (!this.users.has(where.id) || creditsOf(where.id) !== where.credits) return { count: 0 };
          pendingCredits.set(where.id, data.credits);
          return { count: 1 };
        },
      },
      transactions: {
        findUnique: async ({ where }: { where: { id: string } }) => {
          const row = pendingLedger.find((r) => r.id === where.id) ?? this.ledger.get(where.id);
          return row ? { ...row } : null;
        },
        create: async ({ data }: { data: FakeLedgerRow }) => {
          this.onLedgerInsert?.(data.id);
          if (this.failLedgerInsert) throw this.failLedgerInsert;
          if (this.ledger.has(data.id) || pendingLedger.some((r) => r.id === data.id)) throw duplicateKey();
          const row = { ...data };
          pendingLedger.push(row);
          return { ...row };
        },
      },
    };

    try {
      const result = await fn(tx);
      for (const row of pendingLedger) if (this.ledger.has(row.id)) throw duplicateKey();
      for (const [id, value] of pendingCredits) this.users.get(id)!.credits = value;
      for (const row of pendingLedger) this.ledger.set(row.id, row);
      return result;
    } finally {
      releases.forEach((release) => release());
    }
  }

  private async lock(id: string): Promise<() => void> {
    while (this.locks.has(id)) await this.locks.get(id);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = () => {
        this.locks.delete(id);
        resolve();
      };
    });
    this.locks.set(id, held);
    return release;
  }
}
