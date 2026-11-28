/** Minimal SQL surface the repository needs, so it can run on postgres.js or PGlite. */
export interface SqlExecutor {
  query<T extends Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<T[]>;
  transaction<R>(fn: (tx: SqlExecutor) => Promise<R>): Promise<R>;
}
