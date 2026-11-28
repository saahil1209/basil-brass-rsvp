import type { AutoKind } from "../db/types";

export interface HeaderView {
  readonly from: string;
  readonly subject: string;
  readonly contentType: string;
  readonly headers: ReadonlyMap<string, string>;
}

const BOUNCE_SENDER = /^(mailer-daemon|postmaster|mail-daemon)@/i;
const BOUNCE_SUBJECT = /(delivery status notification|undeliverable|undelivered mail|mail delivery (failed|subsystem)|returned mail|failure notice|delivery failure)/i;
const OOO_SUBJECT = /^(automatic reply|auto(matic)?[\s-]?reply|out of (the )?office|ooo\b|auto:|away:|on leave|vacation)/i;

/** Decide whether a message is a bounce, an out-of-office, our own mail, or a real reply (null). */
export function classifyInbound(view: HeaderView, ownAddress: string): AutoKind {
  const from = view.from.toLowerCase();
  if (ownAddress && from === ownAddress.toLowerCase()) return "self";
  if (BOUNCE_SENDER.test(from) || /multipart\/report/i.test(view.contentType) || BOUNCE_SUBJECT.test(view.subject)) return "bounce";

  const autoSubmitted = view.headers.get("auto-submitted")?.toLowerCase();
  if (autoSubmitted && autoSubmitted !== "no") return "out_of_office";
  if (view.headers.has("x-autoreply") || view.headers.has("x-autorespond") || view.headers.has("x-autoresponse")) return "out_of_office";
  const precedence = view.headers.get("precedence")?.toLowerCase() ?? "";
  if (precedence === "auto_reply" || precedence === "bulk" || precedence === "junk") return "out_of_office";
  if (view.headers.get("x-auto-response-suppress") && OOO_SUBJECT.test(view.subject)) return "out_of_office";
  if (OOO_SUBJECT.test(view.subject.trim())) return "out_of_office";
  return null;
}
