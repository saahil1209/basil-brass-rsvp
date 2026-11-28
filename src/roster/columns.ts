/**
 * Every sheet name and column header the roster reader understands.
 * When the official template arrives, update this file (and only this file)
 * to match it. Matching ignores case, spaces, underscores and punctuation.
 */

export const GUEST_FIELDS = ["guestCode", "name", "email", "vip"] as const;
export type GuestField = (typeof GUEST_FIELDS)[number];

export const EVENT_FIELDS = [
  "eventCode",
  "eventName",
  "capacity",
  "hostEmail",
  "reminderMinutes",
  "windowMinutes",
] as const;
export type EventField = (typeof EVENT_FIELDS)[number];

export const GUEST_SHEET_ALIASES = ["Guests", "Guest List", "Guestlist", "Guest Roster", "Roster", "Invitees"];
export const EVENT_SHEET_ALIASES = ["Event", "Event Details", "Event Info", "Event Settings", "Details", "Settings"];

export const GUEST_COLUMN_ALIASES: Readonly<Record<GuestField, readonly string[]>> = {
  guestCode: ["Guest ID", "guest_id", "GuestID", "ID", "Guest Code", "Guest No", "Guest Number"],
  name: ["Name", "Guest Name", "Full Name", "Guest"],
  email: ["Email", "Email Address", "E-mail", "Guest Email", "Mail"],
  vip: ["VIP", "Is VIP", "VIP Status", "VIP (yes/no)", "VIP?"],
};

export const EVENT_COLUMN_ALIASES: Readonly<Record<EventField, readonly string[]>> = {
  eventCode: ["Event ID", "event_id", "EventID", "ID", "Event Code"],
  eventName: ["Event name", "Event", "Name", "Event Title", "Title"],
  capacity: ["Venue capacity", "Capacity", "Max capacity", "Seats", "Venue Seats"],
  hostEmail: ["Host email", "Host", "Host Email Address", "Organiser email", "Organizer email"],
  reminderMinutes: [
    "Reminder gap",
    "Reminder gap (minutes)",
    "Reminder gap minutes",
    "Reminder",
    "Reminder minutes",
    "Reminder after (minutes)",
    "Minutes before reminder",
  ],
  windowMinutes: [
    "RSVP window",
    "RSVP window (minutes)",
    "RSVP window minutes",
    "Window",
    "Window minutes",
    "RSVP deadline (minutes)",
  ],
};

/** Fields that must have a column for the guest sheet to be usable. */
export const REQUIRED_GUEST_COLUMNS: readonly GuestField[] = ["guestCode", "email"];

/** Human-readable names used in error messages. */
export const GUEST_FIELD_LABELS: Readonly<Record<GuestField, string>> = {
  guestCode: "guest ID",
  name: "name",
  email: "email",
  vip: "VIP",
};

export const EVENT_FIELD_LABELS: Readonly<Record<EventField, string>> = {
  eventCode: "event ID",
  eventName: "event name",
  capacity: "venue capacity",
  hostEmail: "host email",
  reminderMinutes: "reminder gap",
  windowMinutes: "RSVP window",
};

export const VIP_TRUE_VALUES = ["yes", "y", "true", "1"];
export const VIP_FALSE_VALUES = ["no", "n", "false", "0"];

/** Lowercase and strip everything except letters and digits. */
export function normaliseHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function buildLookup<F extends string>(aliases: Readonly<Record<F, readonly string[]>>): Map<string, F> {
  const lookup = new Map<string, F>();
  for (const field of Object.keys(aliases) as F[]) {
    for (const alias of aliases[field]) {
      const key = normaliseHeader(alias);
      if (!lookup.has(key)) lookup.set(key, field);
    }
  }
  return lookup;
}

const guestLookup = buildLookup(GUEST_COLUMN_ALIASES);
const eventLookup = buildLookup(EVENT_COLUMN_ALIASES);

export function matchGuestHeader(header: string): GuestField | null {
  return guestLookup.get(normaliseHeader(header)) ?? null;
}

export function matchEventHeader(header: string): EventField | null {
  return eventLookup.get(normaliseHeader(header)) ?? null;
}

export function sheetNameMatches(sheetName: string, aliases: readonly string[]): boolean {
  const key = normaliseHeader(sheetName);
  return aliases.some((alias) => normaliseHeader(alias) === key);
}
