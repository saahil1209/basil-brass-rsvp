import type { GuestRow, OutboxRow, RunRow } from "../db/types";
import type { FinalReportExtras } from "../email/finalReportHtml";
import { renderEmailHtml } from "../email/htmlEmail";
import { errorMessage, logError } from "../lib/log";
import { replyToAddress } from "../replies/addressing";
import type { Budget, TickDeps, TickSummary } from "./types";

/** Guest names and capacity for the host's final report layout (the text report has only guest IDs). */
async function finalReportExtras(deps: TickDeps, run: RunRow): Promise<FinalReportExtras> {
  const guests = await deps.repo.listGuests(run.id);
  return { capacity: run.capacity, guestNames: Object.fromEntries(guests.map((g) => [g.guestCode, g.name])) };
}

/** Time reserved at the end of the budget so a send in progress can finish. */
const SEND_RESERVE_MS = 5_000;

/** Last-moment guard: never email a guest who has since declined, opted out or replied, or after close. */
export function skipReason(row: OutboxRow, run: RunRow | null, guest: GuestRow | null): string | null {
  const guestFacing = row.kind === "invite" || row.kind === "reminder" || row.kind === "clarification";
  if (!guestFacing) return null;
  if (run && run.status === "closed") return "RSVP window closed before this could be sent";
  if (!guest) return null;
  if (guest.state === "opted_out" || guest.state === "declined") return `guest is ${guest.state}`;
  if (row.kind === "reminder" && guest.state !== "pending") return "guest has already replied";
  if (row.kind === "clarification" && guest.state !== "unclear") return "guest has since replied clearly";
  return null;
}

async function sendOne(row: OutboxRow, deps: TickDeps, runs: Map<string, RunRow | null>, summary: TickSummary): Promise<void> {
  let run: RunRow | null = null;
  if (row.runId) {
    if (!runs.has(row.runId)) runs.set(row.runId, await deps.repo.getRun(row.runId));
    run = runs.get(row.runId) ?? null;
  }
  const guest = row.guestId ? await deps.repo.getGuest(row.guestId) : null;
  const reason = skipReason(row, run, guest);
  if (reason) {
    await deps.repo.markSkipped(row, reason);
    summary.skipped += 1;
    return;
  }
  try {
    const replyTo = run ? replyToAddress(deps.config.account, run.shortId) : undefined;
    const html = renderEmailHtml({
      kind: row.kind,
      eventCode: run?.eventCode ?? "",
      eventName: run?.eventName ?? "",
      text: row.body,
      ...(row.kind === "final" && run ? await finalReportExtras(deps, run) : {}),
    });
    const result = await deps.sender.send({
      to: row.toEmail,
      subject: row.subject,
      text: row.body,
      html,
      ...(replyTo ? { replyTo } : {}),
    });
    await deps.repo.markSent(row, result.messageId, deps.clock.now());
    summary.sent += 1;
  } catch (error: unknown) {
    logError("send", error, { outboxId: row.id, kind: row.kind, attempt: row.attempts });
    await deps.repo.markSendFailed(row, errorMessage(error), deps.config.maxSendAttempts);
    summary.failed += 1;
  }
}

/** Step 6: send pending outbox rows in order until the budget runs out. */
export async function sendPending(deps: TickDeps, summary: TickSummary, budget: Budget): Promise<void> {
  const now = deps.clock.now();
  const staleBefore = new Date(now.getTime() - deps.config.staleSendMinutes * 60_000);
  await deps.repo.releaseStaleSends(staleBefore, deps.config.maxSendAttempts);
  const runs = new Map<string, RunRow | null>();
  while (budget.remainingMs() > SEND_RESERVE_MS) {
    // Rows attempted during this tick (claimed at or after `now`) wait for the next tick.
    const row = await deps.repo.claimNextOutbox(deps.clock.now(), deps.config.maxSendAttempts, now);
    if (!row) return;
    await sendOne(row, deps, runs, summary);
  }
}
