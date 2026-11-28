import { randomUUID } from "node:crypto";
import { errorMessage, logError } from "../lib/log";
import { pollInbox } from "./poll";
import { processInbound } from "./process";
import { closeDue, queueDue } from "./queue";
import { sendPending } from "./send";
import { emptySummary, startBudget, type TickDeps, type TickSummary } from "./types";

type Step = (deps: TickDeps, summary: TickSummary) => Promise<void>;

async function guarded(name: string, step: Step, deps: TickDeps, summary: TickSummary): Promise<void> {
  try {
    await step(deps, summary);
  } catch (error: unknown) {
    logError(`tick.${name}`, error);
    summary.errors.push(`${name}: ${errorMessage(error)}`);
  }
}

/**
 * The heartbeat. Idempotent and safe to call as often as you like:
 * lock -> poll IMAP -> process replies -> queue reminders/clarifications -> close runs -> send -> unlock.
 * Each step is isolated, so a failure in one (e.g. IMAP down) doesn't stop the others.
 */
export async function tick(deps: TickDeps): Promise<TickSummary> {
  const summary = emptySummary();
  const budget = startBudget(deps.config.budgetMs);
  const holder = randomUUID();
  if (!(await deps.repo.tryAcquireLock(holder, deps.clock.now(), deps.config.leaseSeconds))) return summary;
  summary.ran = true;
  try {
    await guarded("poll", pollInbox, deps, summary);
    await guarded("process", processInbound, deps, summary);
    await guarded("queue", async (d, s) => queueDue(await d.repo.listActiveRuns(), d, s), deps, summary);
    await guarded("close", async (d, s) => closeDue(await d.repo.listActiveRuns(), d, s), deps, summary);
    await guarded("send", (d, s) => sendPending(d, s, budget), deps, summary);
  } finally {
    await deps.repo.releaseLock(holder, deps.clock.now(), summary).catch((error: unknown) => logError("tick.release", error));
  }
  return summary;
}
