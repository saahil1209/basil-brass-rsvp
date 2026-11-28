import type { DietaryCount } from "../domain/types";

/** Canonical labels, in the order they appear in the final report. */
export const DIETARY_LABELS = [
  "Vegetarian",
  "Vegan",
  "Jain",
  "Eggetarian",
  "Gluten-free",
  "Lactose-free",
  "Nut allergy",
  "Halal",
] as const;

export const OTHER_PREFIX = "Other: ";
const OTHER_MAX_LENGTH = 40;

interface Rule {
  readonly label: (typeof DIETARY_LABELS)[number] | null;
  readonly pattern: RegExp;
}

/** Checked in order: the first match wins. `null` label means "adds nothing". */
const RULES: readonly Rule[] = [
  { label: null, pattern: /^(none|no|nil|nothing|n\/?a|na|-|no restrictions?|no dietary (requirements?|restrictions?)|eats everything|everything|anything|no preference|non[\s-]?veg(etarian)?|regular|normal)$/ },
  { label: "Eggetarian", pattern: /egg(e|i)?tarian|vegetarian.*(eat|ok|fine|with).*eggs?|eggs? (are )?(ok|fine)/ },
  { label: "Vegan", pattern: /\bvegan\b|plant[\s-]?based/ },
  { label: "Jain", pattern: /\bjain\b/ },
  { label: "Vegetarian", pattern: /\bveg(etarian|gie|gy)?\b|\bpure veg\b/ },
  { label: "Gluten-free", pattern: /gluten|coeliac|celiac/ },
  { label: "Lactose-free", pattern: /lactose|dairy[\s-]?free|no dairy|milk allergy/ },
  { label: "Nut allergy", pattern: /\bnuts?\b|peanut|tree[\s-]?nut|almond|cashew/ },
  { label: "Halal", pattern: /\bhalal\b/ },
];

function cleanText(text: string): string {
  return text.trim().replace(/\s+/g, " ").replace(/[.!]+$/, "");
}

function otherLabel(text: string): string {
  const cleaned = cleanText(text).slice(0, OTHER_MAX_LENGTH).trim();
  const sentence = cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
  return `${OTHER_PREFIX}${sentence}`;
}

/** Map free text (or a label the reader returned) to a canonical label, "Other: …", or null for nothing. */
export function normaliseDietaryLabel(text: string): string | null {
  const lower = cleanText(text).toLowerCase();
  if (lower === "") return null;
  const canonical = DIETARY_LABELS.find((label) => label.toLowerCase() === lower);
  if (canonical) return canonical;
  if (lower.startsWith(OTHER_PREFIX.toLowerCase())) return otherLabel(lower.slice(OTHER_PREFIX.length));
  const rule = RULES.find((r) => r.pattern.test(lower));
  if (rule) return rule.label;
  return otherLabel(text);
}

/** Normalise and merge a list of label/count pairs; drops "none" entries and non-positive counts. */
export function normaliseDietary(items: readonly DietaryCount[]): DietaryCount[] {
  const totals = new Map<string, number>();
  for (const item of items) {
    const label = normaliseDietaryLabel(item.label);
    const count = Math.floor(item.count);
    if (!label || !Number.isFinite(count) || count <= 0) continue;
    totals.set(label, (totals.get(label) ?? 0) + count);
  }
  return [...totals].map(([label, count]) => ({ label, count }));
}

function labelRank(label: string): number {
  const index = (DIETARY_LABELS as readonly string[]).indexOf(label);
  return index >= 0 ? index : DIETARY_LABELS.length;
}

/** Canonical labels in fixed order, then "Other: …" entries A–Z. */
export function sortDietary(items: readonly DietaryCount[]): DietaryCount[] {
  return [...items].sort((a, b) => labelRank(a.label) - labelRank(b.label) || a.label.localeCompare(b.label));
}

/** Sum per-guest dietary lists into report totals. */
export function sumDietary(lists: readonly (readonly DietaryCount[])[]): DietaryCount[] {
  const totals = new Map<string, number>();
  for (const list of lists) for (const item of list) totals.set(item.label, (totals.get(item.label) ?? 0) + item.count);
  return sortDietary([...totals].map(([label, count]) => ({ label, count })));
}
