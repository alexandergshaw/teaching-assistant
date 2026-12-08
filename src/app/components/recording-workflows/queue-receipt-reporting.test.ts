import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import WorkflowWorkerRow from "./WorkflowWorkerRow";
import { workerQueueEvidence } from "./worker-queue-evidence";
import type { WorkerSnapshot } from "./companion-client";
import type { WorkerRow } from "./quick-worker-operations";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import type { useWorkflowManager } from "./useWorkflowManager";

const runtime = vm.createContext({});
vm.runInContext(readFileSync("tools/strayer-companion/submission-queue.js", "utf8"), runtime);
const policy = { kind: "canvas-assessment-and-comment", protocol: 1, closeCompletedTabs: "automation-created-only" } as const;
const worker = { ownerId: "owner", instanceId: "instance", dedicatedWindowSession: "session", windowId: 7, tabId: 1, canvasDelivery: policy };
const receipt = { phase: "both-confirmed", assessmentReceiptFingerprint: "a".repeat(64), commentReceiptFingerprint: "b".repeat(64), closed: true };
const item = { state: "submitted", url: "private-attempt", tabId: 8, delivery: receipt,
  automationTabOwner: { ...worker, tabId: 8, url: "private-attempt", nonce: "owned" } };
const counts = (items: unknown[], posting = true) => JSON.parse(JSON.stringify(runtime.queueBacklogCounts({ ...worker, canvasDelivery: posting ? policy : undefined, queueItems: items })));

describe("receipt and preserved-feedback reporting", () => {
  it("counts confirmed submission and verified owned closure once, including persisted closure before state update", () => {
    expect(counts([item, { ...item }, { ...item, state: "dispatched" }])).toMatchObject({ submitted: 1, closed: 1 });
    expect(counts([{ ...item, state: "dispatched" }])).toMatchObject({ submitted: 1, closed: 1 });
  });
  it("separates preexisting tabs, requested or uncertain closure, stale drafts and incomplete receipts", () => {
    for (const changed of [
      { automationTabOwner: undefined },
      { automationTabOwner: { ...item.automationTabOwner, ownerId: "other" } },
      { automationTabOwner: { ...item.automationTabOwner, tabId: 1 } },
      { delivery: { ...receipt, closed: false, closeRequested: true } },
    ]) expect(counts([{ ...item, ...changed }])).toMatchObject({ submitted: 1, closed: 0 });
    for (const delivery of [undefined, { ...receipt, phase: "comment-uncertain" }, { ...receipt, commentReceiptFingerprint: "" }]) {
      expect(counts([{ ...item, delivery }])).toMatchObject({ submitted: 0, closed: 0 });
    }
    expect(counts([{ state: "drafted", url: "old-draft" }])).toMatchObject({ submitted: 0, closed: 0, drafted: 1 });
    expect(counts([], false)).not.toHaveProperty("submitted");
    expect(counts([])).toMatchObject({ submitted: 0, closed: 0 });
  });
  it("distinguishes the allowlisted unattributed-feedback hold from genuine identity conflicts without exposing the reason", () => {
    const diagnostics = runtime.queueDiagnostics({ ...worker, queueItems: [
      { state: "needsReview", reason: "Prior published feedback could not be attributed to this submission revision. It was preserved for review." },
      { state: "needsReview", reason: "The selected native attempt revision conflicts with the approved FAC link." },
      item, { ...item }, { ...item, url: "uncertain", delivery: undefined },
    ] });
    const reasons = JSON.parse(JSON.stringify(diagnostics.reasons));
    expect(reasons).toContainEqual({ code: "prior-feedback-review", label: "Existing feedback needs attempt review; preserved", count: 1 });
    expect(reasons).toContainEqual({ code: "identity-review", label: "Attempt identity needs review", count: 1 });
    expect(reasons).toContainEqual({ code: "submission-complete", label: "Assessment and feedback submitted", count: 1 });
    expect(JSON.stringify(diagnostics)).not.toContain("private-attempt");
    const workflow = { id: "w", version: 1, recipe: {} } as ManagedWorkflow;
    const snapshot = { ...worker, workflowId: "w", workflowVersion: 1, mode: "queue", queueDiagnostics: diagnostics } as WorkerSnapshot;
    expect(workerQueueEvidence(snapshot, workflow, "owner")?.reasons).toEqual(reasons);
  });
  it("renders explicit posting totals and leaves legacy closure unknown", () => {
    for (const totals of [{ submitted: 0, closed: 0 }, { submitted: 2, closed: 1 }, { submitted: 2 }]) {
      const snapshot = { ...worker, state: "paused", status: "", reason: "", queueCounts: { pending: 0, drafted: 3, skipped: 0, needsReview: 1, ...totals } } as WorkerSnapshot;
      const row = { worker: snapshot, instance: { id: "i", name: "CIS110" }, workflow: { id: "w", title: "CIS110", recipe: {} }, institution: "Strayer", action: "manage" } as WorkerRow;
      const html = renderToStaticMarkup(createElement(WorkflowWorkerRow, { row, manager: {} as ReturnType<typeof useWorkflowManager>, selected: false, busy: false, onSelect() {}, onStart() {}, onControl() {} }));
      expect(html).toContain(`${totals.submitted} submitted`);
      expect(html).toContain("closed" in totals ? `${totals.closed} owned tabs closed` : "Tab closure not reported");
      expect(html).toContain("3 drafted");
      expect(html).not.toContain("private-attempt");
    }
  });
});
