export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** Manually advanced clock for tests. */
export class FakeClock implements Clock {
  private current: Date;
  constructor(start: Date) {
    this.current = new Date(start.getTime());
  }
  now(): Date {
    return new Date(this.current.getTime());
  }
  advanceMinutes(minutes: number): void {
    this.current = new Date(this.current.getTime() + minutes * 60_000);
  }
  set(date: Date): void {
    this.current = new Date(date.getTime());
  }
}
