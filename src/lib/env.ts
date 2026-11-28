import { z } from "zod";

const optional = z.string().trim().optional().transform((v) => (v ? v : undefined));

const EnvSchema = z.object({
  DATABASE_URL: optional,
  GMAIL_USER: optional,
  GMAIL_APP_PASSWORD: optional,
  ANTHROPIC_API_KEY: optional,
  ANTHROPIC_MODEL: optional,
  TICK_SECRET: optional,
  APP_BASE_URL: optional,
  VERCEL_URL: optional,
});

export const DEFAULT_MODEL = "claude-haiku-5-5";

export interface AppEnv {
  readonly databaseUrl: string | undefined;
  readonly gmailUser: string | undefined;
  readonly gmailAppPassword: string | undefined;
  readonly anthropicApiKey: string | undefined;
  readonly anthropicModel: string;
  readonly tickSecret: string | undefined;
  readonly appBaseUrl: string;
}

export function readEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const env = EnvSchema.parse(source);
  const vercelUrl = env.VERCEL_URL ? `https://${env.VERCEL_URL}` : "";
  return {
    databaseUrl: env.DATABASE_URL,
    gmailUser: env.GMAIL_USER?.toLowerCase(),
    gmailAppPassword: env.GMAIL_APP_PASSWORD?.replace(/\s+/g, ""),
    anthropicApiKey: env.ANTHROPIC_API_KEY,
    anthropicModel: env.ANTHROPIC_MODEL ?? DEFAULT_MODEL,
    tickSecret: env.TICK_SECRET,
    appBaseUrl: env.APP_BASE_URL ?? vercelUrl,
  };
}

/** Names of required settings that are missing, for a clear "not configured" response. */
export function missingSettings(env: AppEnv): string[] {
  const missing: string[] = [];
  if (!env.databaseUrl) missing.push("DATABASE_URL");
  if (!env.gmailUser) missing.push("GMAIL_USER");
  if (!env.gmailAppPassword) missing.push("GMAIL_APP_PASSWORD");
  return missing;
}
