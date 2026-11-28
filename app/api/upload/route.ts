import { waitUntil } from "@vercel/functions";
import { describeError } from "@/src/roster/parseRoster";
import { MAX_UPLOAD_BYTES } from "@/src/roster/readWorkbook";
import { fail, json, withRoute } from "@/src/lib/http";
import { logError } from "@/src/lib/log";
import { systemClock } from "@/src/lib/clock";
import { getEnv, getRepo, NotConfiguredError, runTickSafely } from "@/src/services/runtime";
import { handleUpload, validateUpload } from "@/src/services/upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Take the file from any multipart field (preferring "file"), or the raw body. */
async function readUploadedBytes(request: Request): Promise<Uint8Array | null> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const preferred = form.get("file");
    const file = preferred instanceof File ? preferred : [...form.values()].find((v): v is File => v instanceof File);
    return file ? new Uint8Array(await file.arrayBuffer()) : null;
  }
  const body = new Uint8Array(await request.arrayBuffer());
  return body.length > 0 ? body : null;
}

function rejection(errors: readonly { sheet: string; row: number | null; field: string | null; message: string; guestId?: string }[], hostNotified: boolean): Response {
  return json(
    {
      ok: false,
      errors: errors.map((e) => ({ sheet: e.sheet, row: e.row, field: e.field, message: e.message })),
      details: errors.map((e) => describeError(e)),
      hostNotified,
    },
    400,
  );
}

export const POST = withRoute("upload", async (request: Request): Promise<Response> => {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_UPLOAD_BYTES + 64 * 1024) {
    return rejection([{ sheet: "File", row: null, field: null, message: "the file is larger than 5 MB" }], false);
  }
  let bytes: Uint8Array | null;
  try {
    bytes = await readUploadedBytes(request);
  } catch {
    return rejection([{ sheet: "File", row: null, field: null, message: "the upload could not be read; send it as multipart/form-data with a file field" }], false);
  }
  if (!bytes) return rejection([{ sheet: "File", row: null, field: null, message: "no file was uploaded" }], false);

  const env = getEnv();
  let repo;
  try {
    repo = getRepo(env);
  } catch (error: unknown) {
    if (!(error instanceof NotConfiguredError)) throw error;
    // Without a database we can still tell the user what's wrong with the file.
    const result = await validateUpload(bytes);
    if (!result.ok) return rejection(result.errors, false);
    return fail(error.message, 503);
  }

  const outcome = await handleUpload(bytes, { repo, clock: systemClock, appBaseUrl: env.appBaseUrl || new URL(request.url).origin });
  waitUntil(runTickSafely().catch((e: unknown) => logError("upload.tick", e)));
  if (!outcome.ok) return rejection(outcome.errors, outcome.hostNotified);
  return json(outcome, 200);
});

export const GET = withRoute("upload.get", async (): Promise<Response> =>
  fail("Use POST with multipart/form-data and an .xlsx file in the 'file' field.", 405),
);
