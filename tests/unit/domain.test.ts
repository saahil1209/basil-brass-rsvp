import { describe, expect, it } from "vitest";
import { applyReply, MAX_PLUS_ONES } from "@/src/domain/applyReply";
import { allocateSeats, type SeatRequest } from "@/src/domain/allocate";
import { finalizeRun, dietaryForGuest } from "@/src/domain/finalize";
import { reminderToQueue, reminderDueAt, clarificationAllowed, closesAt } from "@/src/domain/schedule";
import type { GuestSnapshot, GuestState, ParsedReply, RunSnapshot } from "@/src/domain/types";

const T0 = new Date("2026-12-01T10:00:00.000Z");
const at = (minutes: number): Date => new Date(T0.getTime() + minutes * 60_000);

function guest(overrides: Partial<GuestSnapshot> = {}): GuestSnapshot {
  return {
    id: "g1", guestCode: "G001", name: "Asha", email: "a@x.com", isVip: false, rowOrder: 1, state: "pending",
    plusOnes: 0, dietary: [], decidedAt: null, inviteSentAt: T0, remindersSent: 0, clarificationQueuedAt: null, clarificationSentAt: null,
    ...overrides,
  };
}

function reply(intent: ParsedReply["intent"], plusOnes: number | null = 0, dietary: ParsedReply["dietary"] = []): ParsedReply {
  return { intent, plusOnes, dietary, reason: "", source: "keyword" };
}

const run: RunSnapshot = {
  id: "r1", shortId: "abc", eventCode: "EV-01", eventName: "Dinner", capacity: 10, hostEmail: "h@x.com",
  reminderMinutes: 2, windowMinutes: 10, startedAt: T0, closesAt: closesAt(T0, 10),
};

describe("applyReply state machine", () => {
  it("pending -> attending / declined / opted_out / unclear", () => {
    expect(applyReply(guest(), reply("attending", 1), at(1)).guest).toMatchObject({ state: "attending", plusOnes: 1, decidedAt: at(1) });
    expect(applyReply(guest(), reply("declined"), at(1)).guest.state).toBe("declined");
    expect(applyReply(guest(), reply("opt_out"), at(1)).guest.state).toBe("opted_out");
    const unclear = applyReply(guest(), reply("unclear", null), at(1));
    expect(unclear.guest.state).toBe("unclear");
    expect(unclear.effect.type).toBe("queue_clarification");
  });

  it("attending with unknown or absurd plus-ones is unclear", () => {
    expect(applyReply(guest(), reply("attending", null), at(1)).guest.state).toBe("unclear");
    expect(applyReply(guest(), reply("attending", MAX_PLUS_ONES + 1), at(1)).guest.state).toBe("unclear");
    expect(applyReply(guest(), reply("attending", 1.5), at(1)).guest.state).toBe("unclear");
  });

  it("unclear (clarification sent) -> attending / declined / opted_out / unclear_final", () => {
    const g = guest({ state: "unclear", clarificationQueuedAt: at(1), clarificationSentAt: at(2) });
    expect(applyReply(g, reply("attending", 0), at(3)).guest).toMatchObject({ state: "attending", decidedAt: at(3) });
    expect(applyReply(g, reply("declined"), at(3)).guest.state).toBe("declined");
    expect(applyReply(g, reply("opt_out"), at(3)).guest.state).toBe("opted_out");
    expect(applyReply(g, reply("unclear", null), at(3)).guest.state).toBe("unclear_final");
  });

  it("an unclear reply received before the clarification went out does not make it final", () => {
    const g = guest({ state: "unclear", clarificationQueuedAt: at(1), clarificationSentAt: at(2) });
    const result = applyReply(g, reply("unclear", null), at(1.5));
    expect(result.guest.state).toBe("unclear");
    expect(result.effect.type).toBe("ignored");
  });

  it("unclear before the clarification is sent stays unclear and does not queue a second one", () => {
    const g = guest({ state: "unclear", clarificationQueuedAt: at(1) });
    const result = applyReply(g, reply("unclear", null), at(1.5));
    expect(result.guest.state).toBe("unclear");
    expect(result.effect.type).toBe("ignored");
  });

  it("attending -> declined / opted_out / attending (updated, keeps seat priority)", () => {
    const g = guest({ state: "attending", plusOnes: 1, decidedAt: at(1), dietary: [{ label: "Vegan", count: 1 }] });
    expect(applyReply(g, reply("declined"), at(3)).guest).toMatchObject({ state: "declined", plusOnes: 0 });
    expect(applyReply(g, reply("opt_out"), at(3)).guest.state).toBe("opted_out");
    const updated = applyReply(g, reply("attending", 2), at(3)).guest;
    expect(updated).toMatchObject({ state: "attending", plusOnes: 2, decidedAt: at(1) });
    expect(updated.dietary).toEqual([{ label: "Vegan", count: 1 }]);
  });

  it("declined -> attending (changed mind, new reply time) / opted_out", () => {
    const g = guest({ state: "declined", decidedAt: at(1) });
    expect(applyReply(g, reply("attending", 0), at(4)).guest).toMatchObject({ state: "attending", decidedAt: at(4) });
    expect(applyReply(g, reply("opt_out"), at(4)).guest.state).toBe("opted_out");
  });

  it("unclear after a clear answer is ignored", () => {
    for (const state of ["attending", "declined"] as GuestState[]) {
      const result = applyReply(guest({ state, decidedAt: at(1) }), reply("unclear", null), at(2));
      expect(result.guest.state).toBe(state);
      expect(result.effect.type).toBe("ignored");
    }
  });

  it("unclear_final -> a later clear reply still wins", () => {
    const g = guest({ state: "unclear_final", clarificationQueuedAt: at(1), clarificationSentAt: at(2) });
    expect(applyReply(g, reply("attending", 0), at(5)).guest.state).toBe("attending");
    expect(applyReply(g, reply("unclear", null), at(5)).guest.state).toBe("unclear_final");
  });

  it("opted_out is terminal", () => {
    const g = guest({ state: "opted_out" });
    expect(applyReply(g, reply("attending", 0), at(5)).guest.state).toBe("opted_out");
  });

  it("does not mutate its input", () => {
    const g = guest();
    applyReply(g, reply("attending", 1), at(1));
    expect(g.state).toBe("pending");
  });
});

