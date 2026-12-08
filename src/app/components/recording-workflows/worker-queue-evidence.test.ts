import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { describe, expect, it } from "vitest";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import type { WorkerSnapshot } from "./companion-client";
import WorkerQueueEvidence from "./WorkerQueueEvidence";
import { workerQueueEvidence } from "./worker-queue-evidence";
import WorkflowInstanceRow from "./WorkflowInstanceRow";
import type { useWorkflowManager } from "./useWorkflowManager";

const workflow: ManagedWorkflow = { id: "w", title: "CIS110", version: 2, assignmentInstitutionIds: ["school"], sourceRecordingId: null, sourceRecordingName: null,
  recipe: { title: "CIS110", steps: [{ kind: "rubricFromReport", target: "Rubric", timeSec: 0 }, { kind: "generateFeedback", target: "Draft", timeSec: 1 }],
    queue: { source: "strayer-needs-grading", courseCode: "CIS110", sections: ["030", "033"], assignment: "all-assignments", weeks: [], policy: "existing-and-new" } } };
const worker = (changes: Partial<WorkerSnapshot> = {}): WorkerSnapshot => ({ ownerId: "owner", instanceId: "i", workflowId: "w", workflowVersion: 2,
  windowId: 7, tabId: 10, key: "private-key", state: "paused", mode: "queue", reason: "", status: "", updatedAt: 1,
  queueDiagnostics: { verifiedSections: ["CIS110-033-1268", "CIS110-030-1268"], reasons: [
    { code: "draft-ready", label: "Draft ready; nothing posted", count: 3 }, { code: "manual-review", label: "Instructor review needed", count: 2 }],
    authorization: { code: "temporary-unavailable", label: "Account check temporarily unavailable" } }, ...changes });

describe("privacy-safe optional queue evidence", () => {
  it("renders verified canonical native sections and aggregate instructor-readable summaries", () => {
    const root = parse(renderToStaticMarkup(createElement(WorkerQueueEvidence, { worker: worker(), workflow, ownerId: "owner" })));
    root.querySelectorAll("style").forEach(style => style.remove());
    expect(root.querySelector('section[aria-label="Verified queue evidence"]')).not.toBeNull();
    expect(root.textContent).toContain("Last verified FAC sections: CIS110-030-1268, CIS110-033-1268");
    expect(root.textContent).toContain("3 — Draft ready; nothing posted"); expect(root.textContent).toContain("2 — Instructor review needed");
    expect(root.textContent).toContain("Account check temporarily unavailable"); expect(root.querySelectorAll("button,a")).toHaveLength(0);
  });
  it("omits evidence on older companions or mismatched owner, workflow, version and mode", () => {
    for (const snapshot of [undefined, worker({ queueDiagnostics: undefined }), worker({ ownerId: "other" }), worker({ workflowId: "other" }), worker({ workflowVersion: 1 }), worker({ mode: "once" })]) {
      expect(workerQueueEvidence(snapshot, workflow, "owner")).toBeNull();
      expect(renderToStaticMarkup(createElement(WorkerQueueEvidence, { worker: snapshot, workflow, ownerId: "owner" }))).toBe("");
    }
  });
  it("never renders supplied free-text labels, unknown reasons, URLs or student identifiers", () => {
    const snapshot = worker({ queueDiagnostics: { verifiedSections: ["Student Private", "https://canvas.strayer.edu/student/123", "CIS376-030-1268", "CIS110-041-1268", "CIS110-000-1268", "CIS110-030-1268", "CIS110-030-1268"],
      reasons: [{ code: "manual-review", label: "Student Private 123", count: 2 }, { code: "student-123", label: "Student Private", count: 1 }, { code: "manual-review", label: "Student Private", count: 2 }],
      authorization: { code: "verified", label: "Student Private 123" } } });
    const evidence = workerQueueEvidence(snapshot, workflow, "owner")!;
    expect(evidence.sections).toEqual(["CIS110-030-1268"]); expect(evidence.reasons).toEqual([{ code: "manual-review", label: "Instructor review needed", count: 2 }]);
    const html = renderToStaticMarkup(createElement(WorkerQueueEvidence, { worker: snapshot, workflow, ownerId: "owner" }));
    for (const secret of ["Student Private", "student-123", "https://canvas", "CIS376", "CIS110-041", "private-key"]) expect(html).not.toContain(secret);
    expect(html).toContain("Account assignment verified");
  });
  it("rejects malformed or nonpositive aggregate counts and unknown authorization labels", () => {
    const snapshot = worker({ queueDiagnostics: { verifiedSections: [], reasons: [-1, 0, 1.5, NaN, Infinity].map(count => ({ code: "manual-review", label: "Private", count })), authorization: { code: "unknown", label: "Private" } } });
    expect(workerQueueEvidence(snapshot, workflow, "owner")).toBeNull();
  });
  it("distinguishes configured sections from native verification that has not arrived yet", () => {
    const snapshot = worker({ queueDiagnostics: { verifiedSections: [], reasons: [] } });
    const html = renderToStaticMarkup(createElement(WorkerQueueEvidence, { worker: snapshot, workflow, ownerId: "owner" }));
    expect(html).toContain("Native FAC section verification is not available yet");
    expect(html).not.toContain("CIS110-030"); expect(html).not.toContain("CIS110-033");
  });
  it("supports all-section legacy CIS376 runs without broadening a configured CIS110 subset", () => {
    const legacy: ManagedWorkflow = { ...workflow, recipe: { title: "Old workflow", steps: workflow.recipe.steps } };
    const snapshot = worker({ queueDiagnostics: { verifiedSections: ["CIS376-001-1268", "CIS376-002-1268", "CIS110-030-1268"], reasons: [] } });
    expect(workerQueueEvidence(snapshot, legacy, "owner")!.sections).toEqual(["CIS376-001-1268", "CIS376-002-1268"]);
    expect(workerQueueEvidence(snapshot, workflow, "owner")!.sections).toEqual(["CIS110-030-1268"]);
  });
  it("places optional evidence inside the existing expanded worker settings, omitting it for 1.5.1", () => {
    for (const hasEvidence of [true, false]) {
      const snapshot = worker(hasEvidence ? {} : { queueDiagnostics: undefined });
      const manager = { ownerId: "owner", busy: false, current: () => true, request: async () => {}, perform: async () => {}, workers: [snapshot], windows: [], bindingToken: "session",
        data: { institutions: [{ id: "school", label: "Strayer", origin: "https://canvas.strayer.edu" }] } } as unknown as ReturnType<typeof useWorkflowManager>;
      const root = parse(renderToStaticMarkup(createElement(WorkflowInstanceRow, { workflow, manager, manageRequest: 1,
        instance: { id: "i", workflowId: "w", institutionId: "school", name: "CIS110", windowId: 7 }, institution: { id: "school", label: "Strayer", origin: "https://canvas.strayer.edu" },
        instanceWindows: { visible: true, views: {}, action: async () => {} }, onAssign: () => {}, onInstitutionChanged: () => {} })));
      const details = root.querySelector('section[aria-label="Browser settings for CIS110"]');
      expect(details).not.toBeNull();
      expect(!!details!.querySelector('section[aria-label="Verified queue evidence"]')).toBe(hasEvidence);
      expect(root.querySelector('button[aria-label="Pause CIS110"]')).toBeNull();
    }
  });
});
