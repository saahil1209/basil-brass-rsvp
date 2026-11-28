import { EVENT_FIELD_LABELS, REQUIRED_GUEST_COLUMNS, GUEST_FIELD_LABELS, type EventField } from "./columns";
import { eventHeader, guestHeader, isBlankRow, locateSheets, readVerticalEvent } from "./sheets";
import type { RawSheet, RawWorkbook, RosterError, RosterEvent, RosterGuest, RosterResult } from "./types";
import { isValidEmail, normaliseEmail, numberProblem, parsePositiveNumber, parseVip } from "./values";

export const GUESTS_SHEET_LABEL = "Guests";
export const EVENT_SHEET_LABEL = "Event";
export const FILE_LABEL = "File";

function err(sheet: string, row: number | null, field: string | null, message: string, guestId?: string): RosterError {
  return guestId ? { sheet, row, field, message, guestId } : { sheet, row, field, message };
}

// ---------- guests ----------

interface GuestParse {
  readonly guests: readonly RosterGuest[];
  readonly errors: readonly RosterError[];
}

function cell(row: readonly string[], index: number | undefined): string {
  return index === undefined ? "" : (row[index] ?? "").trim();
}

/** The parts of a row used for duplicate checks, even when the row has other problems. */
interface RowIdentity {
  readonly guestCode: string;
  readonly email: string;
  readonly rowNumber: number;
}

function parseGuestRow(
  row: readonly string[],
  rowNumber: number,
  columns: ReadonlyMap<string, number>,
): { guest: RosterGuest | null; identity: RowIdentity; errors: RosterError[] } {
  const guestCode = cell(row, columns.get("guestCode"));
  const name = cell(row, columns.get("name"));
  const email = normaliseEmail(cell(row, columns.get("email")));
  const vip = parseVip(cell(row, columns.get("vip")));
  const id = guestCode || undefined;
  const errors: RosterError[] = [];

  if (!guestCode) errors.push(err(GUESTS_SHEET_LABEL, rowNumber, "guestCode", "guest ID is missing", id));
  if (!email) errors.push(err(GUESTS_SHEET_LABEL, rowNumber, "email", "email is missing", id));
  else if (!isValidEmail(email)) {
    errors.push(err(GUESTS_SHEET_LABEL, rowNumber, "email", `email "${email}" is not a valid email address`, id));
  }
  if (!vip.ok) {
    errors.push(err(GUESTS_SHEET_LABEL, rowNumber, "vip", "VIP must be yes/no, y/n, true/false, 1/0 or blank", id));
  }
  const identity = { guestCode, email: isValidEmail(email) ? email : "", rowNumber };
  if (errors.length > 0 || !vip.ok) return { guest: null, identity, errors };
  return { guest: { guestCode, name, email, isVip: vip.value, rowNumber }, identity, errors };
}

function duplicateErrors(guests: readonly RowIdentity[]): RosterError[] {
  const errors: RosterError[] = [];
  const seenIds = new Map<string, number>();
  const seenEmails = new Map<string, number>();
  for (const guest of guests) {
    const idKey = guest.guestCode.toLowerCase();
    const firstIdRow = idKey ? seenIds.get(idKey) : undefined;
    if (firstIdRow !== undefined) {
      errors.push(
        err(GUESTS_SHEET_LABEL, guest.rowNumber, "guestCode", `guest ID ${guest.guestCode} is duplicated (also on row ${firstIdRow})`, guest.guestCode),
      );
    } else if (idKey) seenIds.set(idKey, guest.rowNumber);

    if (!guest.email) continue;
    const firstEmailRow = seenEmails.get(guest.email);
    if (firstEmailRow !== undefined) {
      errors.push(
        err(GUESTS_SHEET_LABEL, guest.rowNumber, "email", `email ${guest.email} is duplicated (also on row ${firstEmailRow})`, guest.guestCode || undefined),
      );
    } else seenEmails.set(guest.email, guest.rowNumber);
  }
  return errors;
}

