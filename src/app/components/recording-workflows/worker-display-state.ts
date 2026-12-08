import type { WorkerSnapshot } from "./companion-client";

export function workerDisplayState(worker: WorkerSnapshot): string {
  if (worker.state === "idle" && worker.reason === "waiting-assignment-closure") return "Waiting for assignment closure";
  if (worker.state === "idle" && worker.reason === "fac-sign-in-required") return "Waiting for Strayer sign-in";
  if (worker.state === "idle" && worker.reason === "retrying-authorization") return "Waiting for account check";
  if (worker.state === "manual") return "Needs review";
  const observing = ["running", "watching", "idle"].includes(worker.state);
  if (observing && worker.mode === "canvas-review-queue") return worker.reason === "canvas-review-open" ? "Attempt ready" : "Watching";
  if (observing && worker.mode === "queue" && (worker.reason === "grading-queue" || (worker.queueCounts?.pending ?? 0) > 0)) return "Processing";
  if (worker.state === "watching" || worker.state === "idle" && worker.mode === "queue") return "Watching";
  return worker.state[0].toUpperCase() + worker.state.slice(1);
}

export function workerDisplayReason(worker: WorkerSnapshot): string {
  const status = worker.status || worker.reason;
  if (["paused", "blocked", "manual", "stopped", "completed"].includes(worker.state) && /^(?:preparing|running|processing)\b/i.test(status)) {
    return worker.reason === "reauthentication-required" ? "Sign in to the original account before resuming." : "Attempt tabs and any unposted drafts are preserved.";
  }
  return status;
}
