export const GUEST_STATES = ["pending", "attending", "declined", "opted_out", "unclear", "unclear_final"] as const;
export type GuestState = (typeof GUEST_STATES)[number];

export const FINAL_STATUSES = ["ATTENDING", "DECLINED", "WAITLISTED", "NO_REPLY"] as const;
export type FinalStatus = (typeof FINAL_STATUSES)[number];

export const REPLY_INTENTS = ["attending", "declined", "unclear", "opt_out"] as const;
export type ReplyIntent = (typeof REPLY_INTENTS)[number];

export interface DietaryCount {
  readonly label: string;
  readonly count: number;
}

export interface ParsedReply {
  readonly intent: ReplyIntent;
  /** null means the number of companions could not be determined. */
  readonly plusOnes: number | null;
  readonly dietary: readonly DietaryCount[];
  readonly reason: string;
  readonly source: "llm" | "keyword";
}

/** The parts of a guest the pure business logic reads and writes. */
export interface GuestSnapshot {
  readonly id: string;
  readonly guestCode: string;
  readonly name: string;
  readonly email: string;
  readonly isVip: boolean;
  readonly rowOrder: number;
  readonly state: GuestState;
  readonly plusOnes: number;
  readonly dietary: readonly DietaryCount[];
  /** When the reply that made attendance clear was received. Drives seat order. */
  readonly decidedAt: Date | null;
  readonly inviteSentAt: Date | null;
  readonly remindersSent: number;
  /** Set when a clarification has been queued; a guest only ever gets one. */
  readonly clarificationQueuedAt: Date | null;
  readonly clarificationSentAt: Date | null;
}

export interface RunSnapshot {
  readonly id: string;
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
