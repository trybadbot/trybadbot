// Postgres connection budget.
//
// index.ts forks one worker per CPU and every worker builds its own PrismaClient, so the pool size is
// multiplied by the worker count before a single bot process is counted. Prisma's default
// (`num_cpus * 2 + 1`) therefore scales with the machine rather than with the database: on a 16-core
// node one API pod alone asks for 16 x 33 connections. Once the fleet crosses Postgres
// `max_connections` the server refuses the next connection, and Prisma reports that as P1001
// "Can't reach database server at <host>:<port>" — indistinguishable, from the outside, from the
// database being down.
const POOL_DEFAULTS: Record<string, string> = {
  // Per worker, not per pod. Raise only against a measured `max_connections`.
  connection_limit: "5",
  // Seconds a query waits for a free connection before failing instead of piling up.
  pool_timeout: "10"
};

/** Appends pool bounds to a Postgres connection string, leaving any key the URL already carries
 *  untouched — an operator tuning PRISMA_URL per environment always wins over the default here. */
export function withConnectionLimits(rawUrl: string, overrides: Record<string, string | undefined> = {}): string {
  if (!/^postgres(ql)?:\/\//i.test(rawUrl)) return rawUrl;

  const queryStart = rawUrl.indexOf("?");
  const present = new Set(new URLSearchParams(queryStart === -1 ? "" : rawUrl.slice(queryStart + 1)).keys());

  // Only ever appended. Rewriting the string through URL/URLSearchParams would re-encode the
  // credentials and the existing query, which a connection string cannot be trusted to survive.
  // Both terms are whole numbers, and only a whole number is taken from the environment: anything
  // else reaches Prisma as an unparseable connection string, which every worker then reports as an
  // initialization failure — a fabricated database outage on a healthy database. A blank env var is
  // an unset one, which is why the fallback is `||`.
  const positiveInteger = (value: string | undefined) => (value && /^\d+$/.test(value.trim()) ? value.trim() : "");

  const additions = Object.keys(POOL_DEFAULTS)
    .filter((key) => !present.has(key))
    .map((key) => ({ key, value: positiveInteger(overrides[key]) || POOL_DEFAULTS[key] }))
    .map(({ key, value }) => `${key}=${value}`);

  if (!additions.length) return rawUrl;

  return `${rawUrl}${queryStart === -1 ? "?" : "&"}${additions.join("&")}`;
}
