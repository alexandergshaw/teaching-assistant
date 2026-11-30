import { raceWithTimeout } from "@/lib/bounded-race";

/** Metadata requests may be retried safely; a late response never replaces the retry. */
export async function readHistoryMetadata<T>(request: Promise<T>): Promise<T> {
  const result = await raceWithTimeout(request, 20_000);
  if (result.kind === "settled") return result.value;
  throw new Error(result.kind === "timedout" ? "Recording history request timed out." : "Recording history request failed.");
}
