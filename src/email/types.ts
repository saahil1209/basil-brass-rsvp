export interface OutgoingEmail {
  readonly to: string;
  readonly subject: string;
  /** Plain text only; no HTML part is ever sent. */
  readonly text: string;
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
  /** Unseen messages, oldest first. Must not mark them seen. */
  fetchUnseen(limit: number): Promise<RawIncomingEmail[]>;
  /** Mark messages seen once they are safely stored. */
  markSeen(uids: readonly number[]): Promise<void>;
}
