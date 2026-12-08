import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { describe, expect, it, vi } from "vitest";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import WorkflowCanvasDelivery from "./WorkflowCanvasDelivery";
import { canvasSubmissionPreference, saveCanvasDeliveryPreference } from "./workflow-canvas-delivery";
import { instanceRunRequest, readCompanionRunCapabilities } from "./companion-client";
import type { useWorkflowManager } from "./useWorkflowManager";

const workflow: ManagedWorkflow = { id: "w", title: "Canvas queue", version: 3, sourceRecordingId: null, sourceRecordingName: null, assignmentInstitutionIds: ["school"],
  recipe: { title: "Grade", steps: [{ kind: "rubricFromReport", target: "Rubric", timeSec: 0 }, { kind: "generateFeedback", target: "Draft", timeSec: 1 }],
    queue: { source: "strayer-needs-grading", courseCode: "CIS376", sections: "all", assignment: "all-assignments", weeks: [], policy: "existing-and-new" } } };
function fixture(available = false) {
  const manager = { ownerId: "owner", current: () => true, busy: false, canvasAssessmentCommentDeliveryAvailable: available,
    data: { institutions: [{ id: "school", label: "Strayer", origin: "https://canvas.strayer.edu" }] }, request: vi.fn(async () => ({})),
    refreshBrowser: vi.fn(async () => ({ canvasAssessmentCommentDeliveryAvailable: available })) } as unknown as ReturnType<typeof useWorkflowManager>;
  return manager;
}
describe("explicit Canvas delivery preference", () => {
  it("defaults to unposted drafts and requires affirmative delivery capability rather than preflight support", () => {
    const preflight = { explicitStrayerTab: true, automaticMonitoring: true, pauseAtSafeBoundary: true, canvasDeliveryPreflight: true };
    expect(readCompanionRunCapabilities({ capabilities: preflight }).canvasAssessmentCommentDeliveryAvailable).toBe(false);
    expect(readCompanionRunCapabilities({ capabilities: { ...preflight, canvasAssessmentCommentDelivery: true } }).canvasAssessmentCommentDeliveryAvailable).toBe(true);
    expect(readCompanionRunCapabilities({ capabilities: { ...preflight, explicitStrayerTab: false, canvasAssessmentCommentDelivery: true } }).canvasAssessmentCommentDeliveryAvailable).toBe(false);
    for (const available of [true, false]) {
      const manager = fixture(available); const root = parse(renderToStaticMarkup(createElement(WorkflowCanvasDelivery, { workflow, manager })));
      expect(root.querySelector('input[value="draft"]')?.hasAttribute("checked")).toBe(true);
      expect(root.querySelector('input[value="submit"]')?.hasAttribute("checked")).toBe(false);
      expect(root.querySelector('input[value="submit"]')?.hasAttribute("disabled")).toBe(!available);
      expect(root.textContent).toContain("Saving this preference does not submit anything"); expect(root.textContent).toContain("verified worker-created attempt tabs");
      expect(manager.request).not.toHaveBeenCalled(); expect(manager.refreshBrowser).not.toHaveBeenCalled();
    }
  });
  it("saves only the explicit version-bound metadata and lets drafts be restored without a companion", async () => {
    const manager = fixture(true); await saveCanvasDeliveryPreference(manager, workflow, 3, canvasSubmissionPreference);
    expect(manager.request).toHaveBeenLastCalledWith({ action: "setCanvasDelivery", workflowId: "w", expectedVersion: 3, canvasDelivery: canvasSubmissionPreference });
    const older = fixture(false); await saveCanvasDeliveryPreference(older, { ...workflow, canvasDelivery: canvasSubmissionPreference }, 4, null);
    expect(older.request).toHaveBeenCalledWith({ action: "setCanvasDelivery", workflowId: "w", expectedVersion: 4, canvasDelivery: null });
    expect(older.refreshBrowser).not.toHaveBeenCalled();
  });
  it("fails closed on a downgraded companion, owner changes and version conflicts", async () => {
    const older = fixture(false); await expect(saveCanvasDeliveryPreference(older, workflow, 3, canvasSubmissionPreference)).rejects.toThrow(/unavailable/); expect(older.request).not.toHaveBeenCalled();
    const changed = fixture(true); let current = true; changed.current = () => current;
    vi.mocked(changed.refreshBrowser).mockImplementationOnce(async () => { current = false; return { canvasAssessmentCommentDeliveryAvailable: true } as Awaited<ReturnType<typeof changed.refreshBrowser>>; });
    expect(await saveCanvasDeliveryPreference(changed, workflow, 3, canvasSubmissionPreference)).toBe(false); expect(changed.request).not.toHaveBeenCalled();
    const conflict = fixture(true); vi.mocked(conflict.request).mockRejectedValueOnce(new Error("The saved workflow changed."));
    await expect(saveCanvasDeliveryPreference(conflict, workflow, 2, canvasSubmissionPreference)).rejects.toThrow(/workflow changed/);
    expect(conflict.request).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 2 }));
  });
  it("never offers Canvas submission for unsupported generic or mixed-institution workflows", () => {
    const manager = fixture(true);
    for (const unsupported of [{ ...workflow, recipe: { title: "Review", steps: [{ kind: "verify" as const, target: "Review", timeSec: 0 }] } }, { ...workflow, assignmentInstitutionIds: ["school", "other"] }]) {
      expect(renderToStaticMarkup(createElement(WorkflowCanvasDelivery, { workflow: unsupported, manager }))).toBe("");
    }
  });
  it("binds submission metadata to the verified queue transport, leaving default draft commands unchanged", () => {
    const institution = { id: "school", label: "Strayer", origin: "https://canvas.strayer.edu" };
    const instance = { id: "i", name: "A", workflowId: "w", institutionId: "school", windowId: 7, dedicatedWindowSession: "dedicated" };
    const tab = { id: 42, key: "https://fac.strayer.edu/grading/needs-grading", origin: "https://fac.strayer.edu", title: "Queue" };
    const windows = [{ id: 7, tabs: [tab] }];
    const draft = instanceRunRequest("owner", workflow, instance, institution, windows, tab, "session", "queue");
    expect(draft).not.toHaveProperty("canvasDelivery");
    const enabled = { ...workflow, canvasDelivery: canvasSubmissionPreference };
    expect(instanceRunRequest("owner", enabled, instance, institution, windows, tab, "session", "queue")).toMatchObject({ workflowVersion: 3, canvasDelivery: canvasSubmissionPreference });
    expect(() => instanceRunRequest("owner", enabled, instance, { ...institution, origin: "https://example.edu" }, windows, tab, "session", "queue")).toThrow();
  });
});
