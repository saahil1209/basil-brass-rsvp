import { createRepo } from "../db/repo";
import { getDb } from "../db/client";
import type { Repo } from "../db/types";
import { createImapReceiver } from "../email/imapReceiver";
import { createSmtpSender } from "../email/smtpSender";
import { systemClock } from "../lib/clock";
import { missingSettings, readEnv, type AppEnv } from "../lib/env";
import { logError } from "../lib/log";
import { createKeywordReader, createLlmReader } from "../replies/llmReader";
import { tick } from "../tick/tick";
import { DEFAULT_TICK_CONFIG, type TickDeps, type TickSummary } from "../tick/types";

export class NotConfiguredError extends Error {
  constructor(readonly missing: readonly string[]) {
    super(`Server is not configured: missing ${missing.join(", ")}`);
  }
}

export function getEnv(): AppEnv {
  return readEnv();
}

export function getRepo(env: AppEnv = getEnv()): Repo {
  if (!env.databaseUrl) throw new NotConfiguredError(["DATABASE_URL"]);
  return createRepo(getDb(env.databaseUrl));
}

let cachedDeps: TickDeps | null = null;

export function getTickDeps(env: AppEnv = getEnv()): TickDeps {
  if (cachedDeps) return cachedDeps;
  const missing = missingSettings(env);
  if (missing.length > 0) throw new NotConfiguredError(missing);
  const account = env.gmailUser!;
  const credentials = { user: account, appPassword: env.gmailAppPassword! };
  cachedDeps = {
    repo: getRepo(env),
    sender: createSmtpSender({ ...credentials, fromName: "Basil & Brass RSVP" }),
    receiver: createImapReceiver(credentials),
    reader: env.anthropicApiKey
      ? createLlmReader({ apiKey: env.anthropicApiKey, model: env.anthropicModel, onError: (e) => logError("reader.llm", e) })
      : createKeywordReader(),
    clock: systemClock,
    config: { ...DEFAULT_TICK_CONFIG, account },
  };
  return cachedDeps;
}

/** Run a tick and swallow every error: used as a background backup to the cron. */
export async function runTickSafely(): Promise<TickSummary | null> {
  try {
    return await tick(getTickDeps());
  } catch (error: unknown) {
    logError("tick.background", error);
    return null;
  }
}
