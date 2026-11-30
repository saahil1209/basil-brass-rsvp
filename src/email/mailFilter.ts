import { replyToAddress } from "../replies/addressing";
import { eventTag } from "../messages/subjects";

/**
 * Which inbox mail belongs to the app: anything sent to an active run's plus-address,
 * or with an active run's "[EVENT-ID]" in the subject. Everything else in the mailbox
 * is left alone: never read into the database, never marked read.
 */
export interface MailFilter {
  readonly toAddresses: readonly string[];
  readonly subjectTags: readonly string[];
}

export interface MailHeaders {
  readonly addresses: readonly string[];
  readonly subject: string;
}

interface RunAddressing {
  readonly shortId: string;
  readonly eventCode: string;
}

export function buildMailFilter(account: string, runs: readonly RunAddressing[]): MailFilter {
  const toAddresses = [...new Set(runs.map((r) => replyToAddress(account, r.shortId).toLowerCase()))];
  const subjectTags = [...new Set(runs.map((r) => eventTag(r.eventCode)))];
  return { toAddresses, subjectTags };
}

export function isEmptyFilter(filter: MailFilter): boolean {
  return filter.toAddresses.length === 0 && filter.subjectTags.length === 0;
}

/** Characters with meaning in Gmail search syntax; tags are matched exactly afterwards anyway. */
function searchSafe(text: string): string {
  return text.replace(/["{}()\\]/g, " ").trim();
}

/** Gmail X-GM-RAW query: braces mean OR. Gmail may over-match subjects, so hits are re-checked with matchesFilter. */
export function gmailQuery(filter: MailFilter): string {
  const terms = [
    ...filter.toAddresses.map((a) => `to:${searchSafe(a)}`),
    ...filter.subjectTags.map((t) => `subject:"${searchSafe(t)}"`),
  ];
  return `{${terms.join(" ")}}`;
}

/** Exact check on a message's To/Cc addresses and subject. */
export function matchesFilter(headers: MailHeaders, filter: MailFilter): boolean {
  const addresses = new Set(headers.addresses.map((a) => a.trim().toLowerCase()));
  if (filter.toAddresses.some((a) => addresses.has(a))) return true;
  const subject = headers.subject.toLowerCase();
  return filter.subjectTags.some((t) => subject.includes(t.toLowerCase()));
}
