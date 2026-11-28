import ExcelJS from "exceljs";
import type { RawSheet, RawWorkbook } from "./types";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];

export type ReadWorkbookResult =
  | { readonly ok: true; readonly workbook: RawWorkbook }
  | { readonly ok: false; readonly message: string };

export function looksLikeXlsx(bytes: Uint8Array): boolean {
  return ZIP_MAGIC.every((byte, index) => bytes[index] === byte);
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Turn any exceljs cell value into trimmed plain text. */
export function cellValueToText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return formatDate(value);
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (Array.isArray(v.richText)) {
      return v.richText.map((part: { text?: unknown }) => String(part.text ?? "")).join("").trim();
    }
    if ("result" in v) return cellValueToText(v.result);
    if ("text" in v) return cellValueToText(v.text);
    if ("hyperlink" in v && typeof v.hyperlink === "string") return v.hyperlink.replace(/^mailto:/i, "").trim();
    if ("error" in v) return "";
  }
  return String(value).trim();
}

function sheetToRaw(worksheet: ExcelJS.Worksheet): RawSheet {
  const rows: string[][] = [];
  const lastRow = worksheet.actualRowCount === 0 ? 0 : worksheet.rowCount;
  for (let r = 1; r <= lastRow; r += 1) {
    const row = worksheet.getRow(r);
    const cells: string[] = [];
    const lastCol = Math.max(row.cellCount, 0);
    for (let c = 1; c <= lastCol; c += 1) {
      cells.push(cellValueToText(row.getCell(c).value));
    }
    rows.push(cells);
  }
  return { name: worksheet.name, rows };
}

/** Read an .xlsx buffer into plain text. Never throws. */
export async function readWorkbook(bytes: Uint8Array): Promise<ReadWorkbookResult> {
  if (bytes.length === 0) return { ok: false, message: "the file is empty" };
  if (bytes.length > MAX_UPLOAD_BYTES) return { ok: false, message: "the file is larger than 5 MB" };
  if (!looksLikeXlsx(bytes)) {
    return { ok: false, message: "the file is not an .xlsx workbook (save it as Excel Workbook .xlsx)" };
  }
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
    const sheets = workbook.worksheets.map(sheetToRaw);
    return { ok: true, workbook: { sheets } };
  } catch {
    return { ok: false, message: "the file could not be opened as an .xlsx workbook" };
  }
}
