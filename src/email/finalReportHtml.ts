import { COLOR, MONO, SANS, SERIF, escapeHtml } from "./emailStyle";

/**
 * The host's final report as a designed HTML block, parsed back from the exact plain-text report
 * (REPORT_FORMAT in src/messages/finalReport.ts). The text stays the official version; if it ever
 * fails to parse, the HTML falls back to showing that text verbatim.
 */
export interface FinalReportExtras {
  /** guestCode -> name, for the table. Missing names are simply left out. */
  readonly guestNames?: Readonly<Record<string, string>>;
  readonly capacity?: number;
}

interface GuestLine {
  readonly code: string;
  readonly status: string;
  readonly count: number;
}

interface ParsedReport {
  readonly guests: readonly GuestLine[];
  readonly total: number;
  readonly dietary: readonly { label: string; count: number }[];
}

const GUEST_LINE = /^(.+?) \| (ATTENDING|DECLINED|WAITLISTED|NO_REPLY) \| (\d+)$/;
const TOTAL_LINE = /^Total headcount: (\d+)$/;
const DIETARY_HEADER = "Dietary requirements:";

const STATUS_STYLE: Record<string, { label: string; fg: string; bg: string }> = {
  ATTENDING: { label: "Attending", fg: COLOR.ok, bg: COLOR.okSoft },
  WAITLISTED: { label: "Waitlisted", fg: COLOR.warn, bg: COLOR.warnSoft },
  DECLINED: { label: "Declined", fg: COLOR.muted, bg: COLOR.page },
  NO_REPLY: { label: "No reply", fg: COLOR.alert, bg: COLOR.alertSoft },
};
const STATUS_ORDER = ["ATTENDING", "WAITLISTED", "DECLINED", "NO_REPLY"] as const;

export function parseFinalReport(text: string): ParsedReport | null {
  const lines = text.split("\n").map((l) => l.trim());
  const guests = lines.flatMap((l) => {
    const m = GUEST_LINE.exec(l);
    return m ? [{ code: m[1] ?? "", status: m[2] ?? "", count: Number(m[3]) }] : [];
  });
  const totalMatch = lines.map((l) => TOTAL_LINE.exec(l)).find((m) => m !== null);
  const headerAt = lines.indexOf(DIETARY_HEADER);
  if (guests.length === 0 || !totalMatch || headerAt < 0) return null;
  const dietary = lines.slice(headerAt + 1).filter((l) => l && l !== "None").flatMap((l) => {
    const cut = l.lastIndexOf(": ");
    return cut > 0 ? [{ label: l.slice(0, cut), count: Number(l.slice(cut + 2)) }] : [];
  });
  return { guests, total: Number(totalMatch[1]), dietary };
}

function cell(html: string, style = ""): string {
  return `<td style="padding:10px 0;border-bottom:1px solid ${COLOR.line};font-family:${SANS};font-size:14px;color:${COLOR.ink};${style}">${html}</td>`;
}

function statusPill(status: string): string {
  const s = STATUS_STYLE[status] ?? { label: status, fg: COLOR.muted, bg: COLOR.page };
  return `<span style="display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:600;color:${s.fg};background:${s.bg};">${escapeHtml(s.label)}</span>`;
}

function hero(report: ParsedReport, capacity: number | undefined): string {
  const ofCapacity = capacity ? `<span style="font-family:${SANS};font-size:15px;color:${COLOR.muted};"> of ${capacity} seats</span>` : "";
  const counts = STATUS_ORDER.map((status) => ({ status, n: report.guests.filter((g) => g.status === status).length }))
    .filter((c) => c.n > 0)
    .map((c) => `<span style="display:inline-block;margin:0 14px 6px 0;font-family:${SANS};font-size:13px;color:${COLOR.muted};"><strong style="color:${COLOR.ink};">${c.n}</strong> ${escapeHtml(STATUS_STYLE[c.status]?.label ?? c.status)}</span>`)
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;background:${COLOR.brassSoft};border-radius:12px;"><tr><td style="padding:18px 20px;">`
    + `<div style="font-family:${SANS};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:${COLOR.brass};margin:0 0 4px;">Total headcount</div>`
    + `<div style="font-family:${SERIF};font-size:44px;line-height:1.05;font-weight:600;color:${COLOR.ink};margin:0 0 10px;">${report.total}${ofCapacity}</div>`
    + `<div>${counts}</div></td></tr></table>`;
}

function guestTable(report: ParsedReport, names: Readonly<Record<string, string>>): string {
  const head = `<tr>${["Guest", "Status", "Seats"].map((h, i) => `<td style="padding:0 0 8px;border-bottom:1px solid ${COLOR.line};font-family:${SANS};font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:${COLOR.muted};${i === 2 ? "text-align:right;" : ""}">${h}</td>`).join("")}</tr>`;
  const rows = report.guests.map((g) => {
    const name = names[g.code];
    const who = `<span style="font-family:${MONO};font-size:12px;color:${COLOR.muted};">${escapeHtml(g.code)}</span>${name ? `&nbsp; ${escapeHtml(name)}` : ""}`;
    return `<tr>${cell(who)}${cell(statusPill(g.status))}${cell(String(g.count), `text-align:right;font-family:${SERIF};font-size:16px;`)}</tr>`;
  });
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;">${head}${rows.join("")}</table>`;
}

function dietaryBlock(report: ParsedReport): string {
  const title = `<div style="font-family:${SERIF};font-size:18px;font-weight:600;color:${COLOR.ink};margin:0 0 8px;">Dietary requirements</div>`;
  if (report.dietary.length === 0) {
    return `${title}<p style="margin:0 0 8px;font-family:${SANS};font-size:14px;color:${COLOR.muted};">None reported.</p>`;
  }
  const rows = report.dietary.map((d) => `<tr>${cell(escapeHtml(d.label))}${cell(String(d.count), `text-align:right;font-family:${SERIF};font-size:16px;`)}</tr>`);
  return `${title}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px;">${rows.join("")}</table>`;
}

/** Inner HTML for the final report card. */
export function finalReportBodyHtml(text: string, extras: FinalReportExtras = {}): string {
  const report = parseFinalReport(text);
  if (!report) {
    return `<pre style="margin:0;white-space:pre-wrap;font-family:${MONO};font-size:13px;line-height:1.6;color:${COLOR.ink};">${escapeHtml(text)}</pre>`;
  }
  return hero(report, extras.capacity) + guestTable(report, extras.guestNames ?? {}) + dietaryBlock(report);
}
