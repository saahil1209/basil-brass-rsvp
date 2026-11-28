import { fail, hasSecret, json, withRoute } from "@/src/lib/http";
import { tick } from "@/src/tick/tick";
import { getEnv, getTickDeps, NotConfiguredError } from "@/src/services/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(request: Request): Promise<Response> {
  const env = getEnv();
  if (!hasSecret(request, env.tickSecret)) return fail("Missing or wrong secret.", 401);
  try {
    const summary = await tick(getTickDeps(env));
    return json({ ok: true, ...summary });
  } catch (error: unknown) {
    if (error instanceof NotConfiguredError) return fail(error.message, 503);
    throw error;
  }
}

export const GET = withRoute("tick", handle);
export const POST = withRoute("tick", handle);
