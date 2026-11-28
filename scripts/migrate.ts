/** Apply supabase/migrations/*.sql in order. Usage: DATABASE_URL=... npm run db:migrate */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL");
  const sql = postgres(url, { max: 1, prepare: false });
  const dir = path.join(import.meta.dirname, "../supabase/migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    console.log(`Applying ${file}`);
    await sql.unsafe(readFileSync(path.join(dir, file), "utf8"));
  }
  await sql.end();
  console.log("Done.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
