import { errorMessage, logError } from "../lib/log";
import { parseRawEmail } from "../replies/parseRawEmail";
import type { TickDeps, TickSummary } from "./types";

/** Step 2: pull unseen mail, store it raw, then mark it seen. */
export async function pollInbox(deps: TickDeps, summary: TickSummary): Promise<void> {
  if (!deps.receiver) return;
  const mails = await deps.receiver.fetchUnseen(deps.config.inboundBatch);
  summary.polled += mails.length;
  if (mails.length >= deps.config.inboundBatch) summary.deferredReplies = true;
  const handled: number[] = [];
  for (const mail of mails) {
    try {
      const draft = await parseRawEmail(mail, deps.config.account);
      if (await deps.repo.insertInbound(draft)) summary.stored += 1;
      if (mail.uid !== null) handled.push(mail.uid);
    } catch (error: unknown) {
      // Malformed mail: log and skip it so it can never block the tick again.
      logError("poll.parse", error, { uid: mail.uid });
      summary.errors.push(`unreadable message uid ${mail.uid}: ${errorMessage(error)}`);
      if (mail.uid !== null) handled.push(mail.uid);
    }
  }
  await deps.receiver.markSeen(handled);
}
