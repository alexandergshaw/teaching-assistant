import { raceWithTimeout } from "@/lib/bounded-race";

export const GITHUB_PICKER_WAIT_MS = 20_000;

/** Bound server-action reads, including synchronous throws and late rejections. */
export async function readGithubPicker<T extends object>(
  load: () => Promise<T | { error: string }>,
  label: string,
): Promise<T | { error: string }> {
  const result = await raceWithTimeout(Promise.resolve().then(load), GITHUB_PICKER_WAIT_MS);
  if (result.kind === "settled") return result.value;
  return {
    error: result.kind === "timedout"
      ? `${label} did not respond within 20 seconds. Retry loading.`
      : `${label} could not be loaded. Retry loading.`,
  };
}
