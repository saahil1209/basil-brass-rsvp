import { beforeEach, describe, expect, it } from "vitest";
import { createRepo } from "@/src/db/repo";
import type { Repo } from "@/src/db/types";
import type { ParsedReply } from "@/src/domain/types";
import { FakeEmailReceiver, FakeEmailSender } from "@/src/email/fakes";
import { FakeClock } from "@/src/lib/clock";
import { createKeywordReader, type ReplyReader } from "@/src/replies/llmReader";
import { handleUpload, type UploadAccepted } from "@/src/services/upload";
import { closeRunNow } from "@/src/tick/queue";
import { forceClose, tick } from "@/src/tick/tick";
import { DEFAULT_TICK_CONFIG, emptySummary, type TickDeps } from "@/src/tick/types";
import { createTestDb } from "../helpers/pglite";
import { quoted, rawMail } from "../helpers/mail";
import { buildWorkbook, EVENT_HEADER, GUEST_HEADER, standardSheets } from "../helpers/workbook";

const ACCOUNT = "rsvp@gmail.com";
const HOST = "host@client.test";
const T0 = new Date("2026-12-01T10:00:00.000Z");
const at = (minutes: number): Date => new Date(T0.getTime() + minutes * 60_000);

/** Deterministic stand-in for the LLM so the integration test checks the pipeline, not the model. */
function scriptedReader(script: Record<string, Omit<ParsedReply, "source" | "reason">>): ReplyReader {
  return {
    async read(text: string): Promise<ParsedReply> {
      const key = Object.keys(script).find((k) => text.toLowerCase().includes(k));
      if (!key) throw new Error(`unscripted reply: ${text}`);
      return { ...script[key]!, reason: key, source: "llm" };
    },
  };
}

interface World {
  repo: Repo;
  sender: FakeEmailSender;
  receiver: FakeEmailReceiver;
  clock: FakeClock;
  deps: TickDeps;
}

async function makeWorld(reader: ReplyReader = createKeywordReader()): Promise<World> {
  const repo = createRepo(await createTestDb());
  const sender = new FakeEmailSender();
  const receiver = new FakeEmailReceiver();
  const clock = new FakeClock(T0);
  const deps: TickDeps = { repo, sender, receiver, reader, clock, config: { ...DEFAULT_TICK_CONFIG, account: ACCOUNT } };
  return { repo, sender, receiver, clock, deps };
}

async function upload(world: World, sheets = standardSheets()): Promise<ReturnType<typeof handleUpload>> {
  return handleUpload(await buildWorkbook(sheets), { repo: world.repo, clock: world.clock, appBaseUrl: "https://app.test" });
}

const GUESTS = [
  ["G001", "Asha Rao", "asha@x.test", "yes"],
  ["G002", "Bilal Khan", "bilal@x.test", "no"],
  ["G003", "Chitra Iyer", "chitra@x.test", "no"],
  ["G004", "Dev Mehta", "dev@x.test", "yes"],
  ["G005", "Esha Shah", "esha@x.test", "no"],
  ["G006", "Farhan Ali", "farhan@x.test", "no"],
  ["G007", "Gita Nair", "gita@x.test", "no"],
];

const SCRIPT = {
  "coming with my wife": { intent: "attending", plusOnes: 1, dietary: [{ label: "Vegetarian", count: 1 }, { label: "Jain", count: 1 }] },
  "can't make it": { intent: "declined", plusOnes: 0, dietary: [] },
  "maybe": { intent: "unclear", plusOnes: null, dietary: [] },
  "yes, just me": { intent: "attending", plusOnes: 0, dietary: [] },
  "bringing 2": { intent: "attending", plusOnes: 2, dietary: [{ label: "Vegan", count: 3 }] },
  "stop emailing": { intent: "opt_out", plusOnes: 0, dietary: [] },
  "with my husband": { intent: "attending", plusOnes: 1, dietary: [] },
  "actually yes": { intent: "attending", plusOnes: 0, dietary: [] },
} as const satisfies Record<string, Omit<ParsedReply, "source" | "reason">>;

