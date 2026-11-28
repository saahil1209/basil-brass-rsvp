import { finalizeRun } from "../domain/finalize";
import { clarificationAllowed, isPastClose, reminderToQueue } from "../domain/schedule";
import type { RunRow } from "../db/types";
import { clarificationDraft, closeDrafts, reminderDraft } from "../services/drafts";
import type { TickDeps, TickSummary } from "./types";

async function queueForRun(run: RunRow, deps: TickDeps, summary: TickSummary): Promise<void> {
  const now = deps.clock.now();
  const guests = await deps.repo.listGuests(run.id);
  for (const guest of guests) {
    const k = reminderToQueue(guest, run, now);
    if (k !== null) {
      summary.queued += await deps.repo.enqueue([reminderDraft(run, guest, k)], now);
      await deps.repo.markRemindersQueued(guest.id, k);
    }
    if (guest.clarificationQueuedAt && clarificationAllowed(guest, run, now)) {
      summary.queued += await deps.repo.enqueue([clarificationDraft(run, guest)], now);
    }
  }
}

/** Step 4: queue reminders and clarifications that are due. */
export async function queueDue(runs: readonly RunRow[], deps: TickDeps, summary: TickSummary): Promise<void> {
  const now = deps.clock.now();
  for (const run of runs) if (!isPastClose(run, now)) await queueForRun(run, deps, summary);
}

/** Step 5: close runs past closes_at; allocate seats and queue escalations, waitlist notices and the final report. */
export async function closeDue(runs: readonly RunRow[], deps: TickDeps, summary: TickSummary): Promise<void> {
  const now = deps.clock.now();
  for (const run of runs) {
    if (!isPastClose(run, now)) continue;
    await closeRunNow(run, deps, summary);
  }
}

export async function closeRunNow(run: RunRow, deps: TickDeps, summary: TickSummary): Promise<boolean> {
  const now = deps.clock.now();
  const guests = await deps.repo.listGuests(run.id);
  const outcome = finalizeRun(guests, run.capacity);
  const closed = await deps.repo.closeRun(
    run.id,
    outcome.results.map((r) => ({ guestId: r.guestId, status: r.status, count: r.count })),
    closeDrafts(run, outcome),
    now,
  );
  if (closed) summary.closed += 1;
  return closed;
}
