import type { DietaryCount, ParsedReply } from "../domain/types";
import { DIETARY_LABELS, normaliseDietaryLabel } from "../messages/dietary";

const OPT_OUT = /\b(stop (emailing|e-mailing|sending|contacting|messaging)|unsubscribe|remove me|take me off|don'?t (email|e-mail|contact|message) me|do not (email|e-mail|contact) me|leave me alone|opt(ed)?[\s-]?out|no more emails)\b/;
const DECLINE = /\b(can'?t|cannot|can not|won'?t|will not|unable to|not able to)\s+(make it|come|attend|join|be there|go)\b|\b(not (coming|attending|joining)|regret(fully)?|decline|have to miss|will miss|sadly no|no,? (thanks|thank you|sorry)|count me out|i'?m out)\b/;
const UNCLEAR = /\b(maybe|not sure|unsure|might|may be able|let me check|tentative(ly)?|possibly|perhaps|will (confirm|let you know)|get back to you|depends|probably|hopefully|tbc|tbd)\b/;
const ATTEND = /\b(yes|yeah|yep|yup|sure|count me in|i'?m in|will be there|i'?ll be there|coming|attending|i'?ll come|i will come|see you there|definitely|absolutely|accept|delighted to|happy to (join|come|attend)|looking forward|wouldn'?t miss)\b/;
/** "No." / "No, sorry" but not "No problem, I'll be there" or "No dietary restrictions". */
const BARE_NO = /^\s*(no|nope|nah)\s*([.!,;]|$)/;

const WORD_NUMBERS: Readonly<Record<string, number>> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const COMPANION = /\b(wife|husband|partner|spouse|fianc[eé]e?|girlfriend|boyfriend|colleague|friend|plus[\s-]?one|\+1|mother|father|mom|dad|son|daughter)\b/;
const ALONE = /\b(just me|only me|myself only|on my own|alone|solo|no plus[\s-]?ones?|no one else|nobody else)\b/;

function explicitPlusOnes(text: string): number | null {
  const plus = /(?:\+|plus\s+)(\d+|one|two|three|four|five|six)\b/.exec(text);
  const bringing = /\bbring(?:ing)?\s+(\d+|one|two|three|four|five|six)\b/.exec(text);
  const party = /\b(?:party|group|total) of\s+(\d+|two|three|four|five|six)\b/.exec(text);
  const raw = plus?.[1] ?? bringing?.[1];
  if (raw) return Number(raw) || WORD_NUMBERS[raw] || null;
  const partyRaw = party?.[1];
  if (partyRaw) {
    const size = Number(partyRaw) || WORD_NUMBERS[partyRaw] || 0;
    return size > 0 ? size - 1 : null;
  }
  return null;
}

/** Companions: an explicit number, a named companion (1), "just me" (0); default 0. */
export function guessPlusOnes(text: string): number | null {
  const explicit = explicitPlusOnes(text);
  if (explicit !== null) return explicit;
  if (ALONE.test(text)) return 0;
  if (/\b(kids|children|family)\b/.test(text)) return null;
  if (COMPANION.test(text)) return 1;
  return 0;
}

function dietaryMentions(text: string): DietaryCount[] {
  const found = new Set<string>();
  const phrases = text.split(/[,.;!\n]|\band\b|\bbut\b/);
  for (const phrase of phrases) {
    const label = normaliseDietaryLabel(phrase);
    if (label && (DIETARY_LABELS as readonly string[]).includes(label)) found.add(label);
  }
  return [...found].map((label) => ({ label, count: 1 }));
}

function result(intent: ParsedReply["intent"], plusOnes: number | null, dietary: DietaryCount[], reason: string): ParsedReply {
  return { intent, plusOnes, dietary, reason, source: "keyword" };
}

/** Deterministic fallback used when the LLM is unavailable. Conservative: anything doubtful is "unclear". */
export function keywordParse(rawText: string): ParsedReply {
  const text = rawText.toLowerCase().replace(/[’`]/g, "'");
  if (text.trim() === "") return result("unclear", null, [], "empty reply");
  if (OPT_OUT.test(text)) return result("opt_out", 0, [], "asked not to be emailed");
  const attending = ATTEND.test(text);
  if (DECLINE.test(text) || (BARE_NO.test(text) && !attending)) return result("declined", 0, [], "decline phrase");
  if (UNCLEAR.test(text)) return result("unclear", attending ? null : null, [], "uncertain wording");
  if (!attending) return result("unclear", null, [], "no clear yes or no");
  const plusOnes = guessPlusOnes(text);
  if (plusOnes === null) return result("unclear", null, [], "coming, but party size unclear");
  return result("attending", plusOnes, dietaryMentions(text), "accept phrase");
}
