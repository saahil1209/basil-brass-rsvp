/** Writes sample rosters to fixtures/ for demos and manual testing. Usage: npx tsx scripts/make-fixtures.ts [hostEmail] */
import ExcelJS from "exceljs";
import path from "node:path";

const host = process.argv[2] ?? "host@example.com";
const dir = path.join(import.meta.dirname, "../fixtures");

async function write(name: string, guests: (string | number)[][], event: (string | number)[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const g = wb.addWorksheet("Guests");
  g.addRow(["Guest ID", "Name", "Email", "VIP"]);
  guests.forEach((row) => g.addRow(row));
  const e = wb.addWorksheet("Event");
  e.addRow(["Event ID", "Event name", "Venue capacity", "Host email", "Reminder gap", "RSVP window"]);
  e.addRow(event);
  await wb.xlsx.writeFile(path.join(dir, name));
  console.log(`wrote fixtures/${name}`);
}

async function main(): Promise<void> {
  await write(
    "sample-valid.xlsx",
    [
      ["G001", "Asha Rao", "asha@example.com", "yes"],
      ["G002", "Bilal Khan", "bilal@example.com", "no"],
      ["G003", "Chitra Iyer", "chitra@example.com", "no"],
      ["G004", "Dev Mehta", "dev@example.com", "yes"],
    ],
    ["EV-01", "Founders Dinner", 6, host, 2, 8],
  );
  await write(
    "sample-invalid.xlsx",
    [
      ["G001", "Asha Rao", "asha@example.com", "yes"],
      ["G002", "Bilal Khan", "", "no"],
      ["G002", "Chitra Iyer", "not-an-email", "maybe"],
    ],
    ["EV-02", "Offsite", 0, host, 10, 8],
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
