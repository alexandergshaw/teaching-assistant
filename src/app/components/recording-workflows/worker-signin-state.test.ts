import { describe, expect, it } from "vitest";
import type { WorkerSnapshot } from "./companion-client";
import { workerDisplayState } from "./worker-display-state";

describe("original FAC sign-in waiting status", () => {
  it("names the required Strayer sign-in even with pending work, preserving blocked and paused labels", () => {
    const worker = { mode: "queue", state: "idle", reason: "fac-sign-in-required", queueCounts: { pending: 2 } } as WorkerSnapshot;
    expect(workerDisplayState(worker)).toBe("Waiting for Strayer sign-in");
    expect(workerDisplayState({ ...worker, state: "paused" })).toBe("Paused");
    expect(workerDisplayState({ ...worker, state: "blocked" })).toBe("Blocked");
  });
});
