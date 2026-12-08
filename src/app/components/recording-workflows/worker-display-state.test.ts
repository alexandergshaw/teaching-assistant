import { describe, expect, it } from "vitest";
import type { WorkerSnapshot } from "./companion-client";
import { workerDisplayReason, workerDisplayState } from "./worker-display-state";

const worker = (changes: Partial<WorkerSnapshot> = {}) => ({ state: "watching", mode: "queue", reason: "", status: "", ...changes } as WorkerSnapshot);
describe("worker operation labels", () => {
  it("identifies backlog processing from reason or pending inventory instead of calling it arrival watching", () => {
    expect(workerDisplayState(worker({ reason: "grading-queue" }))).toBe("Processing");
    expect(workerDisplayState(worker({ state: "idle", queueCounts: { pending: 3, drafted: 1, skipped: 0, needsReview: 0 } }))).toBe("Processing");
    expect(workerDisplayState(worker({ reason: "waiting-new-submission" }))).toBe("Watching");
    expect(workerDisplayState(worker())).toBe("Watching");
    expect(workerDisplayState(worker({ state: "running", mode: "once", reason: "grading-queue" }))).toBe("Running");
  });
  it.each(["paused", "blocked", "manual", "stopped", "completed"] as const)("keeps %s authoritative over stale preparing status or pending counts", state => {
    const snapshot = worker({ state, reason: "grading-queue", status: "Preparing one verified draft", queueCounts: { pending: 2, drafted: 0, skipped: 0, needsReview: 1 } });
    expect(workerDisplayState(snapshot)).toBe(state === "manual" ? "Needs review" : state[0].toUpperCase() + state.slice(1));
    expect(workerDisplayReason(snapshot)).not.toContain("Preparing");
    expect(workerDisplayReason(snapshot)).toContain("preserved");
  });
  it("preserves actionable real failures and gives accurate sign-in guidance after an auth pause", () => {
    expect(workerDisplayReason(worker({ state: "blocked", status: "The attempt tab closed." }))).toBe("The attempt tab closed.");
    expect(workerDisplayReason(worker({ state: "paused", status: "Preparing one verified draft", reason: "reauthentication-required" }))).toContain("Sign in to the original account");
  });
  it("shows the assignment closure hold before pending inventory and retains its actionable status", () => {
    const snapshot=worker({state:"idle",reason:"waiting-assignment-closure",status:"Finish or close the preserved assignment tab.",
      queueCounts:{pending:3,drafted:1,skipped:0,needsReview:0}});
    expect(workerDisplayState(snapshot)).toBe("Waiting for assignment closure");
    expect(workerDisplayReason(snapshot)).toBe(snapshot.status);
    expect(workerDisplayState({...snapshot,state:"paused"})).toBe("Paused");
  });
});
