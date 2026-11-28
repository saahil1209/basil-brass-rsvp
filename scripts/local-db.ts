/** Throwaway local Postgres (PGlite over a socket) for trying the app without Supabase. Port 5544. */
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { readFileSync } from "node:fs";
import path from "node:path";

async function main(): Promise<void> {
  const db = await PGlite.create();
  await db.exec(readFileSync(path.join(import.meta.dirname, "../supabase/migrations/0001_init.sql"), "utf8"));
  const server = new PGLiteSocketServer({ db, port: 5544, host: "127.0.0.1" });
  await server.start();
  console.log("Local DB ready: DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5544/postgres");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
