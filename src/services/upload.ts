import { randomUUID } from "node:crypto";
import { closesAt } from "../domain/schedule";
import type { Repo } from "../db/types";
import type { Clock } from "../lib/clock";
import { generateShortId } from "../replies/addressing";
import { describeError, fileError, parseRoster } from "../roster/parseRoster";
import { readWorkbook } from "../roster/readWorkbook";
import type { RosterError, RosterResult } from "../roster/types";
import { logError } from "../lib/log";
import { inviteDrafts, rejectedDraft } from "./drafts";

export interface UploadDeps {
  readonly repo: Repo;
  readonly clock: Clock;
  readonly appBaseUrl: string;
}

export interface UploadAccepted {
  readonly ok: true;
  readonly runId: string;
  readonly eventId: string;
  readonly guestCount: number;
  readonly closesAt: string;
  readonly statusUrl: string;
}

export interface UploadRejected {
  readonly ok: false;
  readonly errors: readonly (RosterError & { readonly text: string })[];
  readonly hostNotified: boolean;
}

export type UploadOutcome = UploadAccepted | UploadRejected;

/** Parse and validate only; no I/O beyond reading the bytes. */
export async function validateUpload(bytes: Uint8Array): Promise<RosterResult> {
  const read = await readWorkbook(bytes);
  return read.ok ? parseRoster(read.workbook) : fileError(read.message);
}

async function reject(result: Extract<RosterResult, { ok: false }>, deps: UploadDeps): Promise<UploadRejected> {
  const now = deps.clock.now();
  await deps.repo
    .recordRejectedUpload(result.eventCode, result.hostEmail, result.errors, now)
    .catch((error: unknown) => logError("upload.recordRejected", error));
  let hostNotified = false;
  if (result.hostEmail) {
    try {
      await deps.repo.enqueue([rejectedDraft(randomUUID(), result.eventCode, result.hostEmail, result.errors)], now);
      hostNotified = true;
    } catch (error: unknown) {
      logError("upload.enqueueRejected", error);
    }
  }
  return { ok: false, errors: result.errors.map((e) => ({ ...e, text: describeError(e) })), hostNotified };
}

/** Validate a roster and either start a run (queuing invites) or record the rejection and tell the host. */
export async function handleUpload(bytes: Uint8Array, deps: UploadDeps): Promise<UploadOutcome> {
  const result = await validateUpload(bytes);
  if (!result.ok) return reject(result, deps);

  const { event, guests } = result.roster;
  const startedAt = deps.clock.now();
  const run = await deps.repo.createRun(
    {
      shortId: generateShortId(),
      eventCode: event.eventCode,
      eventName: event.eventName,
      capacity: event.capacity,
      hostEmail: event.hostEmail,
      reminderMinutes: event.reminderMinutes,
      windowMinutes: event.windowMinutes,
      startedAt,
      closesAt: closesAt(startedAt, event.windowMinutes),
    },
    guests.map((g, index) => ({ guestCode: g.guestCode, name: g.name, email: g.email, isVip: g.isVip, rowOrder: index + 1 })),
    inviteDrafts,
  );
  return {
    ok: true,
    runId: run.id,
    eventId: run.eventCode,
    guestCount: guests.length,
    closesAt: run.closesAt.toISOString(),
    statusUrl: `${deps.appBaseUrl.replace(/\/$/, "")}/events/${run.id}`,
  };
}
