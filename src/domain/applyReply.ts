import type { GuestSnapshot, ParsedReply } from "./types";

/** Above this many companions we treat the reply as unclear rather than trust it. */
export const MAX_PLUS_ONES = 10;

export type ReplyEffect =
  | { readonly type: "updated" }
  | { readonly type: "queue_clarification" }
  | { readonly type: "ignored"; readonly reason: string };

export interface ApplyReplyResult {
  readonly guest: GuestSnapshot;
  readonly effect: ReplyEffect;
}

/** A reply that says "coming" but can't tell us the party size is unclear. */
export function effectiveIntent(reply: ParsedReply): ParsedReply["intent"] {
  if (reply.intent !== "attending") return reply.intent;
  if (reply.plusOnes === null || reply.plusOnes < 0 || reply.plusOnes > MAX_PLUS_ONES) return "unclear";
  if (!Number.isInteger(reply.plusOnes)) return "unclear";
  return "attending";
}

function becomeAttending(guest: GuestSnapshot, reply: ParsedReply, now: Date): GuestSnapshot {
  const wasAttending = guest.state === "attending";
  const dietary = reply.dietary.length > 0 || !wasAttending ? reply.dietary : guest.dietary;
  return {
    ...guest,
    state: "attending",
    plusOnes: reply.plusOnes ?? 0,
    dietary,
    // Seat priority is set when attendance first became clear; a later count update keeps it.
    decidedAt: wasAttending && guest.decidedAt ? guest.decidedAt : now,
  };
}

function handleUnclear(guest: GuestSnapshot, receivedAt: Date): ApplyReplyResult {
  switch (guest.state) {
    case "pending":
      if (guest.clarificationQueuedAt) return { guest: { ...guest, state: "unclear_final" }, effect: { type: "updated" } };
      return { guest: { ...guest, state: "unclear" }, effect: { type: "queue_clarification" } };
    case "unclear": {
      const answersClarification = !!guest.clarificationSentAt && receivedAt.getTime() >= guest.clarificationSentAt.getTime();
      if (answersClarification) return { guest: { ...guest, state: "unclear_final" }, effect: { type: "updated" } };
      return { guest, effect: { type: "ignored", reason: "sent before the clarification was answered" } };
    }
    case "unclear_final":
      return { guest, effect: { type: "ignored", reason: "still unclear after clarification" } };
    default:
      return { guest, effect: { type: "ignored", reason: `unclear reply does not override a clear ${guest.state} answer` } };
  }
}

/**
 * Pure state machine for one inbound reply. `now` is when the reply was received.
 * Callers must only pass replies received before the run closes.
 */
export function applyReply(guest: GuestSnapshot, reply: ParsedReply, now: Date): ApplyReplyResult {
  if (guest.state === "opted_out") return { guest, effect: { type: "ignored", reason: "guest opted out" } };

  switch (effectiveIntent(reply)) {
    case "opt_out":
      return { guest: { ...guest, state: "opted_out", plusOnes: 0, dietary: [], decidedAt: now }, effect: { type: "updated" } };
    case "declined":
      return { guest: { ...guest, state: "declined", plusOnes: 0, dietary: [], decidedAt: now }, effect: { type: "updated" } };
    case "attending":
      return { guest: becomeAttending(guest, reply, now), effect: { type: "updated" } };
    case "unclear":
      return handleUnclear(guest, now);
  }
}
