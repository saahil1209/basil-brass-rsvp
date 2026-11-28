import { createHash } from "node:crypto";
import { simpleParser, type AddressObject, type HeaderValue } from "mailparser";
import type { InboundDraft } from "../db/types";
import type { RawIncomingEmail } from "../email/types";
import { classifyInbound } from "./classifyInbound";

function addresses(value: AddressObject | AddressObject[] | undefined): string[] {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.flatMap((a) => a.value.map((v) => (v.address ?? "").toLowerCase())).filter(Boolean);
}

function headerText(value: HeaderValue | undefined): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((v) => String(v)).join(" ");
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && "value" in value) return String((value as { value: unknown }).value);
  return String(value);
}

function htmlToText(html: string): string {
  return html
    .replace(/<(br|\/p|\/div)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/** Parse a raw RFC 822 message into an inbound row. Never throws for odd mail; may throw for unreadable bytes. */
export async function parseRawEmail(raw: RawIncomingEmail, ownAddress: string): Promise<InboundDraft> {
  const parsed = await simpleParser(Buffer.from(raw.source));
  const from = addresses(parsed.from)[0] ?? "";
  const headerMap = new Map<string, string>();
  for (const [key, value] of parsed.headers) headerMap.set(key.toLowerCase(), headerText(value));

  const toList = [
    ...addresses(parsed.to),
    ...addresses(parsed.cc),
    headerMap.get("delivered-to") ?? "",
    headerMap.get("x-original-to") ?? "",
  ].filter(Boolean);
  const subject = parsed.subject ?? "";
  const references = Array.isArray(parsed.references) ? parsed.references.join(" ") : parsed.references ?? null;
  const text = parsed.text ?? (typeof parsed.html === "string" ? htmlToText(parsed.html) : "");
  const messageId = parsed.messageId ?? `<sha256-${createHash("sha256").update(raw.source).digest("hex")}@no-message-id>`;

  return {
    messageId,
    imapUid: raw.uid,
    uidValidity: raw.uidValidity,
    fromEmail: from,
    toAddresses: [...new Set(toList.map((a) => a.toLowerCase()))].join(", "),
    subject,
    inReplyTo: parsed.inReplyTo ?? null,
    references,
    autoKind: classifyInbound({ from, subject, contentType: headerMap.get("content-type") ?? "", headers: headerMap }, ownAddress),
    rawText: text.slice(0, 50_000),
    receivedAt: raw.receivedAt,
  };
}
