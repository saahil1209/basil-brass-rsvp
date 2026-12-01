import { describe, expect, it } from "vitest";
import { parseFinalReport } from "@/src/email/finalReportHtml";
import { escapeHtml, renderEmailHtml } from "@/src/email/htmlEmail";
import { formatFinalReport } from "@/src/messages/finalReport";
import { escalationBody, inviteBody, reminderBody } from "@/src/messages/templates";

const event = { eventCode: "EV-01", eventName: "Founders Dinner" };

describe("renderEmailHtml", () => {
  it("lays out the host's final report: headcount, status table with names, dietary", () => {
    const text = formatFinalReport(
      [{ guestCode: "G001", status: "ATTENDING", count: 2 }, { guestCode: "G002", status: "WAITLISTED", count: 0 }, { guestCode: "G003", status: "NO_REPLY", count: 0 }],
      [{ label: "Vegetarian", count: 1 }, { label: "Other: no garlic", count: 1 }],
    );
    const html = renderEmailHtml({ ...event, kind: "final", text, capacity: 60, guestNames: { G001: "Asha <Rao>" } });
    expect(html).toContain("Final headcount");
    expect(html).toMatch(/>2<span[^>]*> of 60 seats<\/span>/);
    expect(html).toContain("Asha &lt;Rao&gt;");
    expect(html).toContain(">Waitlisted</span>");
    expect(html).toContain(">No reply</span>");
    expect(html).toContain(">Other: no garlic</td>");
    expect(html).toContain("Total headcount: 2</div>");
  });

  it("says none when the final report has no dietary requirements", () => {
    const text = formatFinalReport([{ guestCode: "G001", status: "DECLINED", count: 0 }], []);
    expect(renderEmailHtml({ ...event, kind: "final", text })).toContain("None reported.");
  });

  it("falls back to the verbatim text if a final report doesn't parse", () => {
    expect(parseFinalReport("something unexpected")).toBeNull();
    expect(renderEmailHtml({ ...event, kind: "final", text: "something <unexpected>" })).toContain("<pre");
  });

  it("dresses an invite with the brand, event, questions and reply hint", () => {
    const html = renderEmailHtml({ ...event, kind: "invite", text: inviteBody("Asha Rao", "Founders Dinner") });
    expect(html).toContain("You&#39;re invited");
    expect(html).toContain("EV-01 &middot; Founders Dinner");
    expect(html).toContain("Hi Asha,");
    expect(html).toContain("Will you be attending?");
    expect(html).not.toContain("1. Will you be attending?");
    expect(html).toContain("Just hit Reply.");
  });

  it("escapes names and event details so roster text can't inject markup", () => {
    const html = renderEmailHtml({ kind: "invite", eventCode: "EV-<1>", eventName: "<script>x</script>", text: inviteBody("<b>Eve</b>", "<script>x</script>") }) ?? "";
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>Eve");
    expect(html).toContain("&lt;script&gt;");
  });

  it("titles the second reminder as the last call", () => {
    expect(renderEmailHtml({ ...event, kind: "reminder", text: reminderBody("Asha", "Founders Dinner", 1) })).toContain("A gentle reminder");
    expect(renderEmailHtml({ ...event, kind: "reminder", text: reminderBody("Asha", "Founders Dinner", 2) })).toContain("Last call for RSVPs");
  });

  it("lays out the escalation's guest details as a table without a reply hint", () => {
    const text = escalationBody({ guestCode: "G004", name: "Dev Mehta", email: "dev@example.com" }, "EV-01", "Founders Dinner");
    const html = renderEmailHtml({ ...event, kind: "escalation", text }) ?? "";
    expect(html).toContain("A VIP hasn&#39;t replied");
    expect(html).toMatch(/>Guest ID<\/td><td[^>]*>G004<\/td>/);
    expect(html).toContain("Please contact them directly");
    expect(html).not.toContain("Just hit Reply.");
  });

  it("falls back to a generic eyebrow when there is no event (rejected roster)", () => {
    const html = renderEmailHtml({ kind: "rejected", eventCode: "", eventName: "", text: "Your roster upload was rejected.\n\nProblems found (1):\n- Row 2: email is missing" }) ?? "";
    expect(html).toContain("RSVP desk");
    expect(html).toContain("<li");
  });
});

describe("escapeHtml", () => {
  it("escapes the five HTML-significant characters", () => {
    expect(escapeHtml(`<a href="x">Tom & 'Jerry'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;");
  });
});
