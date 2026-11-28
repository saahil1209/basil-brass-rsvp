import { randomUUID } from "node:crypto";
import type { EmailReceiver, EmailSender, OutgoingEmail, RawIncomingEmail, SendResult } from "./types";

export interface SentEmail extends OutgoingEmail {
  readonly messageId: string;
}

/** In-memory sender for tests. Can be told to fail the next N sends. */
export class FakeEmailSender implements EmailSender {
  readonly sent: SentEmail[] = [];
  private failuresLeft = 0;

  failNext(count: number): void {
    this.failuresLeft = count;
  }

  async send(email: OutgoingEmail): Promise<SendResult> {
    if (this.failuresLeft > 0) {
      this.failuresLeft -= 1;
      throw new Error("simulated SMTP failure");
    }
    const messageId = `<${randomUUID()}@fake.test>`;
    this.sent.push({ ...email, messageId });
    return { messageId };
  }

  to(address: string): SentEmail[] {
    return this.sent.filter((e) => e.to === address);
  }
}

/** In-memory mailbox for tests. */
export class FakeEmailReceiver implements EmailReceiver {
  private nextUid = 1;
  private readonly mails: { raw: RawIncomingEmail; seen: boolean }[] = [];

  deliver(source: string, receivedAt: Date): void {
    this.mails.push({
      raw: { uid: this.nextUid, uidValidity: 1, source: new TextEncoder().encode(source), receivedAt },
      seen: false,
    });
    this.nextUid += 1;
  }

  async fetchUnseen(limit: number): Promise<RawIncomingEmail[]> {
    return this.mails.filter((m) => !m.seen).slice(0, limit).map((m) => m.raw);
  }

  async markSeen(uids: readonly number[]): Promise<void> {
    for (const mail of this.mails) if (mail.raw.uid !== null && uids.includes(mail.raw.uid)) mail.seen = true;
  }
}
