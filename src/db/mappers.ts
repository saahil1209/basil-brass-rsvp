import type { DietaryCount, FinalStatus, GuestState, ParsedReply } from "../domain/types";
import type { AutoKind, GuestRow, InboundRow, OutboxKind, OutboxRow, OutboxStatus, RunRow } from "./types";

type Row = Record<string, unknown>;

function date(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}

function maybeDate(value: unknown): Date | null {
  return value === null || value === undefined ? null : date(value);
}

function str(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}

function maybeStr(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function num(value: unknown): number {
  return Number(value);
}

function maybeNum(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

function json<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export function toRun(r: Row): RunRow {
  return {
    id: str(r.id),
    shortId: str(r.short_id),
    eventCode: str(r.event_code),
    eventName: str(r.event_name),
    capacity: num(r.capacity),
    hostEmail: str(r.host_email),
    reminderMinutes: num(r.reminder_minutes),
    windowMinutes: num(r.window_minutes),
    status: r.status === "closed" ? "closed" : "active",
    startedAt: date(r.started_at),
    closesAt: date(r.closes_at),
    closedAt: maybeDate(r.closed_at),
    createdAt: date(r.created_at),
  };
}

export function toGuest(r: Row): GuestRow {
  return {
    id: str(r.id),
    runId: str(r.run_id),
    guestCode: str(r.guest_code),
    name: str(r.name),
    email: str(r.email),
    isVip: r.is_vip === true,
    rowOrder: num(r.row_order),
    state: str(r.state) as GuestState,
    plusOnes: num(r.plus_ones),
    dietary: json<DietaryCount[]>(r.dietary, []),
    decidedAt: maybeDate(r.decided_at),
    lastReplyAt: maybeDate(r.last_reply_at),
    inviteSentAt: maybeDate(r.invite_sent_at),
    remindersSent: num(r.reminders_sent),
    clarificationQueuedAt: maybeDate(r.clarification_queued_at),
    clarificationSentAt: maybeDate(r.clarification_sent_at),
    finalStatus: (maybeStr(r.final_status) as FinalStatus | null) ?? null,
    finalCount: maybeNum(r.final_count),
  };
}

export function toOutbox(r: Row): OutboxRow {
  const reminderNumber = maybeNum(r.reminder_number);
  return {
    id: str(r.id),
    runId: maybeStr(r.run_id),
    guestId: maybeStr(r.guest_id),
    kind: str(r.kind) as OutboxKind,
    ...(reminderNumber !== null ? { reminderNumber } : {}),
    seq: num(r.seq),
    toEmail: str(r.to_email),
    subject: str(r.subject),
    body: str(r.body),
    idempotencyKey: str(r.idempotency_key),
    status: str(r.status) as OutboxStatus,
    attempts: num(r.attempts),
    messageId: maybeStr(r.message_id),
    claimedAt: maybeDate(r.claimed_at),
    sentAt: maybeDate(r.sent_at),
    lastError: maybeStr(r.last_error),
    createdAt: date(r.created_at),
  };
}

export function toInbound(r: Row): InboundRow {
  return {
    id: str(r.id),
    messageId: str(r.message_id),
    imapUid: maybeNum(r.imap_uid),
    uidValidity: maybeNum(r.uid_validity),
    runId: maybeStr(r.run_id),
    guestId: maybeStr(r.guest_id),
    fromEmail: str(r.from_email),
    toAddresses: str(r.to_addresses),
    subject: str(r.subject),
    inReplyTo: maybeStr(r.in_reply_to),
    references: maybeStr(r.references_header),
    autoKind: (maybeStr(r.auto_kind) as AutoKind) ?? null,
    rawText: str(r.raw_text),
    cleanText: maybeStr(r.clean_text),
    parsed: json<ParsedReply | null>(r.parsed, null),
    receivedAt: date(r.received_at),
    processedAt: maybeDate(r.processed_at),
    outcome: maybeStr(r.outcome),
    error: maybeStr(r.error),
  };
}
