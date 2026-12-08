import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ManagedWorkflow, WorkflowManagerState } from "@/lib/recorded-workflow-manager";
import type { WorkerSnapshot } from "./companion-client";
import { controlQuickWorker, quickWorkerRows, safeQueueResume } from "./quick-worker-operations";
import WorkflowQuickStart from "./WorkflowQuickStart";
import WorkflowWorkerRow from "./WorkflowWorkerRow";
import type { useWorkflowManager } from "./useWorkflowManager";
import type { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";

function fixture() {
  const workflow: ManagedWorkflow = { id: "w", title: "CIS376 grading", version: 1, url: "https://fac.strayer.edu/grading/needs-grading", sourceRecordingId: null, sourceRecordingName: null,
    assignmentInstitutionIds: ["school"], recipe: { title: "Grade", steps: [{ kind: "rubricFromReport", target: "Rubric", timeSec: 0 }, { kind: "generateFeedback", target: "Draft", timeSec: 1 }],
      queue: { source: "strayer-needs-grading", courseCode: "CIS376", sections: "all", assignment: "all-assignments", weeks: [], policy: "existing-and-new" } } };
  const ids = ["A", "110", "B", "blocked", "manual", "stopped", "completed"];
  const data: WorkflowManagerState = { ownerId: "owner", workflows: [workflow], instances: ids.map((id, index) => ({ id, name: id, workflowId: "w", institutionId: "school", windowId: index + 7, bindingToken: "session", dedicatedWindowSession: `dedicated-${id}` })),
    institutions: [{ id: "school", label: "Strayer", origin: "https://canvas.strayer.edu" }] };
  const states: WorkerSnapshot["state"][] = ["watching", "paused", "idle", "blocked", "manual", "stopped", "completed"];
  const workers: WorkerSnapshot[] = data.instances.flatMap((instance, index) => instance.id === "B" ? [] : [{ ownerId: "owner", instanceId: instance.id, workflowId: "w", workflowVersion: 1,
    windowId: instance.windowId!, tabId: index + 40, key: workflow.url!, state: states[index], mode: "queue", queuePolicy: "existing-and-new", status: `Status for ${instance.name}`, reason: "", updatedAt: 100,
    queueCounts: { drafted: instance.id === "A" ? 5 : 0, pending: 0, skipped: 1, needsReview: instance.id === "manual" ? 2 : 0 } }]);
  const browser = { bindingToken: "session", version: "1.5.1", windows: workers.map(worker => ({ id: worker.windowId, tabs: [{ id: worker.tabId, key: worker.key, origin: "https://fac.strayer.edu", title: "Needs Grading" }] })),
    queueAvailable: true, backlogAvailable: true, recordedQueueConfigurationAvailable: true, generalAssignmentAssessmentAvailable: true, selectedFacSectionsAvailable: true, canvasAssessmentCommentDeliveryAvailable: false, queueRecoveryAvailable: false, watchAvailable: true };
  const sent: Record<string, unknown>[] = [];
  let current = true;
  const manager = { ownerId: "owner", data, workers, ...browser, busy: false, current: () => current, request: vi.fn(async () => data),
    refreshBrowser: vi.fn(async () => browser), refreshWorkers: vi.fn(async () => {}), perform: vi.fn(async (operation: () => Promise<void>) => operation()) } as unknown as ReturnType<typeof useWorkflowManager>;
  vi.stubGlobal("window", { chrome: { runtime: { sendMessage: (_id: string, command: Record<string, unknown>, callback: (reply: object) => void) => {
    sent.push(command); const worker = manager.workers.find(item => item.instanceId === command.instanceId);
    callback(command.action === "workerStatus" ? { workers: worker ? [worker] : [] } : { worker: { ...worker, state: command.action === "workerPause" ? "pausing" : "watching", status: command.action === "workerPause" ? "Pausing" : "Watching resumed" } });
  } } } });
  const windows = { visible: true, views: {}, action: vi.fn(async () => {}) } as ReturnType<typeof useWorkflowWindowPreviews>;
  return { manager, data, sent, windows, setCurrent: (value: boolean) => { current = value; } };
}
afterEach(() => vi.unstubAllGlobals());

describe("compact worker operations", () => {
  it("shows three operational rows first and discloses attention/review and previous run counts", () => {
    const f = fixture(); const rows = quickWorkerRows(f.manager);
    expect(rows.filter(row => row.group === "current").map(row => [row.instance.id, row.action])).toEqual([["A", "pause"], ["110", "resume"], ["B", "start"]]);
    expect(rows.filter(row => row.group === "attention")).toHaveLength(2); expect(rows.filter(row => row.group === "previous")).toHaveLength(2);
    const root = parse(renderToStaticMarkup(createElement(WorkflowQuickStart, { manager: f.manager, instanceWindows: f.windows, onManageInstance: vi.fn() })));
    root.querySelectorAll("style").forEach(style => style.remove());
    expect(root.querySelectorAll("li[data-worker-id]")).toHaveLength(3);
    for (const renderedRow of root.querySelectorAll("li[data-worker-id]")) {
      expect(renderedRow.children.map(child => child.getAttribute("data-worker-column"))).toEqual(["selection", "name", "actions", "scope", "status"]);
    }
    expect(root.textContent).toContain("5 drafted"); expect(root.textContent).toContain("Needs attention (2) · 2 need review"); expect(root.textContent).toContain("Previous runs (2)");
    expect(root.querySelectorAll('button[aria-expanded="false"]')).toHaveLength(2);
    for (const name of ["Pause A", "Resume 110", "Start grading B", "Manage A", "Manage 110", "Manage B"]) expect(root.querySelector(`button[aria-label="${name}"]`)).not.toBeNull();
    expect(root.querySelector('button[aria-label="Rename worker blocked"]')).toBeNull(); expect(f.sent).toEqual([]);
  });
  it("pauses only the clicked owner-bound worker after refreshing and matching its current scope", async () => {
    const f = fixture(); await controlQuickWorker("pause", quickWorkerRows(f.manager)[0], f.manager, f.windows);
    expect(f.sent).toEqual([{ action: "workerStatus", ownerId: "owner", instanceId: "A" }, { action: "workerPause", ownerId: "owner", instanceId: "A" }]);
    expect(f.manager.refreshWorkers).toHaveBeenCalledOnce(); expect(f.windows.action).not.toHaveBeenCalled();
  });
  it("resumes a paused queue through the existing exact policy and tab start boundary without opening windows", async () => {
    const f = fixture(); const row = quickWorkerRows(f.manager).find(item => item.instance.id === "110")!;
    expect(await controlQuickWorker("resume", row, f.manager, f.windows)).toBe("Watching resumed");
    expect(f.sent.map(command => command.action)).toEqual(["workerStatus", "workerStart"]);
    expect(f.sent[1]).toMatchObject({ ownerId: "owner", instanceId: "110", windowId: 8, tabId: 41, key: row.worker!.key, queuePolicy: "existing-and-new" });
    expect(f.windows.action).not.toHaveBeenCalled();
  });
  it("does not resume manual review, changed scope or an unverified tab and preserves account authority", async () => {
    const f = fixture(); const rows = quickWorkerRows(f.manager);
    expect(rows.find(row => row.instance.id === "manual")!.action).toBe("manage");
    const paused = rows.find(row => row.instance.id === "110")!;
    f.manager.workers = f.manager.workers.map(worker => worker.instanceId === "110" ? { ...worker, tabId: 999 } : worker);
    await expect(controlQuickWorker("resume", paused, f.manager, f.windows)).rejects.toThrow(/worker changed/);
    expect(f.sent).toHaveLength(1); expect(safeQueueResume(paused, f.manager.workers.find(worker => worker.instanceId === "110")!, f.manager)).toBe(false);
    f.setCurrent(false); await controlQuickWorker("pause", rows[0], f.manager, f.windows); expect(f.sent).toHaveLength(1);
  });
  it("keeps manual/blocked inspection and existing recovery reachable in the disclosed row", () => {
    const f = fixture(); const row = quickWorkerRows(f.manager).find(item => item.instance.id === "blocked")!;
    const manage = vi.fn(); const root = parse(renderToStaticMarkup(createElement(WorkflowWorkerRow, { row, manager: f.manager, selected: false, busy: false,
      onSelect: vi.fn(), onStart: vi.fn(), onControl: vi.fn(), onManageInstance: manage })));
    expect(root.querySelector('button[aria-label="Manage blocked"]')).not.toBeNull(); expect(root.querySelector('button[aria-label="Start grading blocked"]')).toBeNull();
    expect(root.querySelector('[role="status"]')?.getAttribute("aria-label")).toContain("Status for blocked"); expect(manage).not.toHaveBeenCalled();
  });
  it("separates orphaned earlier-session instances while keeping missing browser connection guidance visible", () => {
    const f = fixture(); f.data.instances.find(instance => instance.id === "B")!.bindingToken = "earlier-session";
    expect(quickWorkerRows(f.manager).find(row => row.instance.id === "B")!.group).toBe("attention");
    f.manager.bindingToken = "";
    const disconnected = quickWorkerRows(f.manager).find(row => row.instance.id === "B")!;
    expect(disconnected.group).toBe("current"); expect(disconnected.unavailable).toContain("Connect the Chrome companion");
  });
  it("separates failed Start feedback from its exact visible reason and keeps retries enabled", () => {
    const f = fixture(); const rows = quickWorkerRows(f.manager);
    for (const id of ["B", "110"]) {
      const row = rows.find(item => item.instance.id === id)!;
      const root = parse(renderToStaticMarkup(createElement(WorkflowWorkerRow, { row, manager: f.manager, selected: false, busy: false,
        outcome: { state: "failed", reason: "Fixture window unavailable" }, onSelect: vi.fn(), onStart: vi.fn(), onControl: vi.fn() })));
      root.querySelectorAll("style").forEach(style => style.remove());
      expect(root.querySelector("[data-worker-reason]")?.textContent).toBe("Fixture window unavailable");
      expect(root.querySelector('[role="status"]')?.textContent).toContain(id === "B" ? "Start failed" : "Paused · Action failed");
      expect(root.querySelector(`button[aria-label="${id === "B" ? "Start grading B" : "Resume 110"}"]`)?.hasAttribute("disabled")).toBe(false);
    }
  });
  it("shows Starting throughout new-worker preflight and disables only its repeated Start", () => {
    const f = fixture(); const row = quickWorkerRows(f.manager).find(item => item.instance.id === "B")!;
    const root = parse(renderToStaticMarkup(createElement(WorkflowWorkerRow, { row, manager: f.manager, selected: false, busy: false,
      outcome: { state: "starting", reason: "Verifying saved scope and preparing its dedicated window…" }, onSelect: vi.fn(), onStart: vi.fn(), onControl: vi.fn() })));
    root.querySelectorAll("style").forEach(style => style.remove());
    expect(root.querySelector('[role="status"]')?.textContent).toContain("Starting");
    expect(root.querySelector('[role="status"]')?.textContent).not.toContain("Ready");
    expect(root.querySelector('button[aria-label="Start grading B"]')?.hasAttribute("disabled")).toBe(true);
  });
});
