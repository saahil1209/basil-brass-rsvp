import { applyReply } from "../domain/applyReply";
import type { GuestRow, InboundResult, InboundRow, RunRow } from "../db/types";
import { errorMessage, logError } from "../lib/log";
import { eventCodeFromSubject, messageIdsFrom, plusTagFrom } from "../replies/addressing";
import { stripQuoted } from "../replies/stripQuoted";
import type { Budget, TickDeps, TickSummary } from "./types";

/** Stop reading replies when less than this is left, so close and send still run. */
const PROCESS_RESERVE_MS = 20_000;

interface Match {
  readonly run: RunRow;
  readonly guest: GuestRow;
  readonly via: "thread" | "plus_address" | "subject";
}

/** Match in order: thread headers, plus-address + sender, subject event ID + sender. */
export async function matchInbound(mail: InboundRow, deps: TickDeps): Promise<Match | null> {
  const { repo } = deps;
  const byThread = await repo.findSentByMessageIds(messageIdsFrom(mail.inReplyTo, mail.references));
  if (byThread?.guestId) {
    const [run, guest] = await Promise.all([repo.getRun(byThread.runId), repo.getGuest(byThread.guestId)]);
    if (run && guest) return { run, guest, via: "thread" };
  }

  const tag = plusTagFrom(mail.toAddresses, deps.config.account);
  if (tag && mail.fromEmail) {
    const run = await repo.findRunByShortId(tag);
    const guest = run ? await repo.findGuestByEmail(run.id, mail.fromEmail) : null;
    if (run && guest) return { run, guest, via: "plus_address" };
  }

  const eventCode = eventCodeFromSubject(mail.subject);
  if (eventCode && mail.fromEmail) {
    const found = await repo.findLatestActiveRunForGuest(eventCode, mail.fromEmail);
    if (found) return { ...found, via: "subject" };
  }
  return null;
}

function ignored(outcome: string, match: Match | null = null): InboundResult {
  return { runId: match?.run.id ?? null, guestId: match?.guest.id ?? null, cleanText: null, parsed: null, outcome };
}

async function handleOne(mail: InboundRow, deps: TickDeps): Promise<InboundResult> {
  if (mail.autoKind) return ignored(`ignored:${mail.autoKind}`);
  const match = await matchInbound(mail, deps);
  if (!match) return ignored("ignored:unknown_sender");

  const { run, guest } = match;
  if (run.status === "closed" || mail.receivedAt.getTime() >= run.closesAt.getTime()) return ignored("ignored:after_close", match);
  if (guest.state === "opted_out") return ignored("ignored:opted_out", match);
  if (guest.lastReplyAt && mail.receivedAt.getTime() < guest.lastReplyAt.getTime()) return ignored("ignored:older_than_latest_reply", match);

  const cleanText = stripQuoted(mail.rawText);
  const clarificationAsked = !!guest.clarificationSentAt && mail.receivedAt.getTime() >= guest.clarificationSentAt.getTime();
  const parsed = await deps.reader.read(cleanText, { clarificationAsked });
  const { guest: next, effect } = applyReply(guest, parsed, mail.receivedAt);

  await deps.repo.updateGuest(guest.id, {
    state: next.state,
    plusOnes: next.plusOnes,
    dietary: next.dietary,
    decidedAt: next.decidedAt,
    lastReplyAt: mail.receivedAt,
    clarificationQueuedAt: effect.type === "queue_clarification" ? deps.clock.now() : next.clarificationQueuedAt,
  });
  const outcome = effect.type === "ignored" ? `kept:${guest.state} (${effect.reason})` : `${guest.state}->${next.state} via ${match.via}`;
  return { runId: run.id, guestId: guest.id, cleanText, parsed, outcome };
}

/** Step 3: interpret stored replies, oldest first. One bad message never stops the rest. */
export async function processInbound(deps: TickDeps, summary: TickSummary, budget: Budget): Promise<void> {
  const pending = await deps.repo.listUnprocessedInbound(deps.config.inboundBatch);
  for (const mail of pending) {
    if (budget.remainingMs() < PROCESS_RESERVE_MS) {
      summary.deferredReplies = true;
      return;
    }
    let result: InboundResult;
    try {
      result = await handleOne(mail, deps);
    } catch (error: unknown) {
      logError("process.inbound", error, { inboundId: mail.id });
      summary.errors.push(`inbound ${mail.id}: ${errorMessage(error)}`);
      result = { ...ignored("error"), error: errorMessage(error) };
    }
    await deps.repo.finishInbound(mail.id, result, deps.clock.now());
    summary.processed += 1;
  }
}
