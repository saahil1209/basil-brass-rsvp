import { allocateSeats, partySize, seatRequestsFrom } from "./allocate";
import type { DietaryCount, FinalStatus, GuestSnapshot, GuestState } from "./types";

export interface FinalGuestResult {
  readonly guestId: string;
  readonly guestCode: string;
  readonly status: FinalStatus;
  readonly count: number;
}

export interface FinalOutcome {
  readonly results: readonly FinalGuestResult[];
  readonly escalations: readonly GuestSnapshot[];
  readonly waitlisted: readonly GuestSnapshot[];
  readonly attending: readonly GuestSnapshot[];
}

const STATUS_BY_STATE: Readonly<Record<Exclude<GuestState, "attending">, FinalStatus>> = {
  pending: "NO_REPLY",
  declined: "DECLINED",
  opted_out: "DECLINED",
  unclear: "DECLINED",
  unclear_final: "DECLINED",
};

/** Pure: decide every guest's final status at window close. Guests must be in roster order. */
export function finalizeRun(guests: readonly GuestSnapshot[], capacity: number): FinalOutcome {
  const allocation = allocateSeats(seatRequestsFrom(guests), capacity);
  const results = guests.map((guest): FinalGuestResult => {
    if (guest.state === "attending") {
      const seated = allocation.seated.has(guest.id);
      return { guestId: guest.id, guestCode: guest.guestCode, status: seated ? "ATTENDING" : "WAITLISTED", count: seated ? partySize(guest) : 0 };
    }
    return { guestId: guest.id, guestCode: guest.guestCode, status: STATUS_BY_STATE[guest.state], count: 0 };
  });
  return {
    results,
    escalations: guests.filter((g) => g.isVip && g.state === "pending"),
    waitlisted: guests.filter((g) => allocation.waitlisted.has(g.id)),
    attending: guests.filter((g) => allocation.seated.has(g.id)),
  };
}

/** One count per person per requirement, capped at the party size. */
export function dietaryForGuest(guest: GuestSnapshot): DietaryCount[] {
  const size = partySize(guest);
  const totals = new Map<string, number>();
  for (const item of guest.dietary) {
    if (item.count <= 0) continue;
    totals.set(item.label, Math.min(size, (totals.get(item.label) ?? 0) + Math.floor(item.count)));
  }
  return [...totals].map(([label, count]) => ({ label, count }));
}
