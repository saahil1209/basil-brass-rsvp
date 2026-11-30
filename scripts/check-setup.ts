/**
 * Checks each credential against the real service without sending email or changing data.
 * Usage: npm run check:setup   (reads .env.local)
 */
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import postgres from "postgres";
import { withQueryTimeout } from "../src/db/client";
import { readEnv } from "../src/lib/env";
import { createLlmReader } from "../src/replies/llmReader";

const REQUIRED_TABLES = ["runs", "guests", "outbox", "inbound", "rejected_uploads", "tick_lock"];
const TIMEOUT_MS = 20_000;
const CONCURRENT_QUERIES = 6;
const CONCURRENCY_TIMEOUT_MS = 10_000;

type Check = () => Promise<string>;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const env = readEnv();

const checkDatabase: Check = async () => {
  if (!env.databaseUrl) throw new Error("DATABASE_URL is empty");
  const sql = postgres(env.databaseUrl, { max: 1, prepare: false, connect_timeout: TIMEOUT_MS / 1000 });
  try {
    const rows = await sql<{ table_name: string }[]>`
      select table_name from information_schema.tables where table_schema = 'public'`;
    const present = new Set(rows.map((r) => r.table_name));
    const missing = REQUIRED_TABLES.filter((t) => !present.has(t));
    if (missing.length > 0) throw new Error(`connected, but tables are missing: ${missing.join(", ")} (run the migration)`);
    try {
      await Promise.all(
        Array.from({ length: CONCURRENT_QUERIES }, (_, i) => withQueryTimeout(sql.unsafe("select $1::int as n", [i]), CONCURRENCY_TIMEOUT_MS)),
      );
    } catch {
      const port = new URL(env.databaseUrl).port;
      throw new Error(
        `connected, but ${CONCURRENT_QUERIES} overlapping queries stalled (port ${port}). ` +
          "Use Supabase's Session pooler string (port 5432) instead of the Transaction pooler (6543).",
      );
    }
    return `connected; all ${REQUIRED_TABLES.length} tables present; ${CONCURRENT_QUERIES} concurrent queries OK`;
  } finally {
    await sql.end({ timeout: 5 });
  }
};

const checkSmtp: Check = async () => {
  if (!env.gmailUser || !env.gmailAppPassword) throw new Error("GMAIL_USER or GMAIL_APP_PASSWORD is empty");
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: env.gmailUser, pass: env.gmailAppPassword },
    connectionTimeout: TIMEOUT_MS,
  });
  await transport.verify();
  transport.close();
  return "logged in to smtp.gmail.com (no email sent)";
};

const checkImap: Check = async () => {
  if (!env.gmailUser || !env.gmailAppPassword) throw new Error("GMAIL_USER or GMAIL_APP_PASSWORD is empty");
  const imap = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user: env.gmailUser, pass: env.gmailAppPassword },
    logger: false,
    socketTimeout: TIMEOUT_MS,
  });
  await imap.connect();
  try {
    const status = await imap.status("INBOX", { messages: true, unseen: true });
    if (!status) throw new Error("logged in, but could not read INBOX status");
    return `logged in to imap.gmail.com; INBOX has ${status.messages ?? "?"} messages, ${status.unseen ?? "?"} unread (nothing marked read)`;
  } finally {
    await imap.logout().catch(() => undefined);
  }
};

const checkGemini: Check = async () => {
  if (!env.geminiApiKey) throw new Error("GEMINI_API_KEY is empty (replies would use the keyword parser)");
  const errors: string[] = [];
  const reader = createLlmReader({ apiKey: env.geminiApiKey, model: env.geminiModel, onError: (e) => errors.push(message(e)) });
  const result = await reader.read("Yes! Coming with my wife, she's vegetarian.", { clarificationAsked: false });
  if (result.source !== "llm") throw new Error(`fell back to keywords: ${errors.join(" | ")}`);
  if (result.intent !== "attending" || result.plusOnes !== 1) {
    throw new Error(`unexpected reading: ${JSON.stringify(result)}`);
  }
  return `${env.geminiModel} read a sample reply correctly (attending, +1, ${result.dietary.map((d) => d.label).join(", ")})`;
};

async function main(): Promise<void> {
  const checks: [string, Check][] = [
    ["Database", checkDatabase],
    ["Gmail SMTP", checkSmtp],
    ["Gmail IMAP", checkImap],
    ["Gemini", checkGemini],
  ];
  let failed = 0;
  for (const [name, check] of checks) {
    try {
      console.log(`PASS  ${name}: ${await check()}`);
    } catch (error: unknown) {
      failed += 1;
      console.log(`FAIL  ${name}: ${message(error)}`);
    }
  }
  process.exit(failed > 0 ? 1 : 0);
}

void main();
