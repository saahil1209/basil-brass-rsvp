export interface RosterGuest {
  readonly guestCode: string;
  readonly name: string;
  readonly email: string;
  readonly isVip: boolean;
  readonly rowNumber: number;
}

export interface RosterEvent {
  readonly eventCode: string;
  readonly eventName: string;
  readonly capacity: number;
  readonly hostEmail: string;
  readonly reminderMinutes: number;
  readonly windowMinutes: number;
}

export interface Roster {
  readonly event: RosterEvent;
  readonly guests: readonly RosterGuest[];
}

export interface RosterError {
  readonly sheet: string;
  readonly row: number | null;
  readonly field: string | null;
  readonly message: string;
  /** Guest ID of the offending row, when known. Used for plain-language display. */
  readonly guestId?: string;
}

/** One sheet as plain text cells. rows[i] is Excel row i+1. */
export interface RawSheet {
  readonly name: string;
  readonly rows: readonly (readonly string[])[];
}

export interface RawWorkbook {
  readonly sheets: readonly RawSheet[];
}

export type RosterResult =
  | { readonly ok: true; readonly roster: Roster }
  | {
      readonly ok: false;
      readonly errors: readonly RosterError[];
      /** Best-effort values so the host can still be told what went wrong. */
      readonly eventCode: string | null;
      readonly hostEmail: string | null;
    };