describe("allocateSeats", () => {
  const req = (guestId: string, partySize: number, minute: number, isVip = false, rowOrder = 0): SeatRequest => ({
    guestId, partySize, isVip, decidedAt: at(minute), rowOrder,
  });

  it("seats VIPs first even if they replied later", () => {
    const result = allocateSeats([req("a", 2, 1), req("v", 2, 5, true)], 3);
    expect([...result.seated]).toEqual(["v"]);
    expect([...result.waitlisted]).toEqual(["a"]);
  });

  it("orders non-VIPs by reply time", () => {
    const result = allocateSeats([req("late", 1, 5), req("early", 1, 1)], 1);
    expect([...result.seated]).toEqual(["early"]);
  });

  it("never splits a party and continues down the list", () => {
    const result = allocateSeats([req("a", 3, 1), req("big", 4, 2), req("small", 2, 3)], 5);
    expect([...result.seated].sort()).toEqual(["a", "small"]);
    expect([...result.waitlisted]).toEqual(["big"]);
    expect(result.seatsUsed).toBe(5);
  });

  it("fills capacity exactly", () => {
    const result = allocateSeats([req("a", 2, 1), req("b", 3, 2)], 5);
    expect(result.seated.size).toBe(2);
    expect(result.seatsUsed).toBe(5);
  });

  it("handles VIPs alone exceeding capacity", () => {
    const result = allocateSeats([req("v1", 3, 1, true), req("v2", 3, 2, true), req("n", 1, 0)], 4);
    expect([...result.seated].sort()).toEqual(["n", "v1"]);
    expect([...result.waitlisted]).toEqual(["v2"]);
  });

  it("breaks reply-time ties by roster order", () => {
    const result = allocateSeats([req("second", 1, 1, false, 2), req("first", 1, 1, false, 1)], 1);
    expect([...result.seated]).toEqual(["first"]);
  });
});

