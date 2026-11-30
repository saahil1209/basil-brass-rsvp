import type { Repo } from "../db/types";
import type { EmailReceiver, EmailSender } from "../email/types";
import type { Clock } from "../lib/clock";
import type { ReplyReader } from "../replies/llmReader";

export interface TickConfig {
  /** The Gmail account we send from and read replies to. */
  readonly account: string;
  readonly maxSendAttempts: number;
  /** Wall-clock budget for one tick; leftover work carries over. */
  readonly budgetMs: number;
  readonly leaseSeconds: number;
  readonly inboundBatch: number;
  /** A send claimed longer ago than this is assumed to have died mid-flight. */
  readonly staleSendMinutes: number;
  /** After close, a run's mail is still read (and logged as ignored) for this long. */
  readonly lateReplyHours: number;
}

export const DEFAULT_TICK_CONFIG: Omit<TickConfig, "account"> = {
  maxSendAttempts: 3,
  budgetMs: 45_000,
  leaseSeconds: 90,
  inboundBatch: 50,
  staleSendMinutes: 2,
  lateReplyHours: 24,
};

export interface TickDeps {
  readonly repo: Repo;
  readonly sender: EmailSender;
  readonly receiver: EmailReceiver | null;
  readonly reader: ReplyReader;
  readonly clock: Clock;
  readonly config: TickConfig;
}

export interface TickSummary {
  ran: boolean;
  polled: number;
  stored: number;
  processed: number;
  queued: number;
  closed: number;
  sent: number;
  failed: number;
  skipped: number;
  /** True when replies were left for the next tick; closing waits so none are lost. */
  deferredReplies: boolean;
  closeDeferred: boolean;
  errors: string[];
}

export function emptySummary(): TickSummary {
  return { ran: false, polled: 0, stored: 0, processed: 0, queued: 0, closed: 0, sent: 0, failed: 0, skipped: 0, deferredReplies: false, closeDeferred: false, errors: [] };
}

/** Tracks the wall-clock budget independently of the (possibly fake) business clock. */
export interface Budget {
  remainingMs(): number;
}

export function startBudget(totalMs: number): Budget {
  const started = Date.now();
  return { remainingMs: () => totalMs - (Date.now() - started) };
}
