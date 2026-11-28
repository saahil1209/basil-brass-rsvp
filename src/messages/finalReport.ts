import type { DietaryCount, FinalStatus } from "../domain/types";

/** Line formats for the Final headcount email. Change them here and only here. */
export const REPORT_FORMAT = {
  guestLine: (guestCode: string, status: FinalStatus, count: number): string => `${guestCode} | ${status} | ${count}`,
  totalLine: (total: number): string => `Total headcount: ${total}`,
  dietaryHeader: "Dietary requirements:",
  dietaryLine: (label: string, count: number): string => `${label}: ${count}`,
  dietaryNone: "None",
  sectionSeparator: "\n\n",
  lineSeparator: "\n",
} as const;

export interface ReportRow {
  readonly guestCode: string;
  readonly status: FinalStatus;
  readonly count: number;
}

/**
 * Pure. Rows must be in roster order; dietary must already be totalled and sorted.
 * No greeting, no trailing newline: a script parses this.
 */
export function formatFinalReport(rows: readonly ReportRow[], dietary: readonly DietaryCount[]): string {
  const f = REPORT_FORMAT;
  const guestLines = rows.map((r) => f.guestLine(r.guestCode, r.status, r.count));
  const total = rows.filter((r) => r.status === "ATTENDING").reduce((sum, r) => sum + r.count, 0);
  const dietaryLines = dietary.length > 0 ? dietary.map((d) => f.dietaryLine(d.label, d.count)) : [f.dietaryNone];
  return [
    guestLines.join(f.lineSeparator),
    f.totalLine(total),
    [f.dietaryHeader, ...dietaryLines].join(f.lineSeparator),
  ].join(f.sectionSeparator);
}
