import {
  EVENT_SHEET_ALIASES,
  GUEST_SHEET_ALIASES,
  matchEventHeader,
  matchGuestHeader,
  sheetNameMatches,
  type EventField,
  type GuestField,
} from "./columns";
import type { RawSheet } from "./types";

/** How many rows from the top we search for a header row (allows title rows). */
const HEADER_SEARCH_ROWS = 10;

export function isBlankRow(row: readonly string[] | undefined): boolean {
  return !row || row.every((cell) => cell.trim() === "");
}

export interface HeaderMatch<F extends string> {
  /** 0-based index into sheet.rows */
  readonly rowIndex: number;
  /** field -> 0-based column index */
  readonly columns: ReadonlyMap<F, number>;
}

function mapHeaderRow<F extends string>(
  row: readonly string[],
  matcher: (header: string) => F | null,
): Map<F, number> {
  const columns = new Map<F, number>();
  row.forEach((cell, index) => {
    const field = matcher(cell);
    if (field && !columns.has(field)) columns.set(field, index);
  });
  return columns;
}

export function findHeaderRow<F extends string>(
  sheet: RawSheet,
  matcher: (header: string) => F | null,
): HeaderMatch<F> | null {
  let best: HeaderMatch<F> | null = null;
  const limit = Math.min(sheet.rows.length, HEADER_SEARCH_ROWS);
  for (let i = 0; i < limit; i += 1) {
    const row = sheet.rows[i];
    if (!row || isBlankRow(row)) continue;
    const columns = mapHeaderRow(row, matcher);
    if (columns.size > (best?.columns.size ?? 0)) best = { rowIndex: i, columns };
  }
  return best;
}

export function guestHeader(sheet: RawSheet): HeaderMatch<GuestField> | null {
  return findHeaderRow(sheet, matchGuestHeader);
}

export function eventHeader(sheet: RawSheet): HeaderMatch<EventField> | null {
  return findHeaderRow(sheet, matchEventHeader);
}

export interface VerticalValue {
  readonly value: string;
  readonly rowNumber: number;
}

/** Event details laid out as "field | value" rows down the sheet. */
export function readVerticalEvent(sheet: RawSheet): ReadonlyMap<EventField, VerticalValue> {
  const values = new Map<EventField, VerticalValue>();
  sheet.rows.forEach((row, index) => {
    const labelIndex = row.findIndex((cell) => cell.trim() !== "");
    if (labelIndex < 0) return;
    const field = matchEventHeader(row[labelIndex] ?? "");
    if (!field || values.has(field)) return;
    const value = row.slice(labelIndex + 1).find((cell) => cell.trim() !== "") ?? "";
    values.set(field, { value: value.trim(), rowNumber: index + 1 });
  });
  return values;
}

function hasGuestShape(sheet: RawSheet): boolean {
  const header = guestHeader(sheet);
  return !!header && header.columns.has("guestCode") && header.columns.has("email");
}

function eventShapeScore(sheet: RawSheet): number {
  const horizontal = eventHeader(sheet)?.columns.size ?? 0;
  const vertical = readVerticalEvent(sheet).size;
  return Math.max(horizontal, vertical);
}

/** Minimum number of recognised event fields for a sheet to count as the event sheet by shape. */
const MIN_EVENT_FIELDS_BY_SHAPE = 3;

export interface LocatedSheets {
  readonly guests: RawSheet | null;
  readonly event: RawSheet | null;
}

/** Find sheets by name first, then by whichever sheet's headers match. */
export function locateSheets(sheets: readonly RawSheet[]): LocatedSheets {
  const guestsByName = sheets.find((s) => sheetNameMatches(s.name, GUEST_SHEET_ALIASES)) ?? null;
  const eventByName =
    sheets.find((s) => s !== guestsByName && sheetNameMatches(s.name, EVENT_SHEET_ALIASES)) ?? null;

  const guests = guestsByName ?? sheets.find((s) => s !== eventByName && hasGuestShape(s)) ?? null;

  const event =
    eventByName ??
    sheets
      .filter((s) => s !== guests)
      .map((s) => ({ sheet: s, score: eventShapeScore(s) }))
      .filter((c) => c.score >= MIN_EVENT_FIELDS_BY_SHAPE)
      .sort((a, b) => b.score - a.score)[0]?.sheet ??
    null;

  return { guests, event };
}
