import postgres from "postgres";
import type { SqlExecutor } from "./sql";

type Sql = postgres.Sql | postgres.TransactionSql;

function wrap(sql: Sql): SqlExecutor {
  return {
    async query<T extends Record<string, unknown>>(text: string, params: readonly unknown[] = []): Promise<T[]> {
      const rows = await sql.unsafe(text, params as postgres.ParameterOrJSON<never>[]);
      return rows as unknown as T[];
    },
    async transaction<R>(fn: (tx: SqlExecutor) => Promise<R>): Promise<R> {
      if (!("begin" in sql)) return fn(wrap(sql));
      return (await sql.begin((tx) => fn(wrap(tx)))) as R;
    },
  };
}

let cached: SqlExecutor | null = null;

/** One small pool per serverless instance. prepare:false keeps it compatible with Supabase's pooler. */
export function getDb(databaseUrl: string): SqlExecutor {
  if (cached) return cached;
  const sql = postgres(databaseUrl, { max: 3, prepare: false, idle_timeout: 20, connect_timeout: 10 });
  cached = wrap(sql);
  return cached;
}
