import type { OutboxKind } from "../db/types";

/**
 * Branded HTML version of an email, built from its plain-text body at send time.
 * The text body stays the source of truth (it is what's stored, graded and quoted back);
 * this only dresses it up. Email-client safe: tables, inline styles, no external assets.
 */
export interface HtmlEmailInput {
  readonly kind: OutboxKind;
  readonly eventCode: string;
  readonly eventName: string;
  readonly text: string;
}

/** Kinds that stay plain text: the final report's exact format is the contract. */
const TEXT_ONLY: ReadonlySet<OutboxKind> = new Set(["final"]);
const GUEST_REPLY_KINDS: ReadonlySet<OutboxKind> = new Set(["invite", "reminder", "clarification"]);

const COLOR = {
  page: "#f4efe6",
  card: "#fffdf9",
  line: "#e8dfcf",
  ink: "#2a251e",
  muted: "#7a7064",
  brass: "#9a7328",
  brassSoft: "#f5ecd9",
  alert: "#a3322b",
} as const;

const SERIF = "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif";
const SANS = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,'SF Mono',Menlo,Consolas,monospace";

const NUMBERED = /^\d+\.\s+/;
const BULLET = /^-\s+/;
const FIELD = /^([A-Z][A-Za-z ]{1,20}):\s(.+)$/;
const SIGN_OFF = /^(Warm regards|Kind regards|Best),?$/i;
const PREHEADER_MAX = 140;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function heading(kind: OutboxKind, text: string): string {
  switch (kind) {
    case "invite": return "You're invited";
    case "reminder": return /last reminder/i.test(text) ? "Last call for RSVPs" : "A gentle reminder";
    case "clarification": return "One quick question";
    case "waitlist": return "You're on the waitlist";
    case "escalation": return "A VIP hasn't replied";
    case "rejected": return "Roster not accepted";
    default: return "Basil & Brass";
  }
}

function paragraph(html: string, extra = ""): string {
  return `<p style="margin:0 0 16px;font-family:${SANS};font-size:15px;line-height:1.6;color:${COLOR.ink};${extra}">${html}</p>`;
}

function numberedList(lines: readonly string[]): string {
  const rows = lines.map((line, i) => {
    const label = escapeHtml(line.replace(NUMBERED, ""));
    return `<tr><td width="28" valign="top" style="padding:6px 0;font-family:${SERIF};font-size:16px;font-weight:600;color:${COLOR.brass};">${i + 1}</td>`
      + `<td valign="top" style="padding:6px 0;font-family:${SANS};font-size:15px;line-height:1.5;color:${COLOR.ink};">${label}</td></tr>`;
  });
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:${COLOR.brassSoft};border-radius:10px;"><tr><td style="padding:12px 18px;">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join("")}</table></td></tr></table>`;
}

function bulletList(lines: readonly string[]): string {
  const items = lines.map((l) => `<li style="margin:0 0 6px;">${escapeHtml(l.replace(BULLET, ""))}</li>`).join("");
  return `<ul style="margin:0 0 16px;padding-left:20px;font-family:${SANS};font-size:14px;line-height:1.5;color:${COLOR.ink};">${items}</ul>`;
}

function fieldTable(lines: readonly string[]): string {
  const rows = lines.map((line) => {
    const [, key = "", value = ""] = FIELD.exec(line) ?? [];
    return `<tr><td width="96" style="padding:8px 0;border-bottom:1px solid ${COLOR.line};font-family:${SANS};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:${COLOR.muted};">${escapeHtml(key)}</td>`
      + `<td style="padding:8px 0;border-bottom:1px solid ${COLOR.line};font-family:${SANS};font-size:15px;color:${COLOR.ink};">${escapeHtml(value)}</td></tr>`;
  });
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">${rows.join("")}</table>`;
}

function signOff(lines: readonly string[]): string {
  const [first = "", ...rest] = lines;
  const name = `<span style="font-family:${SERIF};font-size:17px;font-weight:600;">${rest.map(escapeHtml).join("<br>")}</span>`;
  return paragraph(`${escapeHtml(first)}<br>${name}`, "margin-top:8px;");
}

/** One plain-text paragraph (lines separated by single newlines) as email-safe HTML. */
function renderBlock(block: string): string {
  const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return "";
  if (lines.every((l) => NUMBERED.test(l))) return numberedList(lines);
  if (lines.every((l) => FIELD.test(l))) return fieldTable(lines);
  if (SIGN_OFF.test(lines[0] ?? "")) return signOff(lines);
  const [lead = "", ...tail] = lines;
  if (tail.length > 0 && !BULLET.test(lead) && tail.every((l) => BULLET.test(l))) {
    return paragraph(escapeHtml(lead), "margin-bottom:8px;") + bulletList(tail);
  }
  return paragraph(lines.map(escapeHtml).join("<br>"));
}

function replyHint(): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 0;"><tr>`
    + `<td style="padding:14px 18px;border:1px dashed ${COLOR.line};border-radius:10px;font-family:${SANS};font-size:13px;line-height:1.5;color:${COLOR.muted};">`
    + `<strong style="color:${COLOR.ink};">Just hit Reply.</strong> Answer in your own words; there's no form or link to click.</td></tr></table>`;
}

/** Hidden inbox-preview line: the first sentence after the greeting. */
function preheader(text: string): string {
  const firstBlock = text.split(/\n{2,}/).find((b) => !/^Hi\b/.test(b.trim())) ?? "";
  const firstSentence = firstBlock.split(/(?<=[.!?])\s/)[0] ?? "";
  return `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(firstSentence.slice(0, PREHEADER_MAX))}</div>`;
}

/** The HTML alternative for an email, or null when the kind must stay plain text. */
export function renderEmailHtml(input: HtmlEmailInput): string | null {
  if (TEXT_ONLY.has(input.kind)) return null;
  const isAlert = input.kind === "escalation" || input.kind === "rejected";
  const accent = isAlert ? COLOR.alert : COLOR.brass;
  const title = escapeHtml(heading(input.kind, input.text));
  const body = input.text.split(/\n{2,}/).map(renderBlock).join("");
  const eventParts = [input.eventCode, input.eventName].filter((p) => p.trim().length > 0).map(escapeHtml);
  const eyebrow = eventParts.length > 0 ? eventParts.join(" &middot; ") : "RSVP desk";

  return [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`,
    `<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${title}</title></head>`,
    `<body style="margin:0;padding:0;background:${COLOR.page};">`,
    preheader(input.text),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.page};"><tr><td align="center" style="padding:32px 12px;">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">`,
    `<tr><td style="padding:0 4px 14px;font-family:${SERIF};font-size:18px;font-weight:600;color:${COLOR.ink};">Basil <span style="color:${COLOR.brass};">&amp;</span> Brass</td></tr>`,
    `<tr><td style="background:${COLOR.card};border:1px solid ${COLOR.line};border-radius:14px;padding:30px 30px 26px;">`,
    `<div style="font-family:${MONO};font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${accent};margin:0 0 10px;">${eyebrow}</div>`,
    `<h1 style="margin:0 0 20px;font-family:${SERIF};font-size:26px;line-height:1.2;font-weight:600;color:${COLOR.ink};">${title}</h1>`,
    body,
    GUEST_REPLY_KINDS.has(input.kind) ? replyHint() : "",
    `</td></tr>`,
    `<tr><td style="padding:16px 4px 0;font-family:${SANS};font-size:12px;line-height:1.5;color:${COLOR.muted};">Sent by the Basil &amp; Brass RSVP desk.</td></tr>`,
    `</table></td></tr></table></body></html>`,
  ].join("");
}
