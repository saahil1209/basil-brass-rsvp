/**
 * Runs the reply eval set through the real LLM reader and reports every mismatch.
 * Costs API calls; not part of `npm test`. Usage: GEMINI_API_KEY=... npm run eval:replies
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { DEFAULT_MODEL } from "../src/lib/env";
import { createLlmReader } from "../src/replies/llmReader";
import type { DietaryCount, ParsedReply } from "../src/domain/types";

interface Case {
  readonly text: string;
  readonly intent: ParsedReply["intent"];
  readonly plusOnes: number | null;
  readonly dietary: readonly DietaryCount[];
}

function dietaryKey(items: readonly DietaryCount[]): string {
  return [...items].map((d) => `${d.label}:${d.count}`).sort().join(", ");
}

async function main(): Promise<void> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("Set GEMINI_API_KEY to run the eval.");
    process.exit(1);
  }
  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  let fallbacks = 0;
  const reader = createLlmReader({ apiKey, model, onError: (e) => { fallbacks += 1; console.error("  LLM error:", e instanceof Error ? e.message : e); } });
  const cases = JSON.parse(readFileSync(path.join(import.meta.dirname, "../evals/replies.json"), "utf8")) as Case[];

  let passed = 0;
  // Free-tier Gemini allows 15 requests a minute: EVAL_DELAY_MS=4500 keeps the eval under it.
  const delayMs = Number(process.env.EVAL_DELAY_MS ?? 0);
  for (const c of cases) {
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    const got = await reader.read(c.text, { clarificationAsked: false });
    const problems: string[] = [];
    if (got.intent !== c.intent) problems.push(`intent ${got.intent} (expected ${c.intent})`);
    if (c.intent === "attending" && got.plusOnes !== c.plusOnes) problems.push(`plus_ones ${got.plusOnes} (expected ${c.plusOnes})`);
    if (c.intent === "attending" && dietaryKey(got.dietary) !== dietaryKey(c.dietary)) {
      problems.push(`dietary [${dietaryKey(got.dietary)}] (expected [${dietaryKey(c.dietary)}])`);
    }
    if (problems.length === 0) passed += 1;
    else console.log(`MISMATCH  "${c.text}"\n          ${problems.join("; ")}  [${got.source}: ${got.reason}]`);
  }
  console.log(`\n${passed}/${cases.length} passed on ${model}${fallbacks ? ` (${fallbacks} LLM errors; keyword fallback used)` : ""}`);
  process.exit(passed === cases.length ? 0 : 1);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
