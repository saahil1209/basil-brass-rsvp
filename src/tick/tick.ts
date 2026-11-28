import { randomUUID } from "node:crypto";
import { errorMessage, logError } from "../lib/log";
import { pollInbox } from "./poll";
import { processInbound } from "./process";
import { closeDue, closeRunNow, queueDue } from "./queue";
import { sendPending } from "./send";
import { emptySummary, startBudget, type Budget, type TickDeps, type TickSummary } from "./types";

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
async function withLock(deps: TickDeps, body: (summary: TickSummary, budget: Budget) => Promise<void>): Promise<TickSummary> {
  const summary = emptySummary();
  const budget = startBudget(deps.config.budgetMs);
  const holder = randomUUID();
  if (!(await deps.repo.tryAcquireLock(holder, deps.clock.now(), deps.config.leaseSeconds))) return summary;
  summary.ran = true;
  try {
    await body(summary, budget);
  } finally {
    await deps.repo.releaseLock(holder, deps.clock.now(), summary).catch((error: unknown) => logError("tick.release", error));
  }
  return summary;
}

async function readMail(deps: TickDeps, summary: TickSummary, budget: Budget): Promise<void> {
  await guarded("poll", pollInbox, deps, summary);
  await guarded("process", (d, s) => processInbound(d, s, budget), deps, summary);
}

export async function tick(deps: TickDeps): Promise<TickSummary> {
  return withLock(deps, async (summary, budget) => {
    await readMail(deps, summary, budget);
    await guarded("queue", async (d, s) => queueDue(await d.repo.listActiveRuns(), d, s), deps, summary);
    if (summary.deferredReplies) {
      // Unread replies may have arrived before close; never close on top of them.
      summary.closeDeferred = true;
    } else {
      await guarded("close", async (d, s) => closeDue(await d.repo.listActiveRuns(), d, s), deps, summary);
    }
    await guarded("send", (d, s) => sendPending(d, s, budget), deps, summary);
  });
}

/** Force-close one run now (testing and demo): read pending mail first, then close and send, all under the lock. */
export async function forceClose(deps: TickDeps, runId: string): Promise<TickSummary & { closedRun: boolean }> {
  let closedRun = false;
  const summary = await withLock(deps, async (s, budget) => {
    await readMail(deps, s, budget);
    const run = await deps.repo.getRun(runId);
    if (run && run.status === "active") closedRun = await closeRunNow(run, deps, s);
    await guarded("send", (d, sum) => sendPending(d, sum, budget), deps, s);
  });
  return { ...summary, closedRun };
}
