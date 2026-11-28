import { describe, expect, it } from "vitest";
import { readWorkbook, cellValueToText } from "@/src/roster/readWorkbook";
import { parseRoster, describeError } from "@/src/roster/parseRoster";
import { matchGuestHeader, matchEventHeader, normaliseHeader } from "@/src/roster/columns";
import type { RosterResult } from "@/src/roster/types";
import { buildWorkbook, standardSheets, type SheetSpec, GUEST_HEADER, defaultEvent, EVENT_HEADER } from "../helpers/workbook";

async function parse(sheets: SheetSpec[]): Promise<RosterResult> {
  const read = await readWorkbook(await buildWorkbook(sheets));
  if (!read.ok) throw new Error(read.message);
  return parseRoster(read.workbook);
}

function messages(result: RosterResult): string[] {
  return result.ok ? [] : result.errors.map(describeError);
}

describe("header matching", () => {
  it("ignores case, spaces, underscores and punctuation", () => {
    expect(normaliseHeader(" Guest_ID ")).toBe("guestid");
    expect(matchGuestHeader("guest_id")).toBe("guestCode");
    expect(matchGuestHeader("E-mail")).toBe("email");
    expect(matchGuestHeader("ID")).toBe("guestCode");
    expect(matchEventHeader("RSVP Window (minutes)")).toBe("windowMinutes");
    expect(matchEventHeader("venue_capacity")).toBe("capacity");
  });
});

describe("cellValueToText", () => {
  it("reads hyperlinks, rich text, formulas and numbers", () => {
    expect(cellValueToText({ text: "a@b.com", hyperlink: "mailto:a@b.com" })).toBe("a@b.com");
    expect(cellValueToText({ richText: [{ text: "G0" }, { text: "01" }] })).toBe("G001");
    expect(cellValueToText({ formula: "1+1", result: 2 })).toBe("2");
    expect(cellValueToText(12)).toBe("12");
    expect(cellValueToText(null)).toBe("");
  });
});

describe("readWorkbook", () => {
  it("rejects non-xlsx bytes", async () => {
    const result = await readWorkbook(new TextEncoder().encode("Guest ID,Name\nG001,A"));
    expect(result.ok).toBe(false);
  });
  it("rejects an empty file", async () => {
    expect((await readWorkbook(new Uint8Array())).ok).toBe(false);
  });
  it("rejects a corrupt zip", async () => {
    expect((await readWorkbook(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))).ok).toBe(false);
  });
});

