"use client";

import { useEffect, useState } from "react";
import type { RunStatus } from "@/src/services/status";

const POLL_MS = 5_000;

type Load = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; data: RunStatus; fetchedAt: number };

const STATE_TONE: Record<string, string> = {
  attending: "ok", ATTENDING: "ok",
  declined: "dim", DECLINED: "dim", opted_out: "bad",
  unclear: "warn", unclear_final: "warn", WAITLISTED: "warn",
  pending: "dim", NO_REPLY: "bad",
  sent: "ok", pending_: "dim", closed: "dim", active: "ok", sending: "warn", failed: "bad", skipped: "dim",
};

function Pill({ value }: { value: string }) {
  return <span className={`pill ${STATE_TONE[value] ?? ""}`}>{value.replace(/_$/, "").replace(/_/g, " ")}</span>;
}

function time(iso: string | null): string {
  return iso ? new Date(iso).toLocaleTimeString() : "–";
}

function countdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function StatusView({ runId }: { runId: string }) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [, setNow] = useState(Date.now());

  useEffect(() => {
    let active = true;
    async function fetchStatus() {
      try {
        const response = await fetch(`/api/events/${runId}`, { cache: "no-store" });
        const body = (await response.json()) as RunStatus | { ok: false; error: string };
        if (!active) return;
        if (!body.ok) setLoad({ kind: "error", message: body.error });
        else setLoad({ kind: "ready", data: body, fetchedAt: Date.now() });
      } catch {
        if (active) setLoad((prev) => (prev.kind === "ready" ? prev : { kind: "error", message: "Could not reach the server." }));
      }
    }
    fetchStatus();
    const poll = setInterval(fetchStatus, POLL_MS);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [runId]);

  if (load.kind === "loading") return <main className="shell"><p className="muted">Loading run…</p></main>;
  if (load.kind === "error") {
    return (
      <main className="shell narrow">
        <div className="notice bad"><h3>{load.message}</h3><p><a href="/">Back to upload</a></p></div>
      </main>
    );
  }

  const { data, fetchedAt } = load;
  const { run } = data;
  const elapsed = Math.floor((Date.now() - fetchedAt) / 1000);
  const remaining = Math.max(0, run.secondsToClose - elapsed);
  const attending = data.guests.filter((g) => g.state === "attending");
  const seatsWanted = attending.reduce((sum, g) => sum + 1 + g.plusOnes, 0);
  const replied = data.guests.filter((g) => g.state !== "pending").length;
  const isClosed = run.status === "closed";
  const totalHeadcount = data.guests.reduce((sum, g) => sum + (g.finalStatus === "ATTENDING" ? g.finalCount ?? 0 : 0), 0);
  const finalReport = data.emails.find((e) => e.kind === "final");

  return (
    <main className="shell stack">
      <div className="brand"><a href="/"><strong>Basil &amp; Brass</strong></a> RSVP desk</div>
      <div>
        <div className="row" style={{ marginBottom: 6 }}>
          <span className="mono muted">[{run.eventId}]</span>
          <Pill value={run.status === "closed" ? "closed" : "active"} />
        </div>
        <h1>{run.eventName}</h1>
        <p className="muted small" style={{ margin: 0 }}>
          Host {run.hostEmail} · reminder every {run.reminderMinutes} min · window {run.windowMinutes} min · started {time(run.startedAt)} · last heartbeat {time(data.lastTickAt)}
        </p>
      </div>

      <div className="stats">
        <div className="stat"><div className="label">{run.status === "closed" ? "Closed at" : "Closes in"}</div><div className="value">{run.status === "closed" ? time(run.closedAt) : countdown(remaining)}</div></div>
        <div className="stat"><div className="label">Replied</div><div className="value">{replied}/{data.guests.length}</div></div>
        {isClosed
          ? <div className="stat"><div className="label">Final headcount</div><div className="value">{totalHeadcount}</div></div>
          : <div className="stat"><div className="label">Seats wanted</div><div className="value">{seatsWanted}</div></div>}
        <div className="stat"><div className="label">Capacity</div><div className="value">{run.capacity}</div></div>
      </div>

      {isClosed && (
        <section>
          <h2>Final result</h2>
          {finalReport ? (
            <>
              <p className="muted small" style={{ margin: 0 }}>
                The report emailed to {finalReport.to} · <Pill value={finalReport.status === "pending" ? "pending_" : finalReport.status} />
                {finalReport.sentAt ? ` at ${time(finalReport.sentAt)}` : ""}
              </p>
              <pre>{finalReport.body}</pre>
            </>
          ) : <p className="muted">Preparing the final report…</p>}
        </section>
      )}

      <section>
        <h2>Guests</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>ID</th><th>Name</th><th>VIP</th><th>State</th><th>+1s</th><th>Dietary</th><th>Invite</th><th>Reminders</th><th>Clarified</th><th>Final</th></tr></thead>
            <tbody>
              {data.guests.map((g) => (
                <tr key={g.guestId}>
                  <td className="mono">{g.guestId}</td>
                  <td>{g.name}<div className="small muted">{g.email}</div></td>
                  <td>{g.vip ? "★" : ""}</td>
                  <td><Pill value={g.state} /></td>
                  <td className="num">{g.state === "attending" ? g.plusOnes : "–"}</td>
                  <td className="small">{g.dietary.map((d) => `${d.label} ×${d.count}`).join(", ") || "–"}</td>
                  <td className="small">{time(g.inviteSentAt)}</td>
                  <td className="num">{g.remindersSent}</td>
                  <td className="small">{time(g.clarificationSentAt)}</td>
                  <td>{g.finalStatus ? <><Pill value={g.finalStatus} /> <span className="num">{g.finalCount}</span></> : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>Replies received</h2>
        {data.replies.length === 0 ? <p className="muted">No replies yet.</p> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Time</th><th>Guest</th><th>Reply</th><th>Read as</th><th>Outcome</th></tr></thead>
              <tbody>
                {data.replies.map((r, i) => (
                  <tr key={`${r.receivedAt}-${i}`}>
                    <td className="small">{time(r.receivedAt)}</td>
                    <td className="mono">{r.guestId ?? r.from}</td>
                    <td className="small" style={{ maxWidth: 320 }}>{r.text}</td>
                    <td className="small">
                      {r.reading ? <>{r.reading.intent}{r.reading.plusOnes !== null ? `, +${r.reading.plusOnes}` : ""} <span className="muted">({r.reading.source})</span><div className="muted">{r.reading.reason}</div></> : "–"}
                    </td>
                    <td className="small mono">{r.outcome ?? "queued"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2>Emails</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Kind</th><th>To</th><th>Subject</th><th>Status</th><th>Sent</th></tr></thead>
            <tbody>
              {data.emails.map((e, i) => (
                <tr key={`${e.subject}-${e.to}-${i}`}>
                  <td className="small">{e.kind}{e.guestId ? <span className="muted"> · {e.guestId}</span> : ""}</td>
                  <td className="small">{e.to}</td>
                  <td className="small">
                    <details><summary>{e.subject}</summary><pre>{e.body}</pre></details>
                  </td>
                  <td><Pill value={e.status === "pending" ? "pending_" : e.status} />{e.lastError ? <div className="small muted">{e.lastError}</div> : null}</td>
                  <td className="small">{time(e.sentAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
