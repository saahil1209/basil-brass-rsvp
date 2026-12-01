import type { MailFilter } from "./mailFilter";

export interface OutgoingEmail {
  readonly to: string;
  readonly subject: string;
  /** The plain-text body: always sent, and the source of truth. */
  readonly text: string;
  /** Optional branded HTML alternative built from `text` (never for the final report). */
  readonly html?: string;
  readonly replyTo?: string;
}

export interface SendResult {
  readonly messageId: string;
}

/** Swap the provider by implementing this. Business logic never imports nodemailer. */
export interface EmailSender {
  send(email: OutgoingEmail): Promise<SendResult>;
}

/** A raw message pulled from the mailbox, before any interpretation. */
export interface RawIncomingEmail {
  readonly uid: number | null;
  readonly uidValidity: number | null;
  readonly source: Uint8Array;
  readonly receivedAt: Date;
}

export interface EmailReceiver {
  /** Unseen messages that match the filter, oldest first. Must not mark them seen or touch any other mail. */
  fetchUnseen(limit: number, filter: MailFilter): Promise<RawIncomingEmail[]>;
  /** Mark messages seen once they are safely stored. */
  markSeen(uids: readonly number[]): Promise<void>;
}
