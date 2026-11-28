import { randomUUID } from "node:crypto";

export interface MailSpec {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly body: string;
  readonly inReplyTo?: string;
  readonly headers?: Record<string, string>;
  readonly messageId?: string;
}

/** Build a raw RFC 822 message as a guest's mail client would send it. */
export function rawMail(spec: MailSpec): string {
  const headers = [
    `From: Guest <${spec.from}>`,
    `To: ${spec.to}`,
    `Subject: ${spec.subject}`,
    `Message-ID: ${spec.messageId ?? `<${randomUUID()}@guest.test>`}`,
    `Date: Tue, 01 Dec 2026 10:00:00 +0000`,
    ...(spec.inReplyTo ? [`In-Reply-To: ${spec.inReplyTo}`, `References: ${spec.inReplyTo}`] : []),
    ...Object.entries(spec.headers ?? {}).map(([k, v]) => `${k}: ${v}`),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
  ];
  return `${headers.join("\r\n")}\r\n\r\n${spec.body.replace(/\n/g, "\r\n")}\r\n`;
}

export function quoted(reply: string): string {
  return `${reply}\n\nOn Tue, 1 Dec 2026 at 15:30, Basil & Brass <rsvp@gmail.com> wrote:\n> Hi,\n> 1. Will you be attending?\n> 2. Will you be bringing anyone?\n`;
}
