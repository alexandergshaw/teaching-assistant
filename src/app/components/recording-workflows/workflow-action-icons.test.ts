import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { describe, expect, it, vi } from "vitest";
import WorkflowInstanceRow from "./WorkflowInstanceRow";
import WorkflowAssignments from "./WorkflowAssignments";
import WorkflowUrl from "./WorkflowUrl";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import { queueEvidenceReason, queuePaginationError } from "@/lib/recorded-queue-recovery";
import type { useWorkflowManager } from "./useWorkflowManager";
import { queueCompanionUpdateMessage, readCompanionRunCapabilities } from "./companion-client";

const workflow: ManagedWorkflow = { id: "w", title: "Review", version: 1, sourceRecordingId: null, sourceRecordingName: null,
  assignmentInstitutionIds: ["s"], url: "https://example.edu/", recipe: { title: "Review", steps: [{ kind: "manual", target: "Review", timeSec: 0 }] } };
const manager = { busy: false, bindingToken: "", workers: [], windows: [], data: { institutions: [{ id: "s", label: "School", origin: null }] },
  perform: vi.fn(), request: vi.fn(), current: () => true } as unknown as ReturnType<typeof useWorkflowManager>;

// Server markup checks preserve labels and decorative icon semantics; no browser click is simulated.
describe("workflow action icon labels", () => {
  it("labels selected sections and refuses their Start on a companion that only supports all sections", () => {
    const saved: ManagedWorkflow = { ...workflow, recipe: { title: "Selected CIS110", steps: [
      { kind: "rubricFromReport", target: "Rubric", timeSec: 0 }, { kind: "generateFeedback", target: "Draft", timeSec: 1 }],
      queue: { source: "strayer-needs-grading", courseCode: "CIS110", sections: ["001", "002"], assignment: "all-assignments", weeks: [], policy: "existing-and-new" } } };
    for (const supported of [true, false]) {
      const html = renderToStaticMarkup(createElement(WorkflowInstanceRow, { workflow: saved,
        instance: { id: "110", name: "CIS110", workflowId: "w", institutionId: "s", windowId: null },
        institution: { id: "s", label: "Strayer", origin: "https://canvas.strayer.edu" },
        manager: { ...manager, bindingToken: "session", queueAvailable: true, backlogAvailable: true, recordedQueueConfigurationAvailable: true,
          generalAssignmentAssessmentAvailable: true, selectedFacSectionsAvailable: supported },
        instanceWindows: { visible: true, views: {}, action: vi.fn() }, onAssign: vi.fn(), onInstitutionChanged: vi.fn() }));
      const root = parse(html); root.querySelectorAll("style").forEach(style => style.remove());
      expect(root.textContent).toContain("sections 001, 002");
      const start = root.querySelector('button[aria-label="Start CIS110"]');
      expect(start).not.toBeNull();
      expect(start?.hasAttribute("disabled")).toBe(!supported);
    }
  });
  it("starts the saved all-assignment backlog from its child row before a dedicated window exists", () => {
    const workflowWithQueue: ManagedWorkflow = { ...workflow, recipe: { title: "Review submitted work", steps: [
      { kind: "rubricFromReport", target: "Rubric", timeSec: 0 }, { kind: "generateFeedback", target: "Draft", timeSec: 1 }],
      queue: { source: "strayer-needs-grading", courseCode: "CIS376", sections: "all", assignment: "all-assignments", weeks: [], policy: "existing-and-new" } } };
    for (const ready of [true, false]) {
      const markup = renderToStaticMarkup(createElement(WorkflowInstanceRow, { workflow: workflowWithQueue,
        instance: { id: "i", name: "A", workflowId: "w", institutionId: "s", windowId: null },
        institution: { id: "s", label: "Strayer", origin: "https://canvas.strayer.edu" },
        manager: { ...manager, bindingToken: "session", queueAvailable: true, backlogAvailable: true,
          recordedQueueConfigurationAvailable: true, generalAssignmentAssessmentAvailable: ready },
        instanceWindows: { visible: true, views: {}, action: vi.fn() }, onAssign: vi.fn(), onInstitutionChanged: vi.fn() }));
      const root = parse(markup);
      const start = root.querySelector('button[aria-label="Start A"]');
      expect(start).toBeDefined(); expect(start!.hasAttribute("disabled")).toBe(!ready);
      expect(markup).toContain("all assignments"); expect(markup).toContain("Gemini"); expect(markup).toContain("Feedback stays in draft");
    }
    expect(manager.request).not.toHaveBeenCalled();
  });
  it("explains updating a connected older queue companion for initial and resumed runs", () => {
    const queueWorkflow = { ...workflow, recipe: { title: "Quiz", steps: [
      { kind: "rubricFromReport" as const, target: "Rubric", timeSec: 0 }, { kind: "generateFeedback" as const, target: "Draft", timeSec: 1 }] } };
    const capabilities = { explicitStrayerTab: true, automaticMonitoring: true, pauseAtSafeBoundary: true, queueDiscovery: true };
    for (const resumed of [false, true]) {
      for (const updated of [false, true]) {
        const html = renderToStaticMarkup(createElement(WorkflowInstanceRow, {
          workflow: queueWorkflow, institution: { id: "s", label: "Strayer", origin: "https://canvas.strayer.edu" },
          instance: { id: "i", name: "Quiz", workflowId: "w", institutionId: "s", windowId: 10, dedicatedWindowSession: "session" },
          manager: { ...manager, bindingToken: "bound", ...readCompanionRunCapabilities({ capabilities: { ...capabilities, facCourseSelection: updated } }),
            workers: resumed ? [{ instanceId: "i", state: "paused", mode: "queue" }] : [] } as unknown as typeof manager,
          instanceWindows: { visible: true, views: {}, action: vi.fn() }, onAssign: vi.fn(), onInstitutionChanged: vi.fn(),
        }));
        expect(html.includes(queueCompanionUpdateMessage)).toBe(!updated);
        if (resumed) expect(html).toContain("sets FAC Courses to all CIS376 sections and keeps checking");
      }
    }
  });
  it("offers recovery only for the matching blocked queue and renders its archived row without interactive actions", () => {
    const first = { id: "i", name: "Quiz review A", workflowId: "w", institutionId: "s", windowId: 10, bindingToken: "bound", dedicatedWindowSession: "session" };
    const before = { status: queuePaginationError, reason: queueEvidenceReason, tabId: 4, updatedAt: 100 } as const;
    const worker = { ...before, instanceId: "i", ownerId: "owner", workflowId: "w", workflowVersion: 1, institutionId: "s", institutionOrigin: "https://canvas.strayer.edu",
      windowId: 10, bindingToken: "bound", dedicatedWindowSession: "session", state: "blocked", mode: "queue", approvedScope: null, key: "https://fac.strayer.edu/grading/needs-grading" };
    const props = { workflow: { ...workflow, recipe: { ...workflow.recipe, steps: [
      { kind: "rubricFromReport" as const, target: "Rubric", timeSec: 0 }, { kind: "generateFeedback" as const, target: "Draft", timeSec: 1 }] } },
      instance: first, manager: { ...manager, ownerId: "owner", workers: [worker] } as unknown as typeof manager,
      instanceWindows: { visible: true, views: {}, action: vi.fn() }, onAssign: vi.fn(), onInstitutionChanged: vi.fn() };
    const buttonLabels = (html: string) => {
      const root = parse(html); root.querySelectorAll("style").forEach(style => style.remove());
      return root.querySelectorAll("button").map(button => button.textContent);
    };
    expect(buttonLabels(renderToStaticMarkup(createElement(WorkflowInstanceRow, props)))).toContain("Recover queue instance");
    expect(buttonLabels(renderToStaticMarkup(createElement(WorkflowInstanceRow, { ...props, instance: { ...first, id: "B" } })))).not.toContain("Recover queue instance");
    const archived = renderToStaticMarkup(createElement(WorkflowInstanceRow, { ...props, instance: { ...first, archivedQueueRun: { ...before, successorId: "new" } } }));
    expect(archived).toContain("Quiz review A (previous run)");
    expect(archived).toContain(queuePaginationError);
    expect(buttonLabels(archived)).toEqual([]);
  });
  it("keeps essential controls direct and meaningful while disclosing configuration and destructive actions", () => {
    const props = { workflow,
      instance: { id: "i", name: "Morning", workflowId: "w", institutionId: "s", windowId: 10, dedicatedWindowSession: "session" },
      manager, instanceWindows: { visible: true, views: {}, action: vi.fn() }, onAssign: vi.fn(), onInstitutionChanged: vi.fn() };
    const markup = renderToStaticMarkup(createElement(WorkflowInstanceRow, props));
    const root = parse(markup); root.querySelectorAll("style").forEach(style => style.remove());
    for (const label of ["Assign another institution", "Run", "Remove", "Disconnect saved window", "Settings"]) {
      const button = root.querySelectorAll("button").find(button => button.textContent === label);
      expect(button, label).toBeDefined();
      expect(button?.querySelector('svg[aria-hidden="true"][focusable="false"]'), label).not.toBeNull();
    }
    expect(root.querySelector('button[aria-label="Run Morning"]')?.closest("[hidden]")).toBeNull();
    expect(root.querySelector('button[aria-label="Settings for Morning"]')?.getAttribute("aria-expanded")).toBe("false");
    for (const label of ["Remove", "Assign another institution", "Disconnect saved window"]) expect(root.querySelectorAll("button").find(button => button.textContent === label)?.closest("[hidden]")).not.toBeNull();
    expect(root.querySelector('button[aria-label="Pause Morning"]')).toBeNull();
    expect(root.querySelector('button[aria-label="Stop Morning"]')).toBeNull();
    const active = parse(renderToStaticMarkup(createElement(WorkflowInstanceRow, { ...props,
      manager: { ...manager, workers: [{ instanceId: "i", state: "idle", mode: "once" }] } as unknown as typeof manager })));
    for (const label of ["Pause Morning", "Stop Morning"]) {
      const button = active.querySelector(`button[aria-label="${label}"]`);
      expect(button?.closest("[hidden]")).toBeNull();
      expect(button?.hasAttribute("disabled")).toBe(false);
      expect(button?.querySelector('svg[aria-hidden="true"][focusable="false"]')).not.toBeNull();
    }
    expect(active.querySelector('button[aria-label="Run Morning"]')).toBeNull();
    expect(manager.request).not.toHaveBeenCalled();
  });
  it("keeps URL and assignment buttons labelled with decorative icons", () => {
    for (const markup of [renderToStaticMarkup(createElement(WorkflowUrl, { workflow, manager, onOpen: vi.fn() })),
      renderToStaticMarkup(createElement(WorkflowAssignments, { workflow, manager, onClose: vi.fn() }))]) {
      const root = parse(markup); root.querySelectorAll("style").forEach(style => style.remove());
      for (const button of root.querySelectorAll("button")) {
        expect(button.textContent.trim()).not.toBe("");
        expect(button.querySelector('svg[aria-hidden="true"][focusable="false"]')).not.toBeNull();
      }
    }
  });
});
