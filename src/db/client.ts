import postgres from "postgres";
import type { SqlExecutor } from "./sql";

type Sql = postgres.Sql | postgres.TransactionSql;

/** A stuck query fails this step of the tick instead of freezing the whole server. */
export const QUERY_TIMEOUT_MS = 20_000;

export class QueryTimeoutError extends Error {
  constructor(ms: number) {
    super(`database query took longer than ${ms / 1000}s and was cancelled`);
  }
}

interface Cancellable<T> extends PromiseLike<T> {
  cancel(): unknown;
}

/** Resolve with the query, or cancel it and reject after `ms`. */
export async function withQueryTimeout<T>(pending: Cancellable<T>, ms: number = QUERY_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try {
        pending.cancel();
      } catch {
        // The query may already have finished; the timeout error below is what matters.
      }
      reject(new QueryTimeoutError(ms));
    }, ms);
  });
  try {
    return await Promise.race([Promise.resolve(pending), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function wrap(sql: Sql): SqlExecutor {
  return {
    async query<T extends Record<string, unknown>>(text: string, params: readonly unknown[] = []): Promise<T[]> {
      const rows = await withQueryTimeout(sql.unsafe(text, params as postgres.ParameterOrJSON<never>[]));
      return rows as unknown as T[];
    },
    async transaction<R>(fn: (tx: SqlExecutor) => Promise<R>): Promise<R> {
      if (!("begin" in sql)) return fn(wrap(sql));
      return (await sql.begin((tx) => fn(wrap(tx)))) as R;
    },
  };
}

let cached: SqlExecutor | null = null;

/**
 * One small pool per serverless instance. Use Supabase's session pooler (port 5432): postgres.js
 * pipelines overlapping queries, and the transaction pooler (port 6543) stalls on that.
 * prepare:false keeps it compatible with either pooler.
 */
export function getDb(databaseUrl: string): SqlExecutor {
  if (cached) return cached;
  const sql = postgres(databaseUrl, { max: 3, prepare: false, idle_timeout: 20, connect_timeout: 10 });
  cached = wrap(sql);
  return cached;
}
