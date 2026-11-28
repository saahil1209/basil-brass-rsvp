import { describe, expect, it } from "vitest";
import { stripQuoted } from "@/src/replies/stripQuoted";
import { keywordParse, guessPlusOnes } from "@/src/replies/keywordParser";
import { classifyInbound } from "@/src/replies/classifyInbound";
import { eventCodeFromSubject, messageIdsFrom, plusTagFrom, replyToAddress, generateShortId } from "@/src/replies/addressing";
import { parseRawEmail } from "@/src/replies/parseRawEmail";
import { fromLlm, LlmReplySchema } from "@/src/replies/llmReader";
import { rawMail } from "../helpers/mail";

describe("stripQuoted", () => {
  it("drops Gmail 'On ... wrote:' quotes", () => {
    expect(stripQuoted("Yes, coming!\n\nOn Tue, 1 Dec 2026 at 10:00, Basil & Brass <rsvp@gmail.com> wrote:\n> Are you coming?")).toBe("Yes, coming!");
  });
  it("handles the wrote: line wrapped over two lines", () => {
    expect(stripQuoted("No sorry\n\nOn Tue, 1 Dec 2026 at 10:00, Basil & Brass <\nrsvp@gmail.com> wrote:\n> Are you coming?")).toBe("No sorry");
  });
  it("drops Outlook original-message blocks", () => {
    expect(stripQuoted("Count me in\r\n\r\n-----Original Message-----\r\nFrom: Basil\r\nAre you coming?")).toBe("Count me in");
    expect(stripQuoted("Count me in\n\n________________________________\nFrom: Basil & Brass\nSent: Tuesday")).toBe("Count me in");
  });
  it("drops > quoted lines and phone signatures", () => {
    expect(stripQuoted("maybe\n> Will you be attending?\n> yes")).toBe("maybe");
    expect(stripQuoted("Yes +1\n\nSent from my iPhone")).toBe("Yes +1");
  });
  it("keeps a bottom-posted reply", () => {
    expect(stripQuoted("On Tue, 1 Dec 2026 at 10:00, Basil & Brass <rsvp@gmail.com> wrote:\n> Will you be attending?\n\nYes, with my wife")).toBe("Yes, with my wife");
  });
  it("keeps a plain reply untouched", () => {
    expect(stripQuoted("Yes, I'm vegetarian and bringing my wife")).toBe("Yes, I'm vegetarian and bringing my wife");
  });
});

describe("keyword fallback parser", () => {
  it.each([
    ["Yes, count me in", "attending", 0],
    ["will bring my wife, yes I'll be there", "attending", 1],
    ["count me in, +2", "attending", 2],
    ["Yes! party of 3", "attending", 2],
    ["maybe, let me check", "unclear", null],
    ["yes, not sure if my husband can make it", "unclear", null],
    ["can't make it, sorry", "declined", 0],
    ["No", "declined", 0],
    ["please stop emailing me", "opt_out", 0],
    ["Unsubscribe", "opt_out", 0],
    ["Remove me from this list", "opt_out", 0],
    ["hello?", "unclear", null],
    ["", "unclear", null],
    ["Yes, coming with the kids", "unclear", null],
    ["No problem, I'll be there", "attending", 0],
    ["No worries, will be there", "attending", 0],
    ["No dietary restrictions, yes coming", "attending", 0],
    ["No, sorry", "declined", 0],
  ])("%s -> %s", (text, intent, plusOnes) => {
    const result = keywordParse(text);
    expect(result.intent).toBe(intent);
    expect(result.plusOnes).toBe(plusOnes);
    expect(result.source).toBe("keyword");
  });

  it("picks up dietary words when attending", () => {
    expect(keywordParse("Yes, just me, I'm vegetarian").dietary).toEqual([{ label: "Vegetarian", count: 1 }]);
  });

  it("guesses plus-ones conservatively", () => {
    expect(guessPlusOnes("bringing two")).toBe(2);
    expect(guessPlusOnes("just me")).toBe(0);
    expect(guessPlusOnes("with my partner")).toBe(1);
  });
});

