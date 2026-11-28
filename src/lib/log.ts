/** Structured server logs. Never log reply bodies or guest emails here. */
export function logError(context: string, error: unknown, extra: Record<string, unknown> = {}): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error(JSON.stringify({ level: "error", context, message, ...extra }));
}

export function logInfo(context: string, extra: Record<string, unknown> = {}): void {
  console.info(JSON.stringify({ level: "info", context, ...extra }));
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
