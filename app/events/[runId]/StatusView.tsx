"use client";

import { useEffect, useState } from "react";
import type { RunStatus } from "@/src/services/status";
import { ThemeSwitch } from "../../ThemeSwitch";
import { Breakdown, Clock, Stat, ago } from "./parts";
import { EmailLog, FinalResult, GuestTable, ReplyList } from "./sections";

const POLL_MS = 5_000;
const CLOCK_MS = 1_000;

type Load = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; data: RunStatus; fetchedAt: number };

function useRunStatus(runId: string): Load {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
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
    return () => {
      active = false;
      clearInterval(poll);
    };
  }, [runId]);
  return load;
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(id);
  }, []);
  return now;
}

function TopBar() {
  return (
    <div className="topbar">
      <div className="brand"><a href="/"><strong>Basil &amp; Brass</strong></a> RSVP desk</div>
      <div className="topbar-actions">
        <ThemeSwitch />
        <a className="muted-link" href="/">New event</a>
      </div>
    </div>
  );
}

export function StatusView({ runId }: { runId: string }) {
  const load = useRunStatus(runId);
  const now = useNow();

  if (load.kind === "loading") {
    return <main className="shell"><TopBar /><p className="muted">Loading event…</p></main>;
  }
  if (load.kind === "error") {
    return (
      <main className="shell narrow">
        <TopBar />
        <div className="notice bad"><h3>{load.message}</h3><p><a href="/">Back to upload</a></p></div>
      </main>
    );
  }

  const { data, fetchedAt } = load;
  const { run, guests } = data;
  const isClosed = run.status === "closed";
  const remaining = Math.max(0, run.secondsToClose - Math.floor((now - fetchedAt) / 1000));
  const replied = guests.filter((g) => g.state !== "pending").length;
  const seatsWanted = guests.filter((g) => g.state === "attending").reduce((sum, g) => sum + 1 + g.plusOnes, 0);
  const headcount = guests.reduce((sum, g) => sum + (g.finalStatus === "ATTENDING" ? g.finalCount ?? 0 : 0), 0);
  const seats = isClosed ? headcount : seatsWanted;
  const vipsWaiting = guests.filter((g) => g.vip && g.state === "pending").length;
  const remindersSent = guests.reduce((sum, g) => sum + g.remindersSent, 0);
  const finalReport = data.emails.find((e) => e.kind === "final");
  const seatsFoot = seats > run.capacity ? `${seats - run.capacity} over capacity; waitlist at close` : `${run.capacity - seats} seats free`;
  const vipFoot = vipsWaiting === 0 ? "Every VIP has replied" : isClosed ? "Host was sent an escalation" : "Escalated to host if no reply by close";

  return (
    <main className="shell stack">
      <TopBar />

      <header className="event-head">
        <div className="eyebrow">
          <span>{run.eventId}</span>
          <span className={`live${isClosed ? " closed" : ""}`}><i className="live-dot" />{isClosed ? "Closed" : "Live"}</span>
        </div>
        <h1>{run.eventName}</h1>
        <div className="meta">
          <span className="chip">Host <strong>{run.hostEmail}</strong></span>
          <span className="chip">Reminders every <strong>{run.reminderMinutes} min</strong></span>
          <span className="chip">Capacity <strong>{run.capacity}</strong></span>
          <span className="chip">Last heartbeat <strong>{ago(data.lastTickAt, now)}</strong></span>
        </div>
      </header>

      <Clock run={run} remainingSeconds={remaining} />

      <div className="stats">
        <Stat label="Replied" value={replied} unit={`/ ${guests.length}`} meter={{ value: replied, max: guests.length }} foot={`${guests.length - replied} still to hear from`} />
        <Stat label={isClosed ? "Final headcount" : "Seats requested"} value={seats} unit={`/ ${run.capacity}`} meter={{ value: seats, max: run.capacity }} foot={seatsFoot} emphasis={isClosed} />
        <Stat label="VIPs waiting" value={vipsWaiting} foot={vipFoot} />
        <Stat label="Reminders sent" value={remindersSent} foot={`Up to 2 per guest, every ${run.reminderMinutes} min`} />
      </div>

      <Breakdown guests={guests} isClosed={isClosed} />

      {isClosed ? <FinalResult report={finalReport} /> : null}
      <GuestTable guests={guests} />
      <ReplyList replies={data.replies} />
      <EmailLog emails={data.emails} />
    </main>
  );
}
