import type { Repo } from "../db/types";

/** Everything the status page shows, as plain JSON. */
export async function runStatus(repo: Repo, runId: string, now: Date) {
  const run = await repo.getRun(runId);
  if (!run) return null;
  const [guests, outbox, inbound, lastTick] = await Promise.all([
    repo.listGuests(runId),
    repo.listOutboxForRun(runId),
    repo.listInboundForRun(runId),
    repo.lastTick(),
  ]);
  const byGuest = new Map(guests.map((g) => [g.id, g.guestCode]));
  return {
    ok: true as const,
    now: now.toISOString(),
    run: {
      id: run.id,
      shortId: run.shortId,
      eventId: run.eventCode,
      eventName: run.eventName,
      capacity: run.capacity,
      hostEmail: run.hostEmail,
      reminderMinutes: run.reminderMinutes,
      windowMinutes: run.windowMinutes,
      status: run.status,
      startedAt: run.startedAt.toISOString(),
      closesAt: run.closesAt.toISOString(),
      closedAt: run.closedAt?.toISOString() ?? null,
      secondsToClose: Math.max(0, Math.round((run.closesAt.getTime() - now.getTime()) / 1000)),
    },
    guests: guests.map((g) => ({
      guestId: g.guestCode,
      name: g.name,
      email: g.email,
      vip: g.isVip,
      state: g.state,
      plusOnes: g.plusOnes,
      dietary: g.dietary,
      decidedAt: g.decidedAt?.toISOString() ?? null,
      inviteSentAt: g.inviteSentAt?.toISOString() ?? null,
      remindersSent: g.remindersSent,
      clarificationSentAt: g.clarificationSentAt?.toISOString() ?? null,
      finalStatus: g.finalStatus,
      finalCount: g.finalCount,
    })),
    emails: outbox.map((o) => ({
      kind: o.kind,
      guestId: o.guestId ? byGuest.get(o.guestId) ?? null : null,
      to: o.toEmail,
      subject: o.subject,
      body: o.body,
      status: o.status,
      attempts: o.attempts,
      sentAt: o.sentAt?.toISOString() ?? null,
      lastError: o.lastError,
    })),
    replies: inbound.map((m) => ({
      guestId: m.guestId ? byGuest.get(m.guestId) ?? null : null,
      from: m.fromEmail,
      subject: m.subject,
      receivedAt: m.receivedAt.toISOString(),
      text: m.cleanText ?? m.rawText.slice(0, 500),
      reading: m.parsed,
      outcome: m.outcome,
    })),
    lastTickAt: lastTick.at?.toISOString() ?? null,
  };
}

export type RunStatus = NonNullable<Awaited<ReturnType<typeof runStatus>>>;
