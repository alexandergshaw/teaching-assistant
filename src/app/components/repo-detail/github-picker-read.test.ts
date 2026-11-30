import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GITHUB_PICKER_WAIT_MS, readGithubPicker } from "./github-picker-read";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("bounded GitHub picker reads", () => {
  it("settles a hung repository action at the deadline", async () => {
    const pending = readGithubPicker(() => new Promise<never>(() => {}), "Repositories");
    await vi.advanceTimersByTimeAsync(GITHUB_PICKER_WAIT_MS);
    expect(await pending).toEqual({ error: "Repositories did not respond within 20 seconds. Retry loading." });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("turns rejected organization actions and synchronous transport failures into recoverable results", async () => {
    expect(await readGithubPicker(() => Promise.reject(new Error("transport")), "Organizations"))
      .toEqual({ error: "Organizations could not be loaded. Retry loading." });
    expect(await readGithubPicker(() => { throw new Error("offline"); }, "Repositories"))
      .toEqual({ error: "Repositories could not be loaded. Retry loading." });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps server refusal feedback and successful lists intact", async () => {
    const refusal = { error: "GitHub access is unavailable." };
    const list = { orgs: ["teaching"] };
    expect(await readGithubPicker(() => Promise.resolve(refusal), "Organizations")).toBe(refusal);
    expect(await readGithubPicker(() => Promise.resolve(list), "Organizations")).toBe(list);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("allows a successful retry after timeout and ignores the old action's late outcome", async () => {
    let finish!: (value: { repos: string[] }) => void;
    const old = readGithubPicker(() => new Promise<{ repos: string[] }>((resolve) => { finish = resolve; }), "Repositories");
    await vi.advanceTimersByTimeAsync(GITHUB_PICKER_WAIT_MS);
    const timedOut = await old;
    const retry = await readGithubPicker(() => Promise.resolve({ repos: ["current"] }), "Repositories");
    finish({ repos: ["stale"] });
    await vi.runAllTimersAsync();
    expect(retry).toEqual({ repos: ["current"] });
    expect(await old).toBe(timedOut);
    expect(timedOut).toHaveProperty("error");
  });

  it("absorbs a rejection that arrives after the deadline", async () => {
    let fail!: (reason: Error) => void;
    const pending = readGithubPicker(() => new Promise<never>((_, reject) => { fail = reject; }), "Repositories");
    await vi.advanceTimersByTimeAsync(GITHUB_PICKER_WAIT_MS);
    expect(await pending).toHaveProperty("error");
    fail(new Error("late transport failure"));
    await vi.runAllTimersAsync();
    expect(vi.getTimerCount()).toBe(0);
  });
});
