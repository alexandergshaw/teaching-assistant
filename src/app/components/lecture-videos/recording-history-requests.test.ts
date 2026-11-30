import { afterEach, describe, expect, it, vi } from "vitest";
import { readHistoryMetadata } from "./recording-history-requests";

afterEach(() => vi.useRealTimers());
describe("history metadata request bounds", () => {
  it("returns successful metadata without leaving a timeout", async () => {
    vi.useFakeTimers();
    await expect(readHistoryMetadata(Promise.resolve({ rows: [] }))).resolves.toEqual({ rows: [] });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("settles failures with a recoverable error", async () => {
    await expect(readHistoryMetadata(Promise.reject(new Error("private backend detail")))).rejects.toThrow("Recording history request failed.");
  });
  it("settles a hung request at twenty seconds and ignores its late result", async () => {
    vi.useFakeTimers();
    let finish!: (value: string) => void;
    const request = readHistoryMetadata(new Promise<string>((resolve) => { finish = resolve; }));
    const assertion = expect(request).rejects.toThrow("Recording history request timed out.");
    await vi.advanceTimersByTimeAsync(20_000);
    await assertion;
    finish("late response");
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
  });
});
