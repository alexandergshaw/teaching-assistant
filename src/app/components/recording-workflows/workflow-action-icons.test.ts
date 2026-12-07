import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { describe, expect, it, vi } from "vitest";
import WorkflowInstanceRow from "./WorkflowInstanceRow";
import WorkflowAssignments from "./WorkflowAssignments";
import WorkflowUrl from "./WorkflowUrl";
import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import type { useWorkflowManager } from "./useWorkflowManager";

const workflow: ManagedWorkflow = { id: "w", title: "Review", version: 1, sourceRecordingId: null, sourceRecordingName: null,
  assignmentInstitutionIds: ["s"], url: "https://example.edu/", recipe: { title: "Review", steps: [{ kind: "manual", target: "Review", timeSec: 0 }] } };
const manager = { busy: false, bindingToken: "", workers: [], windows: [], data: { institutions: [{ id: "s", label: "School", origin: null }] },
  perform: vi.fn(), request: vi.fn(), current: () => true } as unknown as ReturnType<typeof useWorkflowManager>;

// Server markup checks preserve labels and decorative icon semantics; no browser click is simulated.
describe("workflow action icon labels", () => {
  it("keeps named child actions including Stop, Remove and Disconnect beside decorative icons", () => {
    const markup = renderToStaticMarkup(createElement(WorkflowInstanceRow, { workflow,
      instance: { id: "i", name: "Morning", workflowId: "w", institutionId: "s", windowId: 10, dedicatedWindowSession: "session" },
      manager, instanceWindows: { visible: true, views: {}, action: vi.fn() }, onAssign: vi.fn(), onInstitutionChanged: vi.fn() }));
    const root = parse(markup); root.querySelectorAll("style").forEach(style => style.remove());
    for (const label of ["Assign another institution", "Run", "Pause", "Stop", "Remove", "Disconnect saved window"]) {
      const button = root.querySelectorAll("button").find(button => button.textContent === label);
      expect(button, label).toBeDefined();
      expect(button?.querySelector('svg[aria-hidden="true"][focusable="false"]'), label).not.toBeNull();
    }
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
