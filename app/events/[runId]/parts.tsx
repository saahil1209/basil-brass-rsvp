import type { RunStatus } from "@/src/services/status";

export type Run = RunStatus["run"];
export type Guest = RunStatus["guests"][number];

type Tone = "ok" | "warn" | "bad" | "dim" | "brass";

const STATE_META: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "No reply yet", tone: "dim" },
  attending: { label: "Attending", tone: "ok" },
  declined: { label: "Declined", tone: "dim" },
  opted_out: { label: "Opted out", tone: "bad" },
  unclear: { label: "Unclear", tone: "warn" },
  unclear_final: { label: "Still unclear", tone: "warn" },
  ATTENDING: { label: "Attending", tone: "ok" },
  DECLINED: { label: "Declined", tone: "dim" },
  WAITLISTED: { label: "Waitlisted", tone: "warn" },
  NO_REPLY: { label: "No reply", tone: "bad" },
  sent: { label: "Sent", tone: "ok" },
  pending_email: { label: "Queued", tone: "dim" },
  sending: { label: "Sending", tone: "warn" },
  failed: { label: "Failed", tone: "bad" },
  skipped: { label: "Skipped", tone: "dim" },
};

export function Pill({ value, plain = false }: { value: string; plain?: boolean }) {
  const meta = STATE_META[value] ?? { label: value.replace(/_/g, " "), tone: "brass" as Tone };
  const toneClass = meta.tone === "brass" ? "" : meta.tone;
  return <span className={`pill ${toneClass}${plain ? " plain" : ""}`}>{meta.label}</span>;
}

export function clockTime(iso: string | null): string {
  return iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "–";
}

export function preciseTime(iso: string | null): string {
  return iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" }) : "–";
}

export function ago(iso: string | null, nowMs: number): string {
  if (!iso) return "never";
  const seconds = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ago` : `${Math.floor(minutes / 60)}h ago`;
}

function countdown(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

/** Countdown to close with a progress track; switches to "closed at" once closed. */
export function Clock({ run, remainingSeconds }: { run: Run; remainingSeconds: number }) {
  const isClosed = run.status === "closed";
  const totalSeconds = Math.max(1, run.windowMinutes * 60);
  const progress = isClosed ? 1 : Math.min(1, Math.max(0, 1 - remainingSeconds / totalSeconds));
  return (
    <section className="clock" aria-label="RSVP window">
      <div className="clock-row">
        <div>
          <div className="clock-label">{isClosed ? "RSVPs closed at" : "RSVPs close in"}</div>
          <div className="clock-value">{isClosed ? preciseTime(run.closedAt) : countdown(remainingSeconds)}</div>
        </div>
        <div className="clock-label">{isClosed ? "Final results below" : `at ${clockTime(run.closesAt)}`}</div>
      </div>
      <div className="track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <div className={`track-fill${isClosed ? " done" : ""}`} style={{ transform: `scaleX(${progress})` }} />
      </div>
      <div className="track-ticks">
        <span>Opened {clockTime(run.startedAt)}</span>
        <span>{run.windowMinutes} min window</span>
      </div>
    </section>
  );
}

export function Meter({ value, max }: { value: number; max: number }) {
  const ratio = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div className={`meter${value > max ? " over" : ""}`} aria-hidden="true">
      <span style={{ transform: `scaleX(${ratio})` }} />
    </div>
  );
}

interface StatProps {
  readonly label: string;
  readonly value: number | string;
  readonly unit?: string;
  readonly foot?: string;
  readonly meter?: { value: number; max: number };
  readonly emphasis?: boolean;
}

export function Stat({ label, value, unit, foot, meter, emphasis = false }: StatProps) {
  return (
    <div className={`stat${emphasis ? " emphasis" : ""}`}>
      <div className="label">{label}</div>
      <div className="value">{value}{unit ? <small>{unit}</small> : null}</div>
      {meter ? <Meter value={meter.value} max={meter.max} /> : null}
      {foot ? <div className="foot">{foot}</div> : null}
    </div>
  );
}

const BREAKDOWN = [
  { key: "attending", label: "Attending", tone: "tone-ok" },
  { key: "declined", label: "Declined", tone: "tone-dim" },
  { key: "unclear", label: "Unclear", tone: "tone-warn" },
  { key: "opted_out", label: "Opted out", tone: "tone-bad" },
  { key: "pending", label: "No reply yet", tone: "tone-pending" },
] as const;

const FINAL_BREAKDOWN = [
  { key: "ATTENDING", label: "Attending", tone: "tone-ok" },
  { key: "WAITLISTED", label: "Waitlisted", tone: "tone-warn" },
  { key: "DECLINED", label: "Declined", tone: "tone-dim" },
  { key: "NO_REPLY", label: "No reply", tone: "tone-bad" },
] as const;

function liveBucket(g: Guest): string {
  return g.state === "unclear_final" ? "unclear" : g.state;
}

/** One bar showing how every guest has answered so far, or their final status once closed. */
export function Breakdown({ guests, isClosed }: { guests: readonly Guest[]; isClosed: boolean }) {
  const groups = isClosed ? FINAL_BREAKDOWN : BREAKDOWN;
  const keyOf = (g: Guest): string => (isClosed ? g.finalStatus ?? "NO_REPLY" : liveBucket(g));
  const counts = groups.map((b) => ({ ...b, count: guests.filter((g) => keyOf(g) === b.key).length }));
  return (
    <section className="breakdown" aria-label="Responses">
      <div className="segments">
        {counts.map((c) => <span key={c.key} className={c.tone} style={{ flexGrow: c.count, flexBasis: 0 }} />)}
      </div>
      <div className="legend">
        {counts.filter((c) => c.count > 0).map((c) => (
          <span key={c.key}><i className={`swatch ${c.tone}`} />{c.label} <b>{c.count}</b></span>
        ))}
      </div>
    </section>
  );
}
