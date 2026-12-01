import type { RunStatus } from "@/src/services/status";
import { Pill, clockTime, preciseTime, type Guest } from "./parts";

type Email = RunStatus["emails"][number];
type Reply = RunStatus["replies"][number];

const MAX_REMINDERS = 2;

const EMAIL_KIND: Record<string, string> = {
  invite: "Invite",
  reminder: "Reminder",
  clarification: "Clarification",
  waitlist: "Waitlist notice",
  escalation: "VIP escalation",
  final: "Final report",
  rejected: "Roster rejected",
};

const INTENT_LABEL: Record<string, string> = {
  attending: "Attending",
  declined: "Declined",
  unclear: "Unclear",
  opt_out: "Opt-out",
};

function emailStatus(status: string): string {
  return status === "pending" ? "pending_email" : status;
}

function SectionHead({ title, count }: { title: string; count?: string }) {
  return (
    <div className="section-head">
      <h2>{title}</h2>
      {count ? <span className="count">{count}</span> : null}
    </div>
  );
}

export function FinalResult({ report }: { report: Email | undefined }) {
  return (
    <section>
      <SectionHead title="Final result" />
      {report ? (
        <div className="receipt enter">
          <div className="row small muted">
            <span>Emailed to <strong style={{ color: "var(--ink)" }}>{report.to}</strong></span>
            <Pill value={emailStatus(report.status)} />
            {report.sentAt ? <span>at {preciseTime(report.sentAt)}</span> : null}
          </div>
          <pre>{report.body}</pre>
        </div>
      ) : <div className="empty">Preparing the final report…</div>}
    </section>
  );
}

function partySize(g: Guest): string {
  const size = g.finalStatus ? g.finalCount ?? 0 : g.state === "attending" ? 1 + g.plusOnes : 0;
  return size > 0 ? String(size) : "–";
}

function GuestRow({ g }: { g: Guest }) {
  return (
    <tr className="enter">
      <td>
        <div className="guest-name">{g.name || "(no name)"}{g.vip ? <span className="vip">VIP</span> : null}</div>
        <div className="guest-sub"><span className="mono">{g.guestId}</span> · {g.email}</div>
      </td>
      <td><Pill value={g.state} /></td>
      <td className="party">{partySize(g)}</td>
      <td>
        {g.dietary.length > 0
          ? <div className="diet">{g.dietary.map((d) => <span key={d.label} className="chip">{d.label} ×{d.count}</span>)}</div>
          : <span className="muted">–</span>}
      </td>
      <td>
        <div className="activity">
          <span>Invited <b>{clockTime(g.inviteSentAt)}</b></span>
          <span>Reminders <b>{g.remindersSent}/{MAX_REMINDERS}</b></span>
          {g.clarificationSentAt ? <span>Asked to clarify <b>{clockTime(g.clarificationSentAt)}</b></span> : null}
        </div>
      </td>
      <td>{g.finalStatus ? <Pill value={g.finalStatus} /> : <span className="muted">At close</span>}</td>
    </tr>
  );
}

export function GuestTable({ guests }: { guests: readonly Guest[] }) {
  return (
    <section>
      <SectionHead title="Guests" count={`${guests.length} on the roster`} />
      <div className="table-wrap">
        <table>
          <thead><tr><th>Guest</th><th>RSVP</th><th>Party</th><th>Dietary</th><th>Activity</th><th>Final</th></tr></thead>
          <tbody>{guests.map((g) => <GuestRow key={g.guestId} g={g} />)}</tbody>
        </table>
      </div>
    </section>
  );
}

function ReplyCard({ r }: { r: Reply }) {
  const reading = r.reading;
  return (
    <article className="reply enter">
      <div className="reply-head">
        <span className="mono">{r.guestId ?? r.from}</span>
        <span>· {preciseTime(r.receivedAt)}</span>
      </div>
      <blockquote>{r.text || <span className="muted">(empty message)</span>}</blockquote>
      <div className="reading">
        {reading ? (
          <>
            <span className="source">Read by {reading.source === "llm" ? "Gemini" : "keyword fallback"}</span>
            <span className="pill plain">{INTENT_LABEL[reading.intent] ?? reading.intent}{reading.plusOnes ? ` · +${reading.plusOnes}` : ""}</span>
            <span className="why">{reading.reason}</span>
          </>
        ) : <span className="source">Waiting to be read</span>}
        <span className="outcome">{r.outcome ?? "queued"}</span>
      </div>
    </article>
  );
}

export function ReplyList({ replies }: { replies: readonly Reply[] }) {
  return (
    <section>
      <SectionHead title="Replies" count={replies.length > 0 ? `${replies.length} received` : undefined} />
      {replies.length === 0
        ? <div className="empty">No replies yet. They appear here within a minute of arriving.</div>
        : <div className="replies">{replies.map((r, i) => <ReplyCard key={`${r.receivedAt}-${i}`} r={r} />)}</div>}
    </section>
  );
}

export function EmailLog({ emails }: { emails: readonly Email[] }) {
  const sent = emails.filter((e) => e.status === "sent").length;
  return (
    <section>
      <SectionHead title="Emails" count={`${sent} of ${emails.length} sent`} />
      <div className="table-wrap">
        <table>
          <thead><tr><th>Type</th><th>To</th><th>Subject</th><th>Status</th><th>Sent</th></tr></thead>
          <tbody>
            {emails.map((e, i) => (
              <tr key={`${e.kind}-${e.to}-${i}`} className="enter">
                <td className="small" style={{ whiteSpace: "nowrap" }}>
                  {EMAIL_KIND[e.kind] ?? e.kind}{e.guestId ? <span className="muted"> · {e.guestId}</span> : null}
                </td>
                <td className="small">{e.to}</td>
                <td className="small"><details><summary>{e.subject}</summary><pre>{e.body}</pre></details></td>
                <td>
                  <Pill value={emailStatus(e.status)} />
                  {e.lastError ? <div className="small muted">{e.lastError}</div> : null}
                </td>
                <td className="small num">{preciseTime(e.sentAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