describe("a whole event through tick()", () => {
  let world: World;
  let runId: string;
  let replyTo: string;

  beforeEach(async () => {
    world = await makeWorld(scriptedReader(SCRIPT));
    const result = await upload(world, [
      { name: "Guests", rows: [GUEST_HEADER, ...GUESTS] },
      { name: "Event", rows: [EVENT_HEADER, ["EV-01", "Founders Dinner", 5, HOST, 2, 10]] },
    ]);
    expect(result.ok).toBe(true);
    runId = (result as UploadAccepted).runId;
    const run = await world.repo.getRun(runId);
    replyTo = `rsvp+${run!.shortId}@gmail.com`;
  });

  function reply(from: string, body: string, minute: number, extra: { inReplyTo?: string; headers?: Record<string, string>; subject?: string } = {}): void {
    world.receiver.deliver(
      rawMail({ from, to: replyTo, subject: extra.subject ?? "Re: [EV-01] RSVP: Founders Dinner", body: quoted(body), ...extra }),
      at(minute),
    );
  }

  async function tickAt(minute: number): Promise<void> {
    world.clock.set(at(minute));
    const summary = await tick(world.deps);
    expect(summary.ran).toBe(true);
    expect(summary.errors).toEqual([]);
  }

  it("runs invites -> replies -> reminders -> clarification -> close and emails the exact final report", async () => {
    await tickAt(0);
    expect(world.sender.sent).toHaveLength(7);
    expect(world.sender.sent.every((e) => e.subject === "[EV-01] RSVP: Founders Dinner" && e.replyTo === replyTo)).toBe(true);

    reply("gita@x.test", "Yes, coming with my husband", 0.5);
    reply("asha@x.test", "Yes! coming with my wife. I'm vegetarian, she's Jain", 1);
    reply("bilal@x.test", "Sorry, can't make it", 1);
    reply("farhan@x.test", "Please stop emailing me", 1);
    reply("esha@x.test", "I am out of the office until Monday.", 1, { subject: "Automatic reply: [EV-01] RSVP: Founders Dinner", headers: { "Auto-Submitted": "auto-replied" } });
    reply("stranger@x.test", "Who is this?", 1);
    await tickAt(1);

    reply("chitra@x.test", "maybe, let me check", 1.5);
    await tickAt(2);
    const clarification = world.sender.to("chitra@x.test").find((e) => e.subject.startsWith("[EV-01] Quick question"));
    expect(clarification).toBeDefined();
    expect(world.sender.to("dev@x.test").map((e) => e.subject)).toContain("[EV-01] Reminder: RSVP for Founders Dinner");
    expect(world.sender.to("esha@x.test").map((e) => e.subject)).toContain("[EV-01] Reminder: RSVP for Founders Dinner");

    // Chitra answers the clarification in-thread, from a different subject line.
    world.receiver.deliver(
      rawMail({ from: "chitra@x.test", to: replyTo, subject: "Re: quick question", body: quoted("Yes, just me"), inReplyTo: clarification!.messageId }),
      at(3),
    );
    await tickAt(3);
    await tickAt(4);
    reply("esha@x.test", "Yes, bringing 2 friends", 5);
    for (const minute of [5, 6, 7, 8, 9]) await tickAt(minute);
    await tickAt(10);
    reply("bilal@x.test", "actually yes I can come", 10.5);
    await tickAt(11);

    const hostMail = world.sender.to(HOST);
    expect(hostMail.map((e) => e.subject)).toEqual(["[EV-01] ESCALATION [G004]", "[EV-01] Final headcount"]);
    expect(hostMail[1]!.text).toBe(
      [
        "G001 | ATTENDING | 2",
        "G002 | DECLINED | 0",
        "G003 | ATTENDING | 1",
        "G004 | NO_REPLY | 0",
        "G005 | WAITLISTED | 0",
        "G006 | DECLINED | 0",
        "G007 | ATTENDING | 2",
        "",
        "Total headcount: 5",
        "",
        "Dietary requirements:",
        "Vegetarian: 1",
        "Jain: 1",
      ].join("\n"),
    );

    // Waitlist notice went to Esha, before the final report.
    const waitlist = world.sender.to("esha@x.test").filter((e) => e.subject === "[EV-01] Waitlist: Founders Dinner");
    expect(waitlist).toHaveLength(1);
    const order = world.sender.sent.map((e) => e.subject);
    expect(order.indexOf("[EV-01] ESCALATION [G004]")).toBeLessThan(order.indexOf("[EV-01] Waitlist: Founders Dinner"));
    expect(order.indexOf("[EV-01] Waitlist: Founders Dinner")).toBeLessThan(order.indexOf("[EV-01] Final headcount"));

    // Decliners and opt-outs got the invite and nothing else.
    expect(world.sender.to("bilal@x.test")).toHaveLength(1);
    expect(world.sender.to("farhan@x.test")).toHaveLength(1);
    // Dev (VIP, silent) got exactly 2 reminders; Chitra got no reminders, one clarification.
    expect(world.sender.to("dev@x.test").filter((e) => e.subject.includes("Reminder"))).toHaveLength(2);
    expect(world.sender.to("chitra@x.test").map((e) => e.subject)).toEqual([
      "[EV-01] RSVP: Founders Dinner",
      "[EV-01] Quick question about your RSVP for Founders Dinner",
    ]);
    // Every email carries the event tag.
    expect(world.sender.sent.every((e) => e.subject.startsWith("[EV-01] "))).toBe(true);
    // Every email has a branded HTML alternative; the final report's plain text is still the exact report.
    expect(world.sender.sent.every((e) => e.html?.includes("Founders Dinner"))).toBe(true);
    const finalEmail = world.sender.sent.find((e) => e.subject === "[EV-01] Final headcount");
    expect(finalEmail?.text.startsWith("G001 | ")).toBe(true);
    expect(finalEmail?.html).toContain("Total headcount");

    const inbound = await world.repo.listInboundForRun(runId);
    expect(inbound.find((m) => m.fromEmail === "bilal@x.test" && m.outcome === "ignored:after_close")).toBeDefined();
    const run = await world.repo.getRun(runId);
    expect(run?.status).toBe("closed");
  });

  it("is idempotent: repeated ticks at the same moment send nothing twice", async () => {
    await tickAt(0);
    await tickAt(0);
    world.clock.set(at(2));
    await tick(world.deps);
    await tick(world.deps);
    world.clock.set(at(10));
    await tick(world.deps);
    await tick(world.deps);
    const subjects = world.sender.sent.map((e) => `${e.to} ${e.subject}`);
    expect(new Set(subjects).size).toBe(subjects.length);
    expect(world.sender.to(HOST).filter((e) => e.subject === "[EV-01] Final headcount")).toHaveLength(1);
  });

  it("skips the tick while another tick holds the lock", async () => {
    await world.repo.tryAcquireLock("someone-else", world.clock.now(), 90);
    const summary = await tick(world.deps);
    expect(summary.ran).toBe(false);
    expect(world.sender.sent).toHaveLength(0);
  });

  it("retries a failed send on the next tick, then gives up after 3 attempts without blocking others", async () => {
    world.sender.failNext(1);
    await tickAt(0);
    expect(world.sender.sent).toHaveLength(6);
    await tickAt(0.5);
    expect(world.sender.sent).toHaveLength(7);

    world.sender.failNext(3);
    world.receiver.deliver(rawMail({ from: "chitra@x.test", to: replyTo, subject: "Re: x", body: "maybe" }), at(0.6));
    await tickAt(1);
    await tickAt(1.1);
    await tickAt(1.2);
    const outbox = await world.repo.listOutboxForRun(runId);
    const clar = outbox.find((o) => o.kind === "clarification");
    expect(clar?.status).toBe("failed");
    expect(clar?.attempts).toBe(3);
  });

  it("force close works mid-window and later ticks do nothing more", async () => {
    await tickAt(0);
    const run = await world.repo.getRun(runId);
    expect(await closeRunNow(run!, world.deps, emptySummary())).toBe(true);
    expect(await closeRunNow(run!, world.deps, emptySummary())).toBe(false);
    await tickAt(3);
    expect(world.sender.to(HOST).map((e) => e.subject)).toEqual([
      "[EV-01] ESCALATION [G001]",
      "[EV-01] ESCALATION [G004]",
      "[EV-01] Final headcount",
    ]);
    expect(world.sender.sent.filter((e) => e.subject.includes("Reminder"))).toHaveLength(0);
  });
});

