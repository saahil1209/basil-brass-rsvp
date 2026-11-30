import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseRoster } from "@/src/roster/parseRoster";
import { readWorkbook } from "@/src/roster/readWorkbook";

describe("official input template", () => {
  it("parses the owner's BasilBrass_Input_Template.xlsx unchanged", async () => {
    const bytes = readFileSync(path.join(import.meta.dirname, "../../fixtures/template.xlsx"));
    const workbook = await readWorkbook(bytes);
    if (!workbook.ok) throw new Error("template did not open");
    expect(parseRoster(workbook.workbook)).toEqual({
      ok: true,
      roster: {
        event: { eventCode: "EV-01", eventName: "Annual Client Dinner", capacity: 60, hostEmail: "host@example.com", reminderMinutes: 15, windowMinutes: 45 },
        guests: [{ guestCode: "G001", name: "Neha Joshi", email: "neha.joshi@example.com", isVip: true, rowNumber: 2 }],
      },
    });
  });
});