describe("finalizeRun", () => {
  it("maps states to final statuses, escalates unreplied VIPs and waitlists overflow", () => {
    const guests = [
      guest({ id: "1", guestCode: "G001", state: "attending", plusOnes: 1, decidedAt: at(1), rowOrder: 1 }),
      guest({ id: "2", guestCode: "G002", state: "declined", rowOrder: 2 }),
      guest({ id: "3", guestCode: "G003", state: "attending", plusOnes: 0, decidedAt: at(2), rowOrder: 3 }),
      guest({ id: "4", guestCode: "G004", state: "pending", isVip: true, rowOrder: 4 }),
      guest({ id: "5", guestCode: "G005", state: "unclear_final", rowOrder: 5 }),
      guest({ id: "6", guestCode: "G006", state: "opted_out", rowOrder: 6 }),
      guest({ id: "7", guestCode: "G007", state: "unclear", rowOrder: 7 }),
      guest({ id: "8", guestCode: "G008", state: "pending", rowOrder: 8 }),
    ];
    const outcome = finalizeRun(guests, 2);
    expect(outcome.results.map((r) => `${r.guestCode} ${r.status} ${r.count}`)).toEqual([
      "G001 ATTENDING 2", "G002 DECLINED 0", "G003 WAITLISTED 0", "G004 NO_REPLY 0",
      "G005 DECLINED 0", "G006 DECLINED 0", "G007 DECLINED 0", "G008 NO_REPLY 0",
    ]);
    expect(outcome.escalations.map((g) => g.guestCode)).toEqual(["G004"]);
    expect(outcome.waitlisted.map((g) => g.guestCode)).toEqual(["G003"]);
  });

  it("caps dietary counts at party size", () => {
    expect(dietaryForGuest(guest({ plusOnes: 1, dietary: [{ label: "Vegan", count: 5 }, { label: "Jain", count: 1 }] }))).toEqual([
      { label: "Vegan", count: 2 },
      { label: "Jain", count: 1 },
    ]);
  });
});

describe("reminder schedule", () => {
  it("queues reminder 1 after one gap and reminder 2 after two", () => {
    expect(reminderToQueue(guest(), run, at(1.9))).toBeNull();
    expect(reminderToQueue(guest(), run, at(2))).toBe(1);
    expect(reminderToQueue(guest({ remindersSent: 1 }), run, at(3))).toBeNull();
    expect(reminderToQueue(guest({ remindersSent: 1 }), run, at(4))).toBe(2);
    expect(reminderToQueue(guest({ remindersSent: 2 }), run, at(9))).toBeNull();
  });

  it("never schedules a reminder at or after close", () => {
    const shortRun = { ...run, reminderMinutes: 5, closesAt: closesAt(T0, 10) };
    expect(reminderDueAt(T0, 5, 1, shortRun.closesAt)).toEqual(at(5));
    expect(reminderDueAt(T0, 5, 2, shortRun.closesAt)).toBeNull();
    expect(reminderToQueue(guest({ remindersSent: 1 }), shortRun, at(9.9))).toBeNull();
    expect(reminderToQueue(guest(), run, at(10))).toBeNull();
  });

  it("only reminds pending guests whose invite went out", () => {
    expect(reminderToQueue(guest({ state: "unclear" }), run, at(3))).toBeNull();
    expect(reminderToQueue(guest({ state: "declined" }), run, at(3))).toBeNull();
    expect(reminderToQueue(guest({ inviteSentAt: null }), run, at(3))).toBeNull();
  });

  it("allows a clarification only once and only before close", () => {
    expect(clarificationAllowed(guest({ state: "unclear" }), run, at(3))).toBe(true);
    expect(clarificationAllowed(guest({ state: "unclear", clarificationSentAt: at(2) }), run, at(3))).toBe(false);
    expect(clarificationAllowed(guest({ state: "unclear" }), run, at(10))).toBe(false);
  });
});
