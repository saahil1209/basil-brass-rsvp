import EmailReplyParser from "email-reply-parser";

/** Lines that mark the start of quoted earlier mail. Everything from the first match down is dropped. */
const CUT_MARKERS: readonly RegExp[] = [
  /^-{2,}\s*Original Message\s*-{2,}/i,
  /^-{2,}\s*Forwarded message\s*-{2,}/i,
  /^_{10,}\s*$/,
  /^From:\s.+/i,
  /^Sent from my\s/i,
  /^Get Outlook for\s/i,
  /^Le .+ a écrit\s*:/i,
];

/** "On Mon, 1 Dec 2026 at 10:00, Basil & Brass <x@gmail.com> wrote:" — Gmail sometimes wraps it over two lines. */
const ON_WROTE_SINGLE = /^On\s.+wrote:\s*$/i;
const ON_WROTE_START = /^On\s.+/i;
const WROTE_END = /wrote:\s*$/i;

function cutIndex(lines: readonly string[]): number {
  for (let i = 0; i < lines.length; i += 1) {
    const line = (lines[i] ?? "").trim();
    if (ON_WROTE_SINGLE.test(line)) return i;
    if (ON_WROTE_START.test(line) && WROTE_END.test((lines[i + 1] ?? "").trim())) return i;
    if (CUT_MARKERS.some((marker) => marker.test(line))) return i;
    if (line.startsWith(">")) return i;
  }
  return lines.length;
}

function unquotedLines(lines: readonly string[]): string {
  return lines
    .filter((line) => {
      const t = line.trim();
      return !t.startsWith(">") && !ON_WROTE_SINGLE.test(t) && !WROTE_END.test(t) && !ON_WROTE_START.test(t);
    })
    .join("\n");
}

function safeLibraryParse(text: string): string {
  try {
    return new EmailReplyParser().read(text).getVisibleText();
  } catch {
    return text;
  }
}

/** Remove quoted earlier messages and signatures, leaving only what the guest just wrote. */
export function stripQuoted(text: string): string {
  const normalised = text.replace(/\r\n/g, "\n").replace(/ /g, " ");
  const lines = normalised.split("\n");
  const topText = lines.slice(0, cutIndex(lines)).join("\n");
  // Bottom-posted reply: nothing above the quote, so keep the unquoted lines below it.
  const ownText = topText.trim() !== "" ? topText : unquotedLines(lines);
  const visible = safeLibraryParse(ownText).trim();
  return (visible || ownText).trim().replace(/\n{3,}/g, "\n\n");
}