describe("closing never loses replies", () => {
  it("defers close while a reply backlog remains, then counts every reply", async () => {
    const world = await makeWorld();
    const small: TickDeps = { ...world.deps, config: { ...world.deps.config, inboundBatch: 2 } };
    const result = (await upload(world)) as UploadAccepted;
    await tick(small);
    const run = await world.repo.getRun(result.runId);
    const to = `rsvp+${run!.shortId}@gmail.com`;
    for (const [from, minute] of [["asha@example.com", 9.5], ["bilal@example.com", 9.6], ["chitra@example.com", 9.7]] as const) {
      world.receiver.deliver(rawMail({ from, to, subject: "Re: [EV-01] RSVP", body: "Yes, count me in" }), at(minute));
    }
    world.clock.set(at(10));
    const first = await tick(small);
    expect(first.closeDeferred).toBe(true);
    expect((await world.repo.getRun(result.runId))?.status).toBe("active");
    world.clock.set(at(10.2));
    await tick(small);
    world.clock.set(at(10.4));
    await tick(small);
    const final = world.sender.to("host@example.com").find((e) => e.subject === "[EV-01] Final headcount");
    expect(final?.text.split("\n").slice(0, 3)).toEqual(["G001 | ATTENDING | 1", "G002 | ATTENDING | 1", "G003 | ATTENDING | 1"]);
  });

  it("force close reads pending replies first", async () => {
    const world = await makeWorld();
    const result = (await upload(world)) as UploadAccepted;
    await tick(world.deps);
    world.receiver.deliver(rawMail({ from: "asha@example.com", to: ACCOUNT, subject: "Re: [EV-01] RSVP", body: "Yes, count me in" }), at(0.5));
    world.clock.set(at(1));
    const summary = await forceClose(world.deps, result.runId);
    expect(summary.closedRun).toBe(true);
    const final = world.sender.to("host@example.com").find((e) => e.subject === "[EV-01] Final headcount");
    expect(final?.text.startsWith("G001 | ATTENDING | 1")).toBe(true);
  });
});

