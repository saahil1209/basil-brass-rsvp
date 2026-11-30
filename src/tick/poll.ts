import { buildMailFilter } from "../email/mailFilter";
import { errorMessage, logError } from "../lib/log";
import { parseRawEmail } from "../replies/parseRawEmail";
import type { TickDeps, TickSummary } from "./types";

const MS_PER_HOUR = 3_600_000;

/** Step 2: pull unseen mail meant for an active run, store it raw, then mark it seen. Other mail is never touched. */
export async function pollInbox(deps: TickDeps, summary: TickSummary): Promise<void> {
  if (!deps.receiver) return;
  const closedSince = new Date(deps.clock.now().getTime() - deps.config.lateReplyHours * MS_PER_HOUR);
  const runs = await deps.repo.listRunsReceivingMail(closedSince);
  if (runs.length === 0) return;
  const filter = buildMailFilter(deps.config.account, runs);
  const mails = await deps.receiver.fetchUnseen(deps.config.inboundBatch, filter);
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
