import { waitUntil } from "@vercel/functions";
import { fail, isUuid, json, withRoute } from "@/src/lib/http";
import { getRepo, NotConfiguredError, runTickSafely } from "@/src/services/runtime";
import { runStatus } from "@/src/services/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface Context {
  readonly params: Promise<{ runId: string }>;
}

export const GET = withRoute("events.get", async (request: Request, context: Context): Promise<Response> => {
  const { runId } = await context.params;
  if (!isUuid(runId)) return fail("Run not found.", 404);
  let repo;
  try {
    repo = getRepo();
  } catch (error: unknown) {
    if (error instanceof NotConfiguredError) return fail(error.message, 503);
    throw error;
  }
  const status = await runStatus(repo, runId, new Date());
  if (!status) return fail("Run not found.", 404);
  // Backup heartbeat: viewing the status page nudges timed work along.
  if (new URL(request.url).searchParams.get("tick") !== "0") waitUntil(runTickSafely());
  return json(status);
});