describe("parseRoster: valid input", () => {
  it("parses a standard roster", async () => {
    const result = await parse(standardSheets());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.roster.event).toEqual({
      eventCode: "EV-01", eventName: "Founders Dinner", capacity: 10, hostEmail: "host@example.com", reminderMinutes: 2, windowMinutes: 10,
    });
    expect(result.roster.guests.map((g) => [g.guestCode, g.isVip])).toEqual([["G001", true], ["G002", false], ["G003", false]]);
  });

  it("trims, lowercases emails, skips blank rows and accepts VIP variants", async () => {
    const result = await parse(
      standardSheets({
        guests: [
          ["  G001 ", "A", "  Asha@Example.COM ", "Y"],
          [null, null, null, null],
          ["G002", "B", { text: "b@example.com", hyperlink: "mailto:b@example.com" }, "TRUE"],
          ["G003", "C", "c@example.com", 1],
          ["G004", "D", "d@example.com", "0"],
        ],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.roster.guests.map((g) => [g.guestCode, g.email, g.isVip])).toEqual([
      ["G001", "asha@example.com", true],
      ["G002", "b@example.com", true],
      ["G003", "c@example.com", true],
      ["G004", "d@example.com", false],
    ]);
  });

  it("finds sheets by alias name and by headers when names are unknown", async () => {
    const byAlias = await parse([
      { name: "Guest List", rows: [GUEST_HEADER, ["G001", "A", "a@x.com", "no"]] },
      { name: "Event Details", rows: [EVENT_HEADER, defaultEvent] },
    ]);
    expect(byAlias.ok).toBe(true);
    const byShape = await parse([
      { name: "Sheet1", rows: [["guest_id", "name", "email address", "vip"], ["G001", "A", "a@x.com", "no"]] },
      { name: "Sheet2", rows: [EVENT_HEADER, defaultEvent] },
    ]);
    expect(byShape.ok).toBe(true);
  });

  it("accepts a vertical (field | value) event sheet", async () => {
    const result = await parse([
      { name: "Guests", rows: [GUEST_HEADER, ["G001", "A", "a@x.com", "no"]] },
      {
        name: "Event",
        rows: [["Event ID", "EV-09"], ["Event name", "Offsite"], ["Venue capacity", 50], ["Host email", "h@x.com"], ["Reminder gap", "2 min"], ["RSVP window", 8]],
      },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.roster.event.eventCode).toBe("EV-09");
  });

  it("allows decimal gap and window", async () => {
    const result = await parse(standardSheets({ event: [["EV-01", "X", 10, "h@x.com", 1.5, 4.5]] }));
    expect(result.ok).toBe(true);
  });
});

describe("parseRoster: validation (section 7)", () => {
  it("reports a missing guests sheet and a missing event sheet", async () => {
    expect(messages(await parse([{ name: "Event", rows: [EVENT_HEADER, defaultEvent] }]))).toContain("Guests sheet: the guests sheet is missing");
    expect(messages(await parse([{ name: "Guests", rows: [GUEST_HEADER, ["G001", "A", "a@x.com", ""]] }]))).toContain("Event sheet: the event sheet is missing");
  });

  it("reports a guests sheet with no guest rows", async () => {
    expect(messages(await parse(standardSheets({ guests: [] })))).toContain("Guests sheet: the guests sheet has no guest rows");
  });

  it("reports a missing ID column", async () => {
    const result = await parse(standardSheets({ guestHeader: ["Name", "Email", "VIP"], guests: [["A", "a@x.com", ""]] }));
    expect(messages(result).join("\n")).toContain("guest ID column is missing");
  });

  it("reports every guest-row problem, not just the first", async () => {
    const result = await parse(
      standardSheets({
        guests: [
          ["G001", "A", "a@x.com", "yes"],
          ["", "B", "b@x.com", "no"],
          ["G003", "C", "", "no"],
          ["G004", "D", "not-an-email", "no"],
          ["G001", "E", "e@x.com", "no"],
          ["G006", "F", "A@x.com", "no"],
          ["G007", "G", "g@x.com", "maybe"],
        ],
      }),
    );
    expect(messages(result)).toEqual([
      "Guests sheet, row 3: guest ID is missing",
      "Guests sheet, row 4 (G003): email is missing",
      'Guests sheet, row 5 (G004): email "not-an-email" is not a valid email address',
      "Guests sheet, row 8 (G007): VIP must be yes/no, y/n, true/false, 1/0 or blank",
      "Guests sheet, row 6 (G001): guest ID G001 is duplicated (also on row 2)",
      "Guests sheet, row 7 (G006): email a@x.com is duplicated (also on row 2)",
    ]);
  });

  it("reports an event sheet with no data row or more than one", async () => {
    expect(messages(await parse(standardSheets({ event: [] })))).toContain("Event sheet: the event sheet has no data row");
    const two = messages(await parse(standardSheets({ event: [defaultEvent, defaultEvent] })));
    expect(two.join("\n")).toContain("exactly one data row, found 2");
  });

  it("still exposes the host email when the event sheet has two data rows, so the host can be told", async () => {
    const result = await parse(standardSheets({ event: [defaultEvent, ["EV-02", "Y", 5, "other@x.com", 2, 10]] }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.hostEmail).toBe("host@example.com");
    expect(result.eventCode).toBe("EV-01");
  });

  it("reports missing event ID and missing/invalid host email", async () => {
    const result = await parse(standardSheets({ event: [["", "X", 10, "", 2, 10]] }));
    expect(messages(result)).toEqual(["Event sheet, row 2: event ID is missing", "Event sheet, row 2: host email is missing"]);
    expect(result.ok ? null : result.eventCode).toBeNull();
    const invalid = await parse(standardSheets({ event: [["EV-01", "X", 10, "host@", 2, 10]] }));
    expect(messages(invalid)).toEqual(['Event sheet, row 2: host email "host@" is not a valid email address']);
    expect(invalid.ok ? null : invalid.hostEmail).toBeNull();
  });

  it.each([
    [["EV-01", "X", "", "h@x.com", 2, 10], "venue capacity is missing"],
    [["EV-01", "X", "lots", "h@x.com", 2, 10], "venue capacity must be a number"],
    [["EV-01", "X", 0, "h@x.com", 2, 10], "venue capacity must be greater than zero"],
    [["EV-01", "X", -5, "h@x.com", 2, 10], "venue capacity must be greater than zero"],
    [["EV-01", "X", 10.5, "h@x.com", 2, 10], "venue capacity must be a whole number"],
    [["EV-01", "X", 10, "h@x.com", "", 10], "reminder gap is missing"],
    [["EV-01", "X", 10, "h@x.com", "soon", 10], "reminder gap must be a number"],
    [["EV-01", "X", 10, "h@x.com", 0, 10], "reminder gap must be greater than zero"],
    [["EV-01", "X", 10, "h@x.com", 2, ""], "RSVP window is missing"],
    [["EV-01", "X", 10, "h@x.com", 2, -1], "RSVP window must be greater than zero"],
    [["EV-01", "X", 10, "h@x.com", 10, 10], "reminder gap (10 min) must be shorter than the RSVP window (10 min)"],
    [["EV-01", "X", 10, "h@x.com", 12, 10], "must be shorter than the RSVP window"],
  ])("rejects bad numbers: %j", async (event, expected) => {
    const result = await parse(standardSheets({ event: [event] }));
    expect(result.ok).toBe(false);
    expect(messages(result).join("\n")).toContain(expected);
    if (!result.ok) expect(result.hostEmail).toBe("h@x.com");
  });

  it("reports a duplicate ID even when the duplicate row has other problems", async () => {
    const result = await parse(standardSheets({ guests: [["G001", "A", "a@x.com", "no"], ["G001", "B", "", "maybe"]] }));
    expect(messages(result)).toEqual([
      "Guests sheet, row 3 (G001): email is missing",
      "Guests sheet, row 3 (G001): VIP must be yes/no, y/n, true/false, 1/0 or blank",
      "Guests sheet, row 3 (G001): guest ID G001 is duplicated (also on row 2)",
    ]);
  });

  it("combines guest and event errors in one report", async () => {
    const result = await parse(standardSheets({ guests: [["G001", "A", "", "no"]], event: [["", "X", 0, "h@x.com", 2, 10]] }));
    expect(messages(result)).toHaveLength(3);
  });
});
