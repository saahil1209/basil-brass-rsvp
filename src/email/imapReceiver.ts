import { ImapFlow } from "imapflow";
import { gmailQuery, isEmptyFilter, matchesFilter, type MailFilter } from "./mailFilter";
import type { EmailReceiver, RawIncomingEmail } from "./types";

export interface ImapConfig {
  readonly user: string;
  readonly appPassword: string;
}

const IMAP_TIMEOUT_MS = 20_000;

function client(config: ImapConfig): ImapFlow {
  return new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user: config.user, pass: config.appPassword },
    logger: false,
    socketTimeout: IMAP_TIMEOUT_MS,
  });
}

async function withInbox<T>(config: ImapConfig, fn: (imap: ImapFlow, uidValidity: number | null) => Promise<T>): Promise<T> {
  const imap = client(config);
  await imap.connect();
  try {
    const lock = await imap.getMailboxLock("INBOX");
    try {
      const mailbox = imap.mailbox;
      const uidValidity = mailbox && typeof mailbox === "object" ? Number(mailbox.uidValidity) : null;
      return await fn(imap, uidValidity);
    } finally {
      lock.release();
    }
  } finally {
    await imap.logout().catch(() => undefined);
  }
}

/** UIDs of unseen mail whose To/Cc or subject exactly matches the filter, oldest first. */
async function matchingUids(imap: ImapFlow, filter: MailFilter, limit: number): Promise<number[]> {
  const found = await imap.search({ seen: false, gmraw: gmailQuery(filter) }, { uid: true });
  const hits = (Array.isArray(found) ? found : []).sort((a, b) => a - b);
  if (hits.length === 0) return [];
  const matched: number[] = [];
  for await (const msg of imap.fetch(hits, { uid: true, envelope: true }, { uid: true })) {
    const envelope = msg.envelope;
    const addresses = [...(envelope?.to ?? []), ...(envelope?.cc ?? [])].map((a) => a.address ?? "");
    if (matchesFilter({ addresses, subject: envelope?.subject ?? "" }, filter)) matched.push(msg.uid);
  }
  return matched.sort((a, b) => a - b).slice(0, limit);
}

/**
 * Gmail IMAP receiver. Reads only unseen INBOX mail meant for the app (see mailFilter.ts),
 * so a shared inbox's other mail is never stored or marked read. Marking seen is a separate step.
 */
export function createImapReceiver(config: ImapConfig): EmailReceiver {
  return {
    async fetchUnseen(limit: number, filter: MailFilter): Promise<RawIncomingEmail[]> {
      if (isEmptyFilter(filter)) return [];
      return withInbox(config, async (imap, uidValidity) => {
        const uids = await matchingUids(imap, filter, limit);
        if (uids.length === 0) return [];
        const mails: RawIncomingEmail[] = [];
        for await (const msg of imap.fetch(uids, { uid: true, source: true, internalDate: true }, { uid: true })) {
          if (!msg.source) continue;
          const internal = msg.internalDate ? new Date(msg.internalDate) : new Date();
          mails.push({ uid: msg.uid, uidValidity, source: new Uint8Array(msg.source), receivedAt: internal });
        }
        return mails;
      });
    },
    async markSeen(uids: readonly number[]): Promise<void> {
      if (uids.length === 0) return;
      await withInbox(config, async (imap) => {
        await imap.messageFlagsAdd([...uids], ["\\Seen"], { uid: true });
      });
    },
  };
}
