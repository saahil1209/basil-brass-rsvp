import { fail, hasSecret, isUuid, json, withRoute } from "@/src/lib/http";
import { forceClose } from "@/src/tick/tick";
import { getEnv, getTickDeps, NotConfiguredError } from "@/src/services/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface Context {
  readonly params: Promise<{ runId: string }>;
}

/** Force-close a run now (testing and demo only). Then runs a tick so the close emails go out. */
export const POST = withRoute("events.close", async (request: Request, context: Context): Promise<Response> => {
  const env = getEnv();
  if (!hasSecret(request, env.tickSecret)) return fail("Missing or wrong secret.", 401);
  const { runId } = await context.params;
  if (!isUuid(runId)) return fail("Run not found.", 404);
  let deps;
  try {
    deps = getTickDeps(env);
  } catch (error: unknown) {
    if (error instanceof NotConfiguredError) return fail(error.message, 503);
    throw error;
  }
  const run = await deps.repo.getRun(runId);
  if (!run) return fail("Run not found.", 404);
  if (run.status === "closed") return json({ ok: true, alreadyClosed: true, runId });

  const summary = await forceClose(deps, runId);
  if (!summary.ran) return fail("A tick is running right now; try again in a few seconds.", 409);
  return json({ ok: true, closed: summary.closedRun, runId, tick: summary });
});
