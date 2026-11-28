import { dietaryForGuest, type FinalOutcome } from "../domain/finalize";
import type { GuestSnapshot, RunSnapshot } from "../domain/types";
import type { OutboxDraft } from "../db/types";
import { sumDietary } from "../messages/dietary";
import { formatFinalReport } from "../messages/finalReport";
import { subjects } from "../messages/subjects";
import {
  clarificationBody,
  escalationBody,
  inviteBody,
  reminderBody,
  rosterRejectedBody,
  waitlistBody,
} from "../messages/templates";
import type { RosterError } from "../roster/types";

/** Order emails go out at close: escalations, then waitlist notices, then the final headcount. */
export const CLOSE_SEQ = { escalation: 1, waitlist: 2, final: 3 } as const;
/** Within a group, roster order. Keeps the send order deterministic. */
const SEQ_GROUP = 100_000;
const closeSeq = (group: keyof typeof CLOSE_SEQ, rowOrder = 0): number => CLOSE_SEQ[group] * SEQ_GROUP + rowOrder;

export const idempotencyKeys = {
  invite: (runId: string, guestId: string): string => `${runId}:${guestId}:invite`,
  reminder: (runId: string, guestId: string, k: number): string => `${runId}:${guestId}:reminder:${k}`,
  clarification: (runId: string, guestId: string): string => `${runId}:${guestId}:clarification`,
  waitlist: (runId: string, guestId: string): string => `${runId}:${guestId}:waitlist`,
  escalation: (runId: string, guestId: string): string => `${runId}:${guestId}:escalation`,
  final: (runId: string): string => `${runId}:final`,
  rejected: (uploadId: string): string => `rejected:${uploadId}`,
};

export function inviteDrafts(run: RunSnapshot, guests: readonly GuestSnapshot[]): OutboxDraft[] {
  return guests.map((g) => ({
    runId: run.id,
    guestId: g.id,
    kind: "invite",
    seq: g.rowOrder,
    toEmail: g.email,
    subject: subjects.invite(run.eventCode, run.eventName),
    body: inviteBody(g.name, run.eventName),
    idempotencyKey: idempotencyKeys.invite(run.id, g.id),
  }));
}

export function reminderDraft(run: RunSnapshot, guest: GuestSnapshot, k: number): OutboxDraft {
  return {
    runId: run.id,
    guestId: guest.id,
    kind: "reminder",
    reminderNumber: k,
    seq: guest.rowOrder,
    toEmail: guest.email,
    subject: subjects.reminder(run.eventCode, run.eventName),
    body: reminderBody(guest.name, run.eventName, k),
    idempotencyKey: idempotencyKeys.reminder(run.id, guest.id, k),
  };
}

export function clarificationDraft(run: RunSnapshot, guest: GuestSnapshot): OutboxDraft {
  return {
    runId: run.id,
    guestId: guest.id,
    kind: "clarification",
    seq: guest.rowOrder,
    toEmail: guest.email,
    subject: subjects.clarification(run.eventCode, run.eventName),
    body: clarificationBody(guest.name, run.eventName),
    idempotencyKey: idempotencyKeys.clarification(run.id, guest.id),
  };
}

export function finalReportText(outcome: FinalOutcome): string {
  const rows = outcome.results.map((r) => ({ guestCode: r.guestCode, status: r.status, count: r.count }));
  return formatFinalReport(rows, sumDietary(outcome.attending.map(dietaryForGuest)));
}

export function closeDrafts(run: RunSnapshot, outcome: FinalOutcome): OutboxDraft[] {
  const escalations: OutboxDraft[] = outcome.escalations.map((g) => ({
    runId: run.id,
    guestId: g.id,
    kind: "escalation",
    seq: closeSeq("escalation", g.rowOrder),
    toEmail: run.hostEmail,
    subject: subjects.escalation(run.eventCode, g.guestCode),
    body: escalationBody(g, run.eventCode, run.eventName),
    idempotencyKey: idempotencyKeys.escalation(run.id, g.id),
  }));
  const waitlist: OutboxDraft[] = outcome.waitlisted.map((g) => ({
    runId: run.id,
    guestId: g.id,
    kind: "waitlist",
    seq: closeSeq("waitlist", g.rowOrder),
    toEmail: g.email,
    subject: subjects.waitlist(run.eventCode, run.eventName),
    body: waitlistBody(g.name, run.eventName),
    idempotencyKey: idempotencyKeys.waitlist(run.id, g.id),
  }));
  const final: OutboxDraft = {
    runId: run.id,
    guestId: null,
    kind: "final",
    seq: closeSeq("final"),
    toEmail: run.hostEmail,
    subject: subjects.finalHeadcount(run.eventCode),
    body: finalReportText(outcome),
    idempotencyKey: idempotencyKeys.final(run.id),
  };
  return [...escalations, ...waitlist, final];
}

export function rejectedDraft(uploadId: string, eventCode: string | null, hostEmail: string, errors: readonly RosterError[]): OutboxDraft {
  return {
    runId: null,
    guestId: null,
    kind: "rejected",
    toEmail: hostEmail,
    subject: subjects.rosterRejected(eventCode),
    body: rosterRejectedBody(errors),
    idempotencyKey: idempotencyKeys.rejected(uploadId),
  };
}
