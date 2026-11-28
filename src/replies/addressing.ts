const SHORT_ID_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
const SHORT_ID_LENGTH = 8;

export function generateShortId(random: () => number = Math.random): string {
  return Array.from({ length: SHORT_ID_LENGTH }, () => SHORT_ID_ALPHABET[Math.floor(random() * SHORT_ID_ALPHABET.length)]).join("");
}

/** account+tag@domain for replies to a run. */
export function replyToAddress(account: string, shortId: string): string {
  const [local, domain] = account.split("@");
  if (!local || !domain) return account;
  return `${local}+${shortId}@${domain}`;
}

/** Find a "+tag" on any of our account's addresses. */
export function plusTagFrom(addresses: string, account: string): string | null {
  const [local, domain] = account.toLowerCase().split("@");
  if (!local || !domain) return null;
  const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escape(local)}\\+([a-z0-9]+)@${escape(domain)}`, "i");
  return pattern.exec(addresses)?.[1]?.toLowerCase() ?? null;
}

/** "[EV-01]" in a subject, ignoring our own "[G004]"-style guest tags. */
export function eventCodeFromSubject(subject: string): string | null {
  const match = /\[([^\]\s]{1,40})\]/.exec(subject);
  return match?.[1] ?? null;
}

export function messageIdsFrom(inReplyTo: string | null, references: string | null): string[] {
  const text = `${inReplyTo ?? ""} ${references ?? ""}`;
  return [...new Set(text.match(/<[^<>\s]+>/g) ?? [])];
}
