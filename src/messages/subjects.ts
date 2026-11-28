export const NO_EVENT_ID = "NO-EVENT-ID";

export function eventTag(eventCode: string | null): string {
  return `[${eventCode && eventCode.trim() !== "" ? eventCode.trim() : NO_EVENT_ID}]`;
}

export const subjects = {
  invite: (eventCode: string, eventName: string): string => `${eventTag(eventCode)} RSVP: ${eventName}`,
  reminder: (eventCode: string, eventName: string): string => `${eventTag(eventCode)} Reminder: RSVP for ${eventName}`,
  clarification: (eventCode: string, eventName: string): string =>
    `${eventTag(eventCode)} Quick question about your RSVP for ${eventName}`,
  waitlist: (eventCode: string, eventName: string): string => `${eventTag(eventCode)} Waitlist: ${eventName}`,
  escalation: (eventCode: string, guestCode: string): string => `${eventTag(eventCode)} ESCALATION [${guestCode}]`,
  finalHeadcount: (eventCode: string): string => `${eventTag(eventCode)} Final headcount`,
  rosterRejected: (eventCode: string | null): string => `${eventTag(eventCode)} Roster rejected`,
} as const;
