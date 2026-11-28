import ExcelJS from "exceljs";

export type Cell = string | number | boolean | null | { text: string; hyperlink: string };
export interface SheetSpec {
  readonly name: string;
  readonly rows: readonly (readonly Cell[])[];
}

export const GUEST_HEADER = ["Guest ID", "Name", "Email", "VIP"];
export const EVENT_HEADER = ["Event ID", "Event name", "Venue capacity", "Host email", "Reminder gap", "RSVP window"];

export const defaultGuests: Cell[][] = [
  ["G001", "Asha Rao", "asha@example.com", "yes"],
  ["G002", "Bilal Khan", "bilal@example.com", "no"],
  ["G003", "Chitra Iyer", "chitra@example.com", ""],
];
export const defaultEvent: Cell[] = ["EV-01", "Founders Dinner", 10, "host@example.com", 2, 10];

export async function buildWorkbook(sheets: readonly SheetSpec[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  for (const spec of sheets) {
    const ws = wb.addWorksheet(spec.name);
    spec.rows.forEach((row) => ws.addRow([...row]));
  }
  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

export function standardSheets(
  overrides: { guests?: Cell[][]; event?: Cell[][]; guestHeader?: string[]; eventHeader?: string[] } = {},
): SheetSpec[] {
  return [
    { name: "Guests", rows: [overrides.guestHeader ?? GUEST_HEADER, ...(overrides.guests ?? defaultGuests)] },
    { name: "Event", rows: [overrides.eventHeader ?? EVENT_HEADER, ...(overrides.event ?? [defaultEvent])] },
  ];
}
