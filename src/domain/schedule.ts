import type { GuestSnapshot, RunSnapshot } from "./types";

export const MAX_REMINDERS = 2;
const MS_PER_MINUTE = 60_000;

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * MS_PER_MINUTE);
}

export function closesAt(startedAt: Date, windowMinutes: number): Date {
  return addMinutes(startedAt, windowMinutes);
}

/** When reminder k (1-based) is due, or null if it would fall at or after close. */
export function reminderDueAt(inviteSentAt: Date, reminderMinutes: number, k: number, runClosesAt: Date): Date | null {
  if (k < 1 || k > MAX_REMINDERS) return null;
  const due = addMinutes(inviteSentAt, k * reminderMinutes);
  return due.getTime() < runClosesAt.getTime() ? due : null;
}

/** The reminder number that should be queued now for this guest, or null. */
export function reminderToQueue(guest: GuestSnapshot, run: RunSnapshot, now: Date): number | null {
  if (guest.state !== "pending" || !guest.inviteSentAt) return null;
  if (now.getTime() >= run.closesAt.getTime()) return null;
  const next = guest.remindersSent + 1;
  const due = reminderDueAt(guest.inviteSentAt, run.reminderMinutes, next, run.closesAt);
  return due && now.getTime() >= due.getTime() ? next : null;
}

export function isPastClose(run: RunSnapshot, now: Date): boolean {
  return now.getTime() >= run.closesAt.getTime();
}

/** Clarification is sent only while the run is open and only once. */
export function clarificationAllowed(guest: GuestSnapshot, run: RunSnapshot, now: Date): boolean {
  return guest.state === "unclear" && !guest.clarificationSentAt && !isPastClose(run, now);
}
