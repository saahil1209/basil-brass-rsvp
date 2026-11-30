import { describe, expect, it } from "vitest";
import { QueryTimeoutError, withQueryTimeout } from "@/src/db/client";

function pendingQuery<T>(settle: (resolve: (v: T) => void) => void): PromiseLike<T> & { cancel(): void; cancelled: boolean } {
  let resolveFn: (v: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    resolveFn = resolve;
  });
  settle(resolveFn);
  const query = {
    cancelled: false,
    cancel() {
      query.cancelled = true;
    },
    then: promise.then.bind(promise),
  };
  return query;
}

describe("withQueryTimeout", () => {
  it("returns the rows when the query finishes in time", async () => {
    const query = pendingQuery<number[]>((resolve) => setTimeout(() => resolve([1, 2]), 5));
    await expect(withQueryTimeout(query, 200)).resolves.toEqual([1, 2]);
    expect(query.cancelled).toBe(false);
  });

  it("cancels a stuck query and rejects with a clear error", async () => {
    const query = pendingQuery<number[]>(() => undefined);
    await expect(withQueryTimeout(query, 30)).rejects.toBeInstanceOf(QueryTimeoutError);
    expect(query.cancelled).toBe(true);
  });
});
