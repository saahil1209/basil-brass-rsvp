import type { RosterError } from "../roster/types";
import { toGuest, toInbound, toOutbox, toRun } from "./mappers";
import type { SqlExecutor } from "./sql";
import type {
  FinalResultRow,
  GuestRow,
  GuestUpdate,
  InboundDraft,
  InboundResult,
  InboundRow,
  NewGuest,
  NewRun,
  OutboxDraft,
  OutboxRow,
  Repo,
  RunRow,
} from "./types";

const INSERT_CHUNK = 100;
const TICK_LOCK = "tick";

/** "($1,$2,$3),($4,$5,$6)" for multi-row inserts. */
function placeholders(rows: number, columns: number, offset = 0): string {
  return Array.from({ length: rows }, (_, r) => {
    const cells = Array.from({ length: columns }, (_, c) => `$${offset + r * columns + c + 1}`);
    return `(${cells.join(",")})`;
  }).join(",");
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function insertOutbox(db: SqlExecutor, drafts: readonly OutboxDraft[], now: Date): Promise<number> {
  let inserted = 0;
  for (const chunk of chunks(drafts, INSERT_CHUNK)) {
    const params = chunk.flatMap((d) => [
      d.runId, d.guestId, d.kind, d.reminderNumber ?? null, d.seq ?? 0, d.toEmail, d.subject, d.body, d.idempotencyKey, now,
    ]);
    const rows = await db.query(
      `insert into outbox (run_id, guest_id, kind, reminder_number, seq, to_email, subject, body, idempotency_key, created_at)
       values ${placeholders(chunk.length, 10)}
       on conflict (idempotency_key) do nothing returning id`,
      params,
    );
    inserted += rows.length;
  }
  return inserted;
}

async function insertGuests(db: SqlExecutor, runId: string, guests: readonly NewGuest[]): Promise<GuestRow[]> {
  const out: GuestRow[] = [];
  for (const chunk of chunks(guests, INSERT_CHUNK)) {
    const params = chunk.flatMap((g) => [runId, g.guestCode, g.name, g.email, g.isVip, g.rowOrder]);
    const rows = await db.query(
      `insert into guests (run_id, guest_code, name, email, is_vip, row_order) values ${placeholders(chunk.length, 6)} returning *`,
      params,
    );
    out.push(...rows.map(toGuest));
  }
  return out.sort((a, b) => a.rowOrder - b.rowOrder);
}

export function createRepo(db: SqlExecutor): Repo {
  return {
    async createRun(run: NewRun, guests: readonly NewGuest[], buildInvites) {
      return db.transaction(async (tx) => {
        const [row] = await tx.query(
          `insert into runs (short_id, event_code, event_name, capacity, host_email, reminder_minutes, window_minutes, started_at, closes_at, invites_queued_at, created_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$8,$8) returning *`,
          [run.shortId, run.eventCode, run.eventName, run.capacity, run.hostEmail, run.reminderMinutes, run.windowMinutes, run.startedAt, run.closesAt],
        );
        const created = toRun(row!);
        const guestRows = await insertGuests(tx, created.id, guests);
        await insertOutbox(tx, buildInvites(created, guestRows), run.startedAt);
        return created;
      });
    },

    async recordRejectedUpload(eventCode: string | null, hostEmail: string | null, errors: readonly RosterError[], now: Date) {
      await db.query(`insert into rejected_uploads (event_code, host_email, errors, created_at) values ($1,$2,$3::jsonb,$4)`, [
        eventCode, hostEmail, JSON.stringify(errors), now,
      ]);
    },

    async getRun(runId: string) {
      const rows = await db.query(`select * from runs where id = $1`, [runId]);
      return rows[0] ? toRun(rows[0]) : null;
    },

    async listGuests(runId: string) {
      const rows = await db.query(`select * from guests where run_id = $1 order by row_order`, [runId]);
      return rows.map(toGuest);
    },

    async getGuest(guestId: string) {
      const rows = await db.query(`select * from guests where id = $1`, [guestId]);
      return rows[0] ? toGuest(rows[0]) : null;
    },

    async listActiveRuns() {
      const rows = await db.query(`select * from runs where status = 'active' order by closes_at`);
      return rows.map(toRun);
    },

    async listRunsReceivingMail(closedSince: Date) {
      const rows = await db.query(
        `select * from runs where status = 'active' or closed_at >= $1 order by closes_at`,
        [closedSince],
      );
      return rows.map(toRun);
    },

    async listOutboxForRun(runId: string) {
      const rows = await db.query(`select * from outbox where run_id = $1 order by created_at, seq, id`, [runId]);
      return rows.map(toOutbox);
    },

    async listInboundForRun(runId: string) {
      const rows = await db.query(`select * from inbound where run_id = $1 order by received_at`, [runId]);
      return rows.map(toInbound);
    },

    async enqueue(drafts: readonly OutboxDraft[], now: Date) {
      return drafts.length === 0 ? 0 : insertOutbox(db, drafts, now);
    },

    async markRemindersQueued(guestId: string, remindersSent: number) {
      await db.query(`update guests set reminders_sent = greatest(reminders_sent, $2) where id = $1`, [guestId, remindersSent]);
    },

    async releaseStaleSends(staleBefore: Date, maxAttempts: number) {
      await db.query(
        `update outbox set status = case when attempts >= $2 then 'failed' else 'pending' end,
                last_error = 'send did not finish before the function stopped; retrying'
         where status = 'sending' and claimed_at < $1`,
        [staleBefore, maxAttempts],
      );
    },

    async claimNextOutbox(now: Date, maxAttempts: number, notClaimedSince: Date) {
      const rows = await db.query(
        `update outbox set status = 'sending', claimed_at = $1, attempts = attempts + 1
         where id = (
           select o.id from outbox o
           where o.status = 'pending' and o.attempts < $2 and (o.claimed_at is null or o.claimed_at < $3)
             and not (o.kind = 'final' and exists (
               select 1 from outbox e where e.run_id = o.run_id and e.kind in ('escalation', 'waitlist') and e.status in ('pending', 'sending')))
           order by o.created_at, o.seq, o.id
           limit 1
           for update skip locked)
         returning *`,
        [now, maxAttempts, notClaimedSince],
      );
      return rows[0] ? toOutbox(rows[0]) : null;
    },

    async markSent(row: OutboxRow, messageId: string, now: Date) {
      await db.transaction(async (tx) => {
        await tx.query(`update outbox set status = 'sent', message_id = $2, sent_at = $3, last_error = null where id = $1`, [row.id, messageId, now]);
        if (row.guestId && row.kind === "invite") {
          await tx.query(`update guests set invite_sent_at = coalesce(invite_sent_at, $2) where id = $1`, [row.guestId, now]);
        }
        if (row.guestId && row.kind === "clarification") {
          await tx.query(`update guests set clarification_sent_at = coalesce(clarification_sent_at, $2) where id = $1`, [row.guestId, now]);
        }
      });
    },

    async markSendFailed(row: OutboxRow, error: string, maxAttempts: number) {
      await db.query(
        `update outbox set status = case when attempts >= $3 then 'failed' else 'pending' end, last_error = $2 where id = $1`,
        [row.id, error.slice(0, 1000), maxAttempts],
      );
    },

    async markSkipped(row: OutboxRow, reason: string) {
      await db.query(`update outbox set status = 'skipped', last_error = $2 where id = $1`, [row.id, reason]);
    },

    async insertInbound(d: InboundDraft) {
      const rows = await db.query(
        `insert into inbound (message_id, imap_uid, uid_validity, from_email, to_addresses, subject, in_reply_to, references_header, auto_kind, raw_text, received_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (message_id) do nothing returning id`,
        [d.messageId, d.imapUid, d.uidValidity, d.fromEmail, d.toAddresses, d.subject, d.inReplyTo, d.references, d.autoKind, d.rawText, d.receivedAt],
      );
      return rows.length > 0;
    },

    async listUnprocessedInbound(limit: number) {
      const rows = await db.query(`select * from inbound where processed_at is null order by received_at, id limit $1`, [limit]);
      return rows.map(toInbound);
    },

    async finishInbound(inboundId: string, result: InboundResult, now: Date) {
      await db.query(
        `update inbound set run_id = $2, guest_id = $3, clean_text = $4, parsed = $5::jsonb, outcome = $6, error = $7, processed_at = $8 where id = $1`,
        [inboundId, result.runId, result.guestId, result.cleanText, result.parsed ? JSON.stringify(result.parsed) : null, result.outcome, result.error ?? null, now],
      );
    },

    async findSentByMessageIds(messageIds: readonly string[]) {
      if (messageIds.length === 0) return null;
      const list = messageIds.map((_, i) => `$${i + 1}`).join(",");
      const rows = await db.query(
        `select run_id, guest_id from outbox where message_id in (${list}) and run_id is not null order by sent_at desc nulls last limit 1`,
        [...messageIds],
      );
      const row = rows[0];
      return row ? { runId: String(row.run_id), guestId: row.guest_id ? String(row.guest_id) : null } : null;
    },

    async findGuestByEmail(runId: string, email: string) {
      const rows = await db.query(`select * from guests where run_id = $1 and email = $2`, [runId, email.toLowerCase()]);
      return rows[0] ? toGuest(rows[0]) : null;
    },

    async findRunByShortId(shortId: string) {
      const rows = await db.query(`select * from runs where short_id = $1`, [shortId.toLowerCase()]);
      return rows[0] ? toRun(rows[0]) : null;
    },

    async findLatestActiveRunForGuest(eventCode: string, email: string) {
      const rows = await db.query(
        `select r.id as r_id from runs r join guests g on g.run_id = r.id
         where lower(r.event_code) = lower($1) and r.status = 'active' and g.email = $2
         order by r.started_at desc limit 1`,
        [eventCode, email.toLowerCase()],
      );
      const runId = rows[0]?.r_id;
      if (!runId) return null;
      const run = await this.getRun(String(runId));
      const guest = await this.findGuestByEmail(String(runId), email);
      return run && guest ? { run, guest } : null;
    },

    async updateGuest(guestId: string, u: GuestUpdate) {
      await db.query(
        `update guests set state = $2, plus_ones = $3, dietary = $4::jsonb, decided_at = $5, last_reply_at = $6, clarification_queued_at = $7 where id = $1`,
        [guestId, u.state, u.plusOnes, JSON.stringify(u.dietary), u.decidedAt, u.lastReplyAt, u.clarificationQueuedAt],
      );
    },

    async closeRun(runId: string, results: readonly FinalResultRow[], drafts: readonly OutboxDraft[], now: Date) {
      return db.transaction(async (tx) => {
        const closed = await tx.query(`update runs set status = 'closed', closed_at = $2 where id = $1 and status = 'active' returning id`, [runId, now]);
        if (closed.length === 0) return false;
        for (const r of results) {
          await tx.query(`update guests set final_status = $2, final_count = $3 where id = $1`, [r.guestId, r.status, r.count]);
        }
        await insertOutbox(tx, drafts, now);
        return true;
      });
    },

    async tryAcquireLock(holder: string, now: Date, leaseSeconds: number) {
      const until = new Date(now.getTime() + leaseSeconds * 1000);
      await db.query(`insert into tick_lock (name) values ($1) on conflict (name) do nothing`, [TICK_LOCK]);
      const rows = await db.query(
        `update tick_lock set holder = $2, locked_until = $3 where name = $1 and (locked_until < $4 or holder = $2) returning name`,
        [TICK_LOCK, holder, until, now],
      );
      return rows.length > 0;
    },

    async releaseLock(holder: string, now: Date, summary: unknown) {
      await db.query(
        `update tick_lock set holder = null, locked_until = 'epoch', last_tick_at = $3, last_summary = $4::jsonb where name = $1 and holder = $2`,
        [TICK_LOCK, holder, now, JSON.stringify(summary ?? null)],
      );
    },

    async lastTick() {
      const rows = await db.query(`select last_tick_at, last_summary from tick_lock where name = $1`, [TICK_LOCK]);
      const row = rows[0];
      return { at: row?.last_tick_at ? new Date(String(row.last_tick_at instanceof Date ? row.last_tick_at.toISOString() : row.last_tick_at)) : null, summary: row?.last_summary ?? null };
    },
  };
}

export type { RunRow };
