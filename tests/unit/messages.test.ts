import { describe, expect, it } from "vitest";
import { formatFinalReport } from "@/src/messages/finalReport";
import { subjects } from "@/src/messages/subjects";
import { normaliseDietaryLabel, normaliseDietary, sumDietary } from "@/src/messages/dietary";
import { waitlistBody, rosterRejectedBody, inviteBody, escalationBody } from "@/src/messages/templates";

describe("formatFinalReport", () => {
  it("matches the spec example exactly", () => {
    const text = formatFinalReport(
      [
        { guestCode: "G001", status: "ATTENDING", count: 2 },
        { guestCode: "G002", status: "DECLINED", count: 0 },
        { guestCode: "G003", status: "WAITLISTED", count: 0 },
        { guestCode: "G004", status: "NO_REPLY", count: 0 },
      ],
      [{ label: "Vegetarian", count: 1 }, { label: "Jain", count: 1 }],
    );
    expect(text).toBe(
      "G001 | ATTENDING | 2\nG002 | DECLINED | 0\nG003 | WAITLISTED | 0\nG004 | NO_REPLY | 0\n\nTotal headcount: 2\n\nDietary requirements:\nVegetarian: 1\nJain: 1",
    );
  });

  it("writes None when there are no dietary requirements and totals only ATTENDING", () => {
    const text = formatFinalReport(
      [{ guestCode: "G001", status: "DECLINED", count: 0 }, { guestCode: "G002", status: "ATTENDING", count: 3 }],
      [],
    );
    expect(text).toBe("G001 | DECLINED | 0\nG002 | ATTENDING | 3\n\nTotal headcount: 3\n\nDietary requirements:\nNone");
  });
});

describe("subjects", () => {
  it("builds every subject line exactly", () => {
    expect(subjects.invite("EV-01", "Founders Dinner")).toBe("[EV-01] RSVP: Founders Dinner");
    expect(subjects.reminder("EV-01", "Founders Dinner")).toBe("[EV-01] Reminder: RSVP for Founders Dinner");
    expect(subjects.clarification("EV-01", "Founders Dinner")).toBe("[EV-01] Quick question about your RSVP for Founders Dinner");
    expect(subjects.waitlist("EV-01", "Founders Dinner")).toBe("[EV-01] Waitlist: Founders Dinner");
    expect(subjects.escalation("EV-01", "G004")).toBe("[EV-01] ESCALATION [G004]");
    expect(subjects.finalHeadcount("EV-01")).toBe("[EV-01] Final headcount");
    expect(subjects.rosterRejected("EV-01")).toBe("[EV-01] Roster rejected");
    expect(subjects.rosterRejected(null)).toBe("[NO-EVENT-ID] Roster rejected");
  });
});

describe("dietary normalisation", () => {
  it.each([
    ["vegetarian", "Vegetarian"], ["Veg", "Vegetarian"], ["pure veg", "Vegetarian"], ["vegan", "Vegan"],
    ["Jain food please", "Jain"], ["eggetarian", "Eggetarian"], ["vegetarian but I eat eggs", "Eggetarian"],
    ["gluten free", "Gluten-free"], ["coeliac", "Gluten-free"], ["lactose intolerant", "Lactose-free"],
    ["dairy-free", "Lactose-free"], ["peanut allergy", "Nut allergy"], ["halal only", "Halal"],
    ["shellfish allergy", "Other: Shellfish allergy"], ["Other: no mushrooms", "Other: No mushrooms"],
  ])("%s -> %s", (input, expected) => {
    expect(normaliseDietaryLabel(input)).toBe(expected);
  });

  it.each(["None", "no restrictions", "eats everything", "n/a", "non-veg", ""])("%s adds nothing", (input) => {
    expect(normaliseDietaryLabel(input)).toBeNull();
  });

  it("merges and sorts", () => {
    const merged = normaliseDietary([{ label: "veg", count: 1 }, { label: "vegetarian", count: 1 }, { label: "none", count: 1 }]);
    expect(merged).toEqual([{ label: "Vegetarian", count: 2 }]);
    expect(sumDietary([[{ label: "Other: Kosher", count: 1 }, { label: "Jain", count: 1 }], [{ label: "Vegetarian", count: 2 }]])).toEqual([
      { label: "Vegetarian", count: 2 }, { label: "Jain", count: 1 }, { label: "Other: Kosher", count: 1 },
    ]);
  });
});

describe("templates", () => {
  it("asks the host to contact an unreplied VIP directly", () => {
    const body = escalationBody({ guestCode: "G004", name: "Dev Mehta", email: "dev@example.com" }, "EV-01", "Founders Dinner");
    expect(body).toContain("VIP guest G004 has not replied");
    expect(body.endsWith("Please contact them directly to confirm whether they're coming.")).toBe(true);
  });

  it("waitlist email says plainly the guest is on the waitlist without a seat", () => {
    expect(waitlistBody("Asha Rao", "Dinner")).toContain("You are on the waitlist and do not currently have a seat.");
  });
  it("invite asks all three questions", () => {
    const body = inviteBody("", "Dinner");
    expect(body).toContain("Hi there,");
    expect(body).toContain("attending");
    expect(body).toContain("how many");
    expect(body).toContain("dietary");
  });
  it("rejection lists every problem", () => {
    const body = rosterRejectedBody([
      { sheet: "Guests", row: 7, field: "email", message: "email is missing", guestId: "G006" },
      { sheet: "Event", row: 2, field: "eventCode", message: "event ID is missing" },
    ]);
    expect(body).toContain("- Guests sheet, row 7 (G006): email is missing");
    expect(body).toContain("- Event sheet, row 2: event ID is missing");
  });
});
