import type { RosterError } from "../roster/types";
import { describeError } from "../roster/parseRoster";

const SIGN_OFF = "Warm regards,\nBasil & Brass";

function greeting(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return `Hi ${first && first.length > 0 ? first : "there"},`;
}

const RSVP_QUESTIONS = [
  "1. Will you be attending?",
  "2. Will you be bringing anyone? If so, how many people?",
  "3. Do you or your guests have any dietary requirements?",
].join("\n");

export function inviteBody(name: string, eventName: string): string {
  return [
    greeting(name),
    `You're invited to ${eventName}. Could you reply to this email and let us know:`,
    RSVP_QUESTIONS,
    "Just reply in your own words, for example: \"Yes, coming with my wife, she's vegetarian.\"",
    SIGN_OFF,
  ].join("\n\n");
}

export function reminderBody(name: string, eventName: string, reminderNumber: number): string {
  const opener =
    reminderNumber === 1
      ? `A quick reminder that we haven't yet heard back from you about ${eventName}.`
      : `This is our last reminder about ${eventName}. We'd love to know if you can make it.`;
  return [greeting(name), opener, "Please reply to this email and let us know:", RSVP_QUESTIONS, SIGN_OFF].join("\n\n");
}

export function clarificationBody(name: string, eventName: string): string {
  return [
    greeting(name),
    `Thanks for your reply about ${eventName}. We weren't quite sure from it whether you'll be attending, or how many people you'll be bringing.`,
    "Could you reply with a clear yes or no, and the number of people coming with you (0 if it's just you)? Any dietary requirements are welcome too.",
    "If we don't get a clear answer before RSVPs close, we'll have to count you as not attending.",
    SIGN_OFF,
  ].join("\n\n");
}

export function waitlistBody(name: string, eventName: string): string {
  return [
    greeting(name),
    `Thank you for your RSVP to ${eventName}. Unfortunately the event is now full.`,
    "You are on the waitlist and do not currently have a seat. We'll be in touch if a seat becomes available.",
    SIGN_OFF,
  ].join("\n\n");
}

export interface EscalationGuest {
  readonly guestCode: string;
  readonly name: string;
  readonly email: string;
}

export function escalationBody(guest: EscalationGuest, eventCode: string, eventName: string): string {
  return [
    `VIP guest ${guest.guestCode} has not replied and the RSVP window for ${eventCode} (${eventName}) has closed.`,
    `Guest ID: ${guest.guestCode}\nName: ${guest.name || "(no name given)"}\nEmail: ${guest.email}\nVIP: yes`,
    "They have not been counted in the final headcount (status NO_REPLY).",
    "Please contact them directly to confirm whether they're coming.",
  ].join("\n\n");
}

export function rosterRejectedBody(errors: readonly RosterError[]): string {
  const lines = errors.map((e) => `- ${describeError(e)}`);
  return [
    "Your roster upload was rejected and no emails have been sent to guests.",
    `Problems found (${errors.length}):\n${lines.join("\n")}`,
    "Please fix these and upload the file again.",
  ].join("\n\n");
}