describe("upload edge cases", () => {
  it("still returns the errors and emails the host if recording the rejection fails", async () => {
    const world = await makeWorld();
    const repo: Repo = { ...world.repo, recordRejectedUpload: async () => { throw new Error("db down"); } };
    const outcome = await handleUpload(await buildWorkbook(standardSheets({ event: [["EV-01", "X", 0, HOST, 2, 10]] })), { repo, clock: world.clock, appBaseUrl: "" });
    expect(outcome.ok).toBe(false);
    expect(outcome.ok ? null : outcome.hostNotified).toBe(true);
  });

  it("rejects a bad roster, emails the host and sends nothing to guests", async () => {
    const world = await makeWorld();
    const result = await upload(world, standardSheets({ guests: [["G001", "A", "", "yes"], ["G001", "B", "b@x.test", "no"]], event: [["EV-07", "X", 0, HOST, 2, 10]] }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.hostNotified).toBe(true);
    expect(result.errors.map((e) => e.text)).toEqual([
      "Guests sheet, row 2 (G001): email is missing",
      "Guests sheet, row 3 (G001): guest ID G001 is duplicated (also on row 2)",
      "Event sheet, row 2: venue capacity must be greater than zero",
    ]);
    await tick(world.deps);
    expect(world.sender.sent).toHaveLength(1);
    expect(world.sender.sent[0]).toMatchObject({ to: HOST, subject: "[EV-07] Roster rejected" });
    expect(world.sender.sent[0]!.text).toContain("- Guests sheet, row 2 (G001): email is missing");
  });

  it("uses [NO-EVENT-ID] when the event ID is missing", async () => {
    const world = await makeWorld();
    await upload(world, standardSheets({ event: [["", "X", 10, HOST, 2, 10]] }));
    await tick(world.deps);
    expect(world.sender.sent.map((e) => e.subject)).toEqual(["[NO-EVENT-ID] Roster rejected"]);
  });

  it("does not email anyone when the host email is invalid", async () => {
    const world = await makeWorld();
    const result = await upload(world, standardSheets({ event: [["EV-01", "X", 10, "nope", 2, 10]] }));
    expect(result.ok ? null : result.hostNotified).toBe(false);
    await tick(world.deps);
    expect(world.sender.sent).toHaveLength(0);
  });

  it("rejects a non-xlsx file", async () => {
    const world = await makeWorld();
    const result = await handleUpload(new TextEncoder().encode("a,b,c"), { repo: world.repo, clock: world.clock, appBaseUrl: "" });
    expect(result.ok).toBe(false);
  });

  it("allows a re-upload with the same event ID as a separate run; subject matching picks the newest", async () => {
    const world = await makeWorld();
    const first = (await upload(world)) as UploadAccepted;
    world.clock.set(at(1));
    const second = (await upload(world)) as UploadAccepted;
    expect(second.runId).not.toBe(first.runId);
    world.receiver.deliver(rawMail({ from: "asha@example.com", to: ACCOUNT, subject: "Re: [EV-01] RSVP: Founders Dinner", body: "Yes, count me in" }), at(1.5));
    world.clock.set(at(2));
    await tick(world.deps);
    const newest = await world.repo.listGuests(second.runId);
    const oldest = await world.repo.listGuests(first.runId);
    expect(newest.find((g) => g.guestCode === "G001")?.state).toBe("attending");
    expect(oldest.find((g) => g.guestCode === "G001")?.state).toBe("pending");
  });

  it("keeps working on the keyword fallback and never crashes on junk mail", async () => {
    const world = await makeWorld();
    const result = await upload(world);
    const run = await world.repo.getRun((result as UploadAccepted).runId);
    const replyTo = `rsvp+${run!.shortId}@gmail.com`;
    world.receiver.deliver(`To: ${replyTo}\r\nSubject: [EV-01]\r\n\r\n\u0000\u0001 not really an email`, at(0.5));
    world.receiver.deliver(rawMail({ from: "mailer-daemon@googlemail.com", to: replyTo, subject: "Delivery Status Notification (Failure) [EV-01]", body: "bounced" }), at(0.5));
    world.clock.set(at(1));
    const summary = await tick(world.deps);
    expect(summary.ran).toBe(true);
    expect(summary.polled).toBe(2);
    expect(summary.processed).toBeGreaterThanOrEqual(1);
  });

  it("never reads or marks read mail that is not for an active run", async () => {
    const world = await makeWorld();
    world.receiver.deliver(rawMail({ from: "friend@example.com", to: ACCOUNT, subject: "Lunch?", body: "free tomorrow?" }), at(0));
    world.clock.set(at(0));
    expect((await tick(world.deps)).polled).toBe(0);

    await upload(world);
    world.receiver.deliver(rawMail({ from: "school@example.com", to: ACCOUNT, subject: "Timetable update", body: "room change" }), at(0.5));
    world.receiver.deliver(rawMail({ from: "x@example.com", to: "rsvp+zzzzzzzz@gmail.com", subject: "Other plus tag", body: "hi" }), at(0.5));
    world.receiver.deliver(rawMail({ from: "y@example.com", to: ACCOUNT, subject: "About [EV-99] instead", body: "hi" }), at(0.5));
    world.clock.set(at(1));
    const summary = await tick(world.deps);
    expect(summary.polled).toBe(0);
    expect(world.receiver.unseenCount()).toBe(4);
  });
});