describe("classifyInbound", () => {
  const view = (from: string, subject: string, headers: Record<string, string> = {}, contentType = "text/plain") => ({
    from, subject, contentType, headers: new Map(Object.entries(headers)),
  });
  it("spots bounces", () => {
    expect(classifyInbound(view("mailer-daemon@googlemail.com", "Delivery Status Notification (Failure)"), "rsvp@gmail.com")).toBe("bounce");
    expect(classifyInbound(view("a@x.test", "hi", {}, "multipart/report; report-type=delivery-status"), "rsvp@gmail.com")).toBe("bounce");
  });
  it("spots out-of-office replies", () => {
    expect(classifyInbound(view("a@x.test", "Re: [EV-01] RSVP", { "auto-submitted": "auto-replied" }), "rsvp@gmail.com")).toBe("out_of_office");
    expect(classifyInbound(view("a@x.test", "Automatic reply: [EV-01] RSVP"), "rsvp@gmail.com")).toBe("out_of_office");
    expect(classifyInbound(view("a@x.test", "Out of Office: back Monday"), "rsvp@gmail.com")).toBe("out_of_office");
  });
  it("spots our own mail and passes real replies", () => {
    expect(classifyInbound(view("rsvp@gmail.com", "x"), "rsvp@gmail.com")).toBe("self");
    expect(classifyInbound(view("a@x.test", "Re: [EV-01] RSVP: Dinner", { "auto-submitted": "no" }), "rsvp@gmail.com")).toBeNull();
  });
});

describe("addressing", () => {
  it("round-trips the plus-address", () => {
    const short = generateShortId();
    expect(short).toMatch(/^[a-z2-9]{8}$/);
    const address = replyToAddress("Rsvp.Desk@gmail.com", short);
    expect(plusTagFrom(`someone@else.test, ${address}`, "rsvp.desk@gmail.com")).toBe(short);
    expect(plusTagFrom("rsvp.desk@gmail.com", "rsvp.desk@gmail.com")).toBeNull();
  });
  it("reads the event code from a subject", () => {
    expect(eventCodeFromSubject("Re: [EV-01] RSVP: Dinner")).toBe("EV-01");
    expect(eventCodeFromSubject("Re: hello")).toBeNull();
  });
  it("extracts message ids from threading headers", () => {
    expect(messageIdsFrom("<a@b>", "<c@d> <a@b>")).toEqual(["<a@b>", "<c@d>"]);
  });
});

describe("parseRawEmail", () => {
  it("extracts headers, plus address and text", async () => {
    const draft = await parseRawEmail(
      { uid: 3, uidValidity: 9, receivedAt: new Date("2026-12-01T10:00:00Z"), source: new TextEncoder().encode(rawMail({ from: "Asha@X.test", to: "rsvp+abcd2345@gmail.com", subject: "Re: [EV-01] RSVP", body: "Yes", inReplyTo: "<m1@gmail.com>", messageId: "<g1@x.test>" })) },
      "rsvp@gmail.com",
    );
    expect(draft).toMatchObject({ messageId: "<g1@x.test>", fromEmail: "asha@x.test", subject: "Re: [EV-01] RSVP", inReplyTo: "<m1@gmail.com>", autoKind: null, imapUid: 3 });
    expect(draft.toAddresses).toContain("rsvp+abcd2345@gmail.com");
    expect(draft.rawText.trim()).toBe("Yes");
  });
  it("hashes a missing Message-ID so duplicates still dedupe", async () => {
    const source = new TextEncoder().encode("From: a@x.test\r\nSubject: hi\r\n\r\nyes\r\n");
    const a = await parseRawEmail({ uid: 1, uidValidity: 1, receivedAt: new Date(), source }, "rsvp@gmail.com");
    const b = await parseRawEmail({ uid: 1, uidValidity: 1, receivedAt: new Date(), source }, "rsvp@gmail.com");
    expect(a.messageId).toBe(b.messageId);
    expect(a.messageId).toMatch(/^<sha256-/);
  });
});

describe("LLM output handling", () => {
  it("validates and normalises the model's JSON", () => {
    const parsed = LlmReplySchema.parse({ intent: "attending", plus_ones: 1, dietary: [{ label: "veg", count: 1 }, { label: "Vegan", count: 1 }], reason: "x" });
    expect(fromLlm(parsed)).toEqual({ intent: "attending", plusOnes: 1, dietary: [{ label: "Vegetarian", count: 1 }, { label: "Vegan", count: 1 }], reason: "x", source: "llm" });
  });
  it("rejects malformed output", () => {
    expect(LlmReplySchema.safeParse({ intent: "yes", plus_ones: 1, dietary: [], reason: "" }).success).toBe(false);
  });
  it("drops dietary for decliners", () => {
    expect(fromLlm({ intent: "declined", plus_ones: 2, dietary: [{ label: "Vegan", count: 1 }], reason: "" })).toMatchObject({ plusOnes: 0, dietary: [] });
  });
});
