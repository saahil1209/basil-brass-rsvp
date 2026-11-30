import type { DietaryCount, FinalStatus, GuestSnapshot, ParsedReply, RunSnapshot } from "../domain/types";
import type { RosterError } from "../roster/types";

export const OUTBOX_KINDS = ["invite", "reminder", "clarification", "waitlist", "escalation", "final", "rejected"] as const;
export type OutboxKind = (typeof OUTBOX_KINDS)[number];
export type OutboxStatus = "pending" | "sending" | "sent" | "failed" | "skipped";

export interface RunRow extends RunSnapshot {
  readonly status: "active" | "closed";
  readonly closedAt: Date | null;
  readonly createdAt: Date;
}

export interface GuestRow extends GuestSnapshot {
  readonly runId: string;
  readonly lastReplyAt: Date | null;
  readonly finalStatus: FinalStatus | null;
  readonly finalCount: number | null;
}

export interface OutboxDraft {
  readonly runId: string | null;
  readonly guestId: string | null;
  readonly kind: OutboxKind;
  readonly reminderNumber?: number;
  /** Ordering within one tick: escalations, then waitlist notices, then the final report. */
  readonly seq?: number;
  readonly toEmail: string;
  readonly subject: string;
  readonly body: string;
  readonly idempotencyKey: string;
}

export interface OutboxRow extends OutboxDraft {
  readonly id: string;
  readonly status: OutboxStatus;
  readonly attempts: number;
  readonly messageId: string | null;
  readonly claimedAt: Date | null;
  readonly sentAt: Date | null;
  readonly lastError: string | null;
  readonly createdAt: Date;
}

export type AutoKind = "out_of_office" | "bounce" | "self" | null;

export interface InboundDraft {
  readonly messageId: string;
  readonly imapUid: number | null;
  readonly uidValidity: number | null;
  readonly fromEmail: string;
  readonly toAddresses: string;
  readonly subject: string;
  readonly inReplyTo: string | null;
  readonly references: string | null;
  readonly autoKind: AutoKind;
  readonly rawText: string;
  readonly receivedAt: Date;
}

export interface InboundRow extends InboundDraft {
  readonly id: string;
  readonly runId: string | null;
  readonly guestId: string | null;
  readonly cleanText: string | null;
  readonly parsed: ParsedReply | null;
  readonly processedAt: Date | null;
  readonly outcome: string | null;
  readonly error: string | null;
}

export interface InboundResult {
  readonly runId: string | null;
  readonly guestId: string | null;
  readonly cleanText: string | null;
  readonly parsed: ParsedReply | null;
  readonly outcome: string;
  readonly error?: string | null;
}

export interface FinalResultRow {
  readonly guestId: string;
  readonly status: FinalStatus;
  readonly count: number;
}

export interface NewGuest {
  readonly guestCode: string;
  readonly name: string;
  readonly email: string;
  readonly isVip: boolean;
  readonly rowOrder: number;
}

export interface NewRun {
  readonly shortId: string;
  readonly eventCode: string;
  readonly eventName: string;
  readonly capacity: number;
  readonly hostEmail: string;
  readonly reminderMinutes: number;
  readonly windowMinutes: number;
  readonly startedAt: Date;
  readonly closesAt: Date;
}

export interface GuestUpdate {
  readonly state: GuestSnapshot["state"];
  readonly plusOnes: number;
  readonly dietary: readonly DietaryCount[];
  readonly decidedAt: Date | null;
  readonly lastReplyAt: Date | null;
  readonly clarificationQueuedAt: Date | null;
}

/** Everything the app needs from storage. Business logic depends on this, not on SQL. */
export interface Repo {
  createRun(
    run: NewRun,
    guests: readonly NewGuest[],
    buildInvites: (run: RunRow, guests: readonly GuestRow[]) => OutboxDraft[],
  ): Promise<RunRow>;
  recordRejectedUpload(eventCode: string | null, hostEmail: string | null, errors: readonly RosterError[], now: Date): Promise<void>;

  getRun(runId: string): Promise<RunRow | null>;
  listGuests(runId: string): Promise<GuestRow[]>;
  getGuest(guestId: string): Promise<GuestRow | null>;
  listActiveRuns(): Promise<RunRow[]>;
  /** Active runs plus runs closed at or after `closedSince`, whose late replies are still logged. */
  listRunsReceivingMail(closedSince: Date): Promise<RunRow[]>;
  listOutboxForRun(runId: string): Promise<OutboxRow[]>;
  listInboundForRun(runId: string): Promise<InboundRow[]>;

  enqueue(drafts: readonly OutboxDraft[], now: Date): Promise<number>;
  markRemindersQueued(guestId: string, remindersSent: number): Promise<void>;
  releaseStaleSends(staleBefore: Date, maxAttempts: number): Promise<void>;
  /** Oldest sendable row; rows claimed at or after `notClaimedSince` are left for a later tick. */
  claimNextOutbox(now: Date, maxAttempts: number, notClaimedSince: Date): Promise<OutboxRow | null>;
  markSent(row: OutboxRow, messageId: string, now: Date): Promise<void>;
  markSendFailed(row: OutboxRow, error: string, maxAttempts: number): Promise<void>;
  markSkipped(row: OutboxRow, reason: string): Promise<void>;

  insertInbound(draft: InboundDraft): Promise<boolean>;
  listUnprocessedInbound(limit: number): Promise<InboundRow[]>;
  finishInbound(inboundId: string, result: InboundResult, now: Date): Promise<void>;

  findSentByMessageIds(messageIds: readonly string[]): Promise<{ runId: string; guestId: string | null } | null>;
  findGuestByEmail(runId: string, email: string): Promise<GuestRow | null>;
  findRunByShortId(shortId: string): Promise<RunRow | null>;
  findLatestActiveRunForGuest(eventCode: string, email: string): Promise<{ run: RunRow; guest: GuestRow } | null>;
  updateGuest(guestId: string, update: GuestUpdate): Promise<void>;

  /** Atomically mark the run closed, store final statuses and queue close emails. Returns false if already closed. */
  closeRun(runId: string, results: readonly FinalResultRow[], drafts: readonly OutboxDraft[], now: Date): Promise<boolean>;

  tryAcquireLock(holder: string, now: Date, leaseSeconds: number): Promise<boolean>;
  releaseLock(holder: string, now: Date, summary: unknown): Promise<void>;
  lastTick(): Promise<{ at: Date | null; summary: unknown }>;
}
