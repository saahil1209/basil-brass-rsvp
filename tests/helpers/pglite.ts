import { PGlite, type Transaction } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { SqlExecutor } from "@/src/db/sql";

type Queryable = Pick<PGlite, "query"> | Pick<Transaction, "query">;

function wrap(db: Queryable, root: PGlite | null): SqlExecutor {
  return {
    async query<T extends Record<string, unknown>>(text: string, params: readonly unknown[] = []): Promise<T[]> {
      const result = await db.query<T>(text, [...params]);
      return result.rows;
    },
    async transaction<R>(fn: (tx: SqlExecutor) => Promise<R>): Promise<R> {
      if (!root) return fn(wrap(db, null));
      return root.transaction((tx) => fn(wrap(tx, null)));
    },
  };
}

/** A fresh in-process Postgres with the real migration applied. */
export async function createTestDb(): Promise<SqlExecutor> {
  const db = new PGlite();
  const migration = readFileSync(path.join(import.meta.dirname, "../../supabase/migrations/0001_init.sql"), "utf8");
  await db.exec(migration);
  return wrap(db, db);
}