export function parseGuests(sheet: RawSheet): GuestParse {
  const header = guestHeader(sheet);
  const missingColumns = REQUIRED_GUEST_COLUMNS.filter((f) => !header?.columns.has(f));
  if (!header || missingColumns.length > 0) {
    const errors = missingColumns.map((f) =>
      err(GUESTS_SHEET_LABEL, header ? header.rowIndex + 1 : null, f, `the ${GUEST_FIELD_LABELS[f]} column is missing`),
    );
    return { guests: [], errors };
  }

  const guests: RosterGuest[] = [];
  const identities: RowIdentity[] = [];
  const errors: RosterError[] = [];
  let dataRows = 0;
  sheet.rows.forEach((row, index) => {
    if (index <= header.rowIndex || isBlankRow(row)) return;
    dataRows += 1;
    const parsed = parseGuestRow(row, index + 1, header.columns);
    errors.push(...parsed.errors);
    identities.push(parsed.identity);
    if (parsed.guest) guests.push(parsed.guest);
  });

  if (dataRows === 0) return { guests: [], errors: [err(GUESTS_SHEET_LABEL, null, null, "the guests sheet has no guest rows")] };
  return { guests, errors: [...errors, ...duplicateErrors(identities)] };
}

// ---------- event ----------

type EventValues = ReadonlyMap<EventField, { readonly value: string; readonly rowNumber: number }>;

interface EventValuesParse {
  readonly values: EventValues | null;
  readonly errors: readonly RosterError[];
}

function readHorizontalEvent(sheet: RawSheet): EventValuesParse {
  const header = eventHeader(sheet);
  if (!header) return { values: null, errors: [err(EVENT_SHEET_LABEL, null, null, "the event sheet has no recognisable headers")] };
  const dataRows = sheet.rows
    .map((row, index) => ({ row, rowNumber: index + 1 }))
    .filter(({ row, rowNumber }) => rowNumber > header.rowIndex + 1 && !isBlankRow(row));

  if (dataRows.length === 0) return { values: null, errors: [err(EVENT_SHEET_LABEL, null, null, "the event sheet has no data row")] };
  const { row, rowNumber } = dataRows[0]!;
  const values = new Map<EventField, { value: string; rowNumber: number }>();
  for (const [field, column] of header.columns) values.set(field, { value: (row[column] ?? "").trim(), rowNumber });
  if (dataRows.length > 1) {
    // Still return the first row so the host can be told what went wrong.
    const rows = dataRows.map((d) => d.rowNumber).join(", ");
    return { values, errors: [err(EVENT_SHEET_LABEL, null, null, `the event sheet must have exactly one data row, found ${dataRows.length} (rows ${rows})`)] };
  }
  return { values, errors: [] };
}

function readEventValues(sheet: RawSheet): EventValuesParse {
  const horizontalScore = eventHeader(sheet)?.columns.size ?? 0;
  const vertical = readVerticalEvent(sheet);
  if (vertical.size > horizontalScore) {
    const hasAnyValue = [...vertical.values()].some((v) => v.value !== "");
    if (!hasAnyValue) return { values: null, errors: [err(EVENT_SHEET_LABEL, null, null, "the event sheet has no data row")] };
    return { values: vertical, errors: [] };
  }
  return readHorizontalEvent(sheet);
}

interface EventParse {
  readonly event: RosterEvent | null;
  readonly errors: readonly RosterError[];
  readonly eventCode: string | null;
  readonly hostEmail: string | null;
}

function numberField(values: EventValues, field: EventField, wholeNumber: boolean, errors: RosterError[]): number | null {
  const entry = values.get(field);
  const parsed = parsePositiveNumber(entry?.value ?? "", { wholeNumber });
  if (parsed.ok) return parsed.value;
  errors.push(err(EVENT_SHEET_LABEL, entry?.rowNumber ?? null, field, numberProblem(EVENT_FIELD_LABELS[field], parsed.reason)));
  return null;
}

