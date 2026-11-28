import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { logError } from "./log";

export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function fail(error: string, status: number): NextResponse {
  return json({ ok: false, error }, status);
}

/** Wrap a route handler so nothing ever escapes as a raw 500 page or stack trace. */
export function withRoute<A extends unknown[]>(name: string, handler: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (error: unknown) {
      logError(`route.${name}`, error);
      return fail("Something went wrong on our side. Please try again.", 500);
    }
  };
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Secret from ?secret=… or "Authorization: Bearer …". */
export function hasSecret(request: Request, expected: string | undefined): boolean {
  if (!expected) return false;
  const url = new URL(request.url);
  const fromQuery = url.searchParams.get("secret") ?? "";
  const fromHeader = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return safeEqual(fromQuery, expected) || safeEqual(fromHeader, expected);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}
