import type { GuestSnapshot } from "./types";

export interface SeatRequest {
  readonly guestId: string;
  readonly isVip: boolean;
  readonly partySize: number;
  readonly decidedAt: Date;
  readonly rowOrder: number;
}

export interface Allocation {
  readonly seated: ReadonlySet<string>;
  readonly waitlisted: ReadonlySet<string>;
  readonly seatsUsed: number;
}

function compareRequests(a: SeatRequest, b: SeatRequest): number {
  if (a.isVip !== b.isVip) return a.isVip ? -1 : 1;
  const byTime = a.decidedAt.getTime() - b.decidedAt.getTime();
  return byTime !== 0 ? byTime : a.rowOrder - b.rowOrder;
}

/**
 * VIPs first by reply time, then everyone else by reply time. Parties are never split:
 * a party that doesn't fit is waitlisted and allocation continues down the list.
 */
export function allocateSeats(requests: readonly SeatRequest[], capacity: number): Allocation {
  const ordered = [...requests].sort(compareRequests);
  const seated = new Set<string>();
  const waitlisted = new Set<string>();
  let seatsUsed = 0;
  for (const request of ordered) {
    if (seatsUsed + request.partySize <= capacity) {
      seated.add(request.guestId);
      seatsUsed += request.partySize;
    } else {
      waitlisted.add(request.guestId);
    }
  }
  return { seated, waitlisted, seatsUsed };
}

export function partySize(guest: Pick<GuestSnapshot, "plusOnes">): number {
  return 1 + guest.plusOnes;
}

export function seatRequestsFrom(guests: readonly GuestSnapshot[]): SeatRequest[] {
  return guests
    .filter((g) => g.state === "attending")
    .map((g) => ({
      guestId: g.id,
      isVip: g.isVip,
      partySize: partySize(g),
      decidedAt: g.decidedAt ?? new Date(8.64e15),
      rowOrder: g.rowOrder,
    }));
}