export function parseEvent(sheet: RawSheet): EventParse {
  const read = readEventValues(sheet);
  if (!read.values) return { event: null, errors: read.errors, eventCode: null, hostEmail: null };
  const values = read.values;
  const errors: RosterError[] = [...read.errors];
  const text = (field: EventField): string => values.get(field)?.value.trim() ?? "";
  const rowOf = (field: EventField): number | null => values.get(field)?.rowNumber ?? null;

  const eventCode = text("eventCode");
  if (!eventCode) errors.push(err(EVENT_SHEET_LABEL, rowOf("eventCode"), "eventCode", "event ID is missing"));

  const hostEmail = normaliseEmail(text("hostEmail"));
  const hostValid = hostEmail !== "" && isValidEmail(hostEmail);
  if (!hostEmail) errors.push(err(EVENT_SHEET_LABEL, rowOf("hostEmail"), "hostEmail", "host email is missing"));
  else if (!hostValid) errors.push(err(EVENT_SHEET_LABEL, rowOf("hostEmail"), "hostEmail", `host email "${hostEmail}" is not a valid email address`));

  const capacity = numberField(values, "capacity", true, errors);
  const reminderMinutes = numberField(values, "reminderMinutes", false, errors);
  const windowMinutes = numberField(values, "windowMinutes", false, errors);
  if (reminderMinutes !== null && windowMinutes !== null && reminderMinutes >= windowMinutes) {
    errors.push(
      err(EVENT_SHEET_LABEL, rowOf("reminderMinutes"), "reminderMinutes", `reminder gap (${reminderMinutes} min) must be shorter than the RSVP window (${windowMinutes} min), or no reminder could ever go out`),
    );
  }

  const known = { eventCode: eventCode || null, hostEmail: hostValid ? hostEmail : null };
  if (errors.length > 0 || capacity === null || reminderMinutes === null || windowMinutes === null) {
    return { event: null, errors, ...known };
  }
  const eventName = text("eventName") || eventCode;
  return { event: { eventCode, eventName, capacity, hostEmail, reminderMinutes, windowMinutes }, errors: [], ...known };
}

// ---------- whole roster ----------

/** Pure: turn a raw workbook into a validated roster, reporting every problem found. */
export function parseRoster(workbook: RawWorkbook): RosterResult {
  const { guests: guestSheet, event: eventSheet } = locateSheets(workbook.sheets);
  const errors: RosterError[] = [];

  if (!guestSheet) errors.push(err(GUESTS_SHEET_LABEL, null, null, "the guests sheet is missing"));
  if (!eventSheet) errors.push(err(EVENT_SHEET_LABEL, null, null, "the event sheet is missing"));

  const guestParse = guestSheet ? parseGuests(guestSheet) : null;
  const eventParse = eventSheet ? parseEvent(eventSheet) : null;
  errors.push(...(guestParse?.errors ?? []), ...(eventParse?.errors ?? []));

  if (errors.length > 0 || !guestParse || !eventParse?.event) {
    return { ok: false, errors, eventCode: eventParse?.eventCode ?? null, hostEmail: eventParse?.hostEmail ?? null };
  }
  return { ok: true, roster: { event: eventParse.event, guests: guestParse.guests } };
}

export function fileError(message: string): RosterResult {
  return { ok: false, errors: [err(FILE_LABEL, null, null, message)], eventCode: null, hostEmail: null };
}

/** "Guests sheet, row 7 (G006): email is missing" */
export function describeError(error: RosterError): string {
  if (error.sheet === FILE_LABEL) return `File: ${error.message}`;
  const where = [`${error.sheet} sheet`];
  if (error.row !== null) where.push(`row ${error.row}${error.guestId ? ` (${error.guestId})` : ""}`);
  return `${where.join(", ")}: ${error.message}`;
}
