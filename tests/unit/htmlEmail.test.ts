import { describe, expect, it } from "vitest";
import { escapeHtml, renderEmailHtml } from "@/src/email/htmlEmail";
import { escalationBody, inviteBody, reminderBody } from "@/src/messages/templates";

const event = { eventCode: "EV-01", eventName: "Founders Dinner" };

describe("renderEmailHtml", () => {
  it("never builds HTML for the final report, which must stay plain text", () => {
    expect(renderEmailHtml({ ...event, kind: "final", text: "G001 | ATTENDING | 1\n\nTotal headcount: 1" })).toBeNull();
  });

  it("dresses an invite with the brand, event, questions and reply hint", () => {
    const html = renderEmailHtml({ ...event, kind: "invite", text: inviteBody("Asha Rao", "Founders Dinner") }) ?? "";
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
