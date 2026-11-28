import { ImapFlow } from "imapflow";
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

/** Gmail IMAP receiver. Reads unseen INBOX mail; marking seen is a separate step. */
export function createImapReceiver(config: ImapConfig): EmailReceiver {
  return {
    async fetchUnseen(limit: number): Promise<RawIncomingEmail[]> {
      return withInbox(config, async (imap, uidValidity) => {
        const found = await imap.search({ seen: false }, { uid: true });
        const uids = (Array.isArray(found) ? found : []).sort((a, b) => a - b).slice(0, limit);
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
