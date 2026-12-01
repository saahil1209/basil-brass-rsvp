import nodemailer from "nodemailer";
import { randomUUID } from "node:crypto";
import type { EmailSender, OutgoingEmail, SendResult } from "./types";

export interface SmtpConfig {
  readonly user: string;
  readonly appPassword: string;
  readonly fromName: string;
}

const SMTP_TIMEOUT_MS = 15_000;

/** Gmail SMTP sender. Sets its own Message-ID so we can match replies to it. */
export function createSmtpSender(config: SmtpConfig): EmailSender {
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    pool: true,
    maxConnections: 1,
    auth: { user: config.user, pass: config.appPassword },
    connectionTimeout: SMTP_TIMEOUT_MS,
    greetingTimeout: SMTP_TIMEOUT_MS,
    socketTimeout: SMTP_TIMEOUT_MS,
  });
  const domain = config.user.split("@")[1] ?? "gmail.com";

  return {
    async send(email: OutgoingEmail): Promise<SendResult> {
      const messageId = `<${randomUUID()}@${domain}>`;
      await transport.sendMail({
        from: { name: config.fromName, address: config.user },
        to: email.to,
        subject: email.subject,
        text: email.text,
        ...(email.html ? { html: email.html } : {}),
        replyTo: email.replyTo,
        messageId,
      });
      return { messageId };
    },
  };
}
