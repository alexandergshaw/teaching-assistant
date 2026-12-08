import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ManagedWorkflow, WorkflowManagerState } from "@/lib/recorded-workflow-manager";
import { readCompanionRunCapabilities, type WorkerSnapshot } from "./companion-client";
import { adoptQueueCanvasDelivery, queueDeliveryAdoptionCandidate, queueRecoveryCandidate, recoverQueueWorker } from "./queue-worker-recovery";
import { canvasSubmissionPreference } from "./workflow-canvas-delivery";
import { controlQuickWorker, quickWorkerRows } from "./quick-worker-operations";
import WorkflowInstanceRow from "./WorkflowInstanceRow";
import type { useWorkflowManager } from "./useWorkflowManager";

function fixture(adoption = false) {
  const url = "https://fac.strayer.edu/grading/needs-grading";
  const workflow = (id: string, courseCode: string): ManagedWorkflow => ({ id, title: `${courseCode} grading`, version: adoption ? 2 : 1,
    ...(adoption ? { canvasDelivery: canvasSubmissionPreference, canvasDeliveryPreviousVersion: 1 } : {}), url, assignmentInstitutionIds: ["school"], sourceRecordingId: null, sourceRecordingName: null,
    recipe: { title: "Grade", steps: [{ kind: "rubricFromReport", target: "Rubric", timeSec: 0 }, { kind: "generateFeedback", target: "Draft", timeSec: 1 }],
      queue: { source: "strayer-needs-grading", courseCode, sections: courseCode === "CIS110" ? ["030", "033"] : "all", assignment: "all-assignments", weeks: [], policy: "existing-and-new" } } });
  const data: WorkflowManagerState = { ownerId: "owner", workflows: [workflow("w110", "CIS110"), workflow("w376", "CIS376")],
    instances: ["110", "376", "B"].map((id, i) => ({ id, name: id, workflowId: id === "110" ? "w110" : "w376", institutionId: "school", institutionRevision: 0, windowId: 7 + i, bindingToken: "session", dedicatedWindowSession: `dedicated-${id}` })),
    institutions: [{ id: "school", label: "Strayer", origin: "https://canvas.strayer.edu" }] };
  const workers = new Map<string, WorkerSnapshot>(data.instances.filter(instance => instance.id !== "B").map((instance, index) => [instance.id, {
    ownerId: "owner", instanceId: instance.id, workflowId: instance.workflowId, workflowVersion: 1, institutionId: "school", institutionOrigin: "https://canvas.strayer.edu", institutionRevision: 0,
    windowId: instance.windowId!, tabId: 40 + index, key: url, bindingToken: "session", dedicatedWindowSession: instance.dedicatedWindowSession, mode: "queue", queuePolicy: "existing-and-new", inFlight: false,
    state: index === 0 ? "blocked" : "paused", reason: index === 0 ? "scope-unavailable" : "reauthentication-required", status: "Original worker needs recovery", updatedAt: 1,
    queueCounts: { pending: 3, drafted: 4, skipped: 2, needsReview: 1 },
  }]));
  const capabilities = { explicitStrayerTab: true, automaticMonitoring: true, pauseAtSafeBoundary: true, queueDiscovery: true, queueBacklog: true, facCourseSelection: true,
    recordedQueueConfiguration: true, selectedFacSections: true, generalAssignmentAssessment: true, queueRecovery: true, canvasAssessmentCommentDelivery: true };
  const browser = { version: "1.5.3", bindingToken: "session", ...readCompanionRunCapabilities({ capabilities }), windows: [...workers.values()].map(worker => ({ id: worker.windowId, tabs: [{ id: worker.tabId, key: url, title: "FAC", origin: "https://fac.strayer.edu" }] })) };
  const events: Record<string, unknown>[] = [];
  let response: ((worker: WorkerSnapshot) => WorkerSnapshot) | undefined;
  const manager = { ownerId: "owner", data, ...browser, busy: false, workers: [...workers.values()], current: () => true, request: vi.fn(async () => data), refreshBrowser: vi.fn(async () => browser),
    refreshWorkers: vi.fn(async () => { manager.workers = [...workers.values()]; }), perform: vi.fn(async (operation: () => Promise<void>) => operation()), setNotice: vi.fn() } as unknown as ReturnType<typeof useWorkflowManager>;
  vi.stubGlobal("window", { chrome: { runtime: { sendMessage: (_id: string, command: Record<string, unknown>, callback: (reply: object) => void) => {
    events.push(command); const before = workers.get(String(command.instanceId))!;
    if (command.action === "workerStatus") { callback({ workers: [structuredClone(before)] }); return; }
    if (command.action !== "workerRecoverQueue" && command.action !== "workerAdoptCanvasDelivery") throw new Error("Unexpected mutation or window action");
    const next: WorkerSnapshot = { ...before, state: "idle", reason: "queue-recovered", status: "Same worker recovered; queue history preserved", ...(command.action === "workerAdoptCanvasDelivery" ? { workflowVersion: Number(command.nextWorkflowVersion), canvasDelivery: canvasSubmissionPreference } : {}) };
    const result = response ? response(next) : next; workers.set(before.instanceId, result); callback({ worker: structuredClone(result) });
  } } } });
  const target = (id: string) => ({ instance: data.instances.find(item => item.id === id)!, workflow: data.workflows.find(item => item.id === (id === "110" ? "w110" : "w376"))!, worker: workers.get(id)! });
  return { manager, data, browser, events, workers, target, respond: (fn: (worker: WorkerSnapshot) => WorkerSnapshot) => { response = fn; } };
}
afterEach(() => vi.unstubAllGlobals());

describe("existing queue recovery and explicit delivery adoption", () => {
  it("recovers blocked CIS110 and paused CIS376 in place with exact original bindings, counts and no B action", async () => {
    const f = fixture();
    for (const id of ["110", "376"]) {
      const { workflow, instance, worker } = f.target(id); const before = structuredClone(worker.queueCounts);
      const result = await recoverQueueWorker(f.manager, workflow, instance, worker);
      expect(result).toMatchObject({ ownerId: "owner", instanceId: id, workflowVersion: 1, windowId: instance.windowId, bindingToken: "session", dedicatedWindowSession: instance.dedicatedWindowSession, queueCounts: before });
    }
    expect(f.events.map(event => [event.action, event.instanceId])).toEqual([["workerStatus", "110"], ["workerRecoverQueue", "110"], ["workerStatus", "376"], ["workerRecoverQueue", "376"]]);
    expect(f.events[1]).toMatchObject({ workflowId: "w110", workflowVersion: 1, institutionId: "school", institutionOrigin: "https://canvas.strayer.edu", institutionRevision: 0, windowId: 7, tabId: 40, bindingToken: "session", dedicatedWindowSession: "dedicated-110" });
    expect(f.events[1]).not.toHaveProperty("recipe"); expect(f.events.some(event => event.instanceId === "B")).toBe(false);
    expect(vi.mocked(f.manager.request).mock.calls.every(call => call[0] === undefined)).toBe(true);
  });
  it("uses a separate explicit command for newly saved submit-and-close, retaining the old identity and receipts boundary", async () => {
    const f = fixture(true);
    for (const id of ["110", "376"]) {
      const { workflow, instance, worker } = f.target(id);
      expect(queueRecoveryCandidate(worker, "owner", workflow, instance)).toBe(false);
      expect(queueDeliveryAdoptionCandidate(worker, "owner", workflow, instance)).toBe(true);
      await expect(recoverQueueWorker(f.manager, workflow, instance, worker)).rejects.toThrow(/assignment changed/);
      const result = await adoptQueueCanvasDelivery(f.manager, workflow, instance, worker);
      expect(result).toMatchObject({ instanceId: id, workflowVersion: 2, canvasDelivery: canvasSubmissionPreference, queueCounts: worker.queueCounts });
    }
    const changes = f.events.filter(event => event.action !== "workerStatus");
    expect(changes.map(event => [event.action, event.instanceId])).toEqual([["workerAdoptCanvasDelivery", "110"], ["workerAdoptCanvasDelivery", "376"]]);
    expect(changes[0]).toMatchObject({ workflowVersion: 1, nextWorkflowVersion: 2, canvasDelivery: canvasSubmissionPreference });
    expect(changes[0]).not.toHaveProperty("recipe"); expect(f.events.some(event => event.instanceId === "B")).toBe(false);
  });
  it("fails closed on foreign sessions, newer version mismatches, in-flight execution and absent recovery/posting capability", async () => {
    for (const change of ["session", "version", "in-flight", "capability", "posting"]) {
      const f = fixture(change === "posting"); const target = f.target("110");
      if (change === "session") f.browser.bindingToken = "foreign-session";
      if (change === "version") target.workflow.version++;
      if (change === "in-flight") target.worker.inFlight = true;
      if (change === "capability") f.browser.queueRecoveryAvailable = false;
      if (change === "posting") f.browser.canvasAssessmentCommentDeliveryAvailable = false;
      await expect((change === "posting" ? adoptQueueCanvasDelivery : recoverQueueWorker)(f.manager, target.workflow, target.instance, target.worker)).rejects.toThrow();
      expect(f.events.filter(event => event.action !== "workerStatus")).toEqual([]);
    }
  });
  it("keeps denial or unsafe recovery visible without pretending it succeeded or erasing history", async () => {
    for (const state of ["paused", "blocked"] as const) {
      const f = fixture(); const target = f.target("110"); const counts = structuredClone(target.worker.queueCounts);
      f.respond(worker => ({ ...worker, state, reason: state === "paused" ? "reauthentication-required" : "scope-unavailable", status: "Inspect the preserved attempt before recovery" }));
      await expect(recoverQueueWorker(f.manager, target.workflow, target.instance, target.worker)).rejects.toThrow(/preserved attempt/);
      expect(f.workers.get("110")!.queueCounts).toEqual(counts); expect(f.manager.refreshWorkers).toHaveBeenCalledOnce();
    }
    const invalid = fixture(); const target = invalid.target("110"); invalid.respond(worker => ({ ...worker, instanceId: "replacement" }));
    await expect(recoverQueueWorker(invalid.manager, target.workflow, target.instance, target.worker)).rejects.toThrow(/unverified identity/);
  });
  it("exposes explicit table/quick controls without running anything on render and disables unsupported recovery", () => {
    for (const adoption of [false, true]) {
      const f = fixture(adoption); const { workflow, instance, worker } = f.target("110");
      const rows = quickWorkerRows(f.manager); const row = rows.find(item => item.instance.id === "110")!;
      expect(row.action).toBe(adoption ? "adopt-delivery" : "recover"); expect(rows.find(item => item.instance.id === "B")!.action).toBe("start");
      const render = () => parse(renderToStaticMarkup(createElement(WorkflowInstanceRow, { workflow, instance, manager: f.manager,
        institution: f.data.institutions[0], instanceWindows: { visible: true, views: {}, action: vi.fn() }, onAssign: vi.fn(), onInstitutionChanged: vi.fn() })));
      const label = adoption ? "Adopt delivery: saved submit-and-close for 110" : "Recover and resume 110";
      expect(render().querySelector(`button[aria-label="${label}"]`)?.hasAttribute("disabled")).toBe(false);
      f.manager.queueRecoveryAvailable = false;
      expect(render().querySelector(`button[aria-label="${label}"]`)?.hasAttribute("disabled")).toBe(true);
      expect(f.events).toEqual([]); expect(queueRecoveryCandidate(worker, "another-owner", workflow, instance)).toBe(false);
    }
  });
  it("uses the same in-place protocol from Quick start and tolerates legitimate progress after the reply", async () => {
    const f = fixture(); const row = quickWorkerRows(f.manager).find(item => item.instance.id === "110")!;
    vi.mocked(f.manager.refreshWorkers).mockImplementationOnce(async () => { f.workers.get("110")!.queueCounts!.drafted++; });
    await controlQuickWorker("recover", row, f.manager, { action: vi.fn() });
    expect(f.events.map(event => event.action)).toEqual(["workerStatus", "workerRecoverQueue"]);
  });
  it("requires the persisted previous delivery version and prevents cross-session adoption in commands and UI", async () => {
    const f = fixture(true); const target = f.target("110");
    target.workflow.canvasDeliveryPreviousVersion = 0;
    expect(queueDeliveryAdoptionCandidate(target.worker, "owner", target.workflow, target.instance)).toBe(false);
    await expect(adoptQueueCanvasDelivery(f.manager, target.workflow, target.instance, target.worker)).rejects.toThrow(/assignment changed/);
    target.workflow.canvasDeliveryPreviousVersion = 1; f.browser.bindingToken = "replacement-session"; f.manager.bindingToken = "replacement-session";
    expect(quickWorkerRows(f.manager).find(row => row.instance.id === "110")!.action).toBe("manage");
    await expect(adoptQueueCanvasDelivery(f.manager, target.workflow, target.instance, target.worker)).rejects.toThrow(/original Chrome session/);
    const root = parse(renderToStaticMarkup(createElement(WorkflowInstanceRow, { ...target, manager: f.manager, institution: f.data.institutions[0],
      instanceWindows: { visible: true, views: {}, action: vi.fn() }, onAssign: vi.fn(), onInstitutionChanged: vi.fn() })));
    expect(root.querySelector('button[aria-label="Adopt delivery: saved submit-and-close for 110"]')?.hasAttribute("disabled")).toBe(true);
    expect(root.textContent).toContain("Original Chrome session required"); expect(f.events).toEqual([]);
    f.browser.bindingToken = "session"; f.manager.bindingToken = "session";
    expect(quickWorkerRows(f.manager).find(row => row.instance.id === "110")!.action).toBe("adopt-delivery");
  });
  it("accepts a new zero delivery counter without losing counts and rejects changed nonzero history", async () => {
    const f = fixture(true); const target = f.target("110");
    f.respond(worker => ({ ...worker, queueCounts: { ...worker.queueCounts!, submitted: 0 } }));
    await adoptQueueCanvasDelivery(f.manager, target.workflow, target.instance, target.worker);
    const changed = fixture(); const original = changed.target("110"); changed.respond(worker => ({ ...worker, queueCounts: { ...worker.queueCounts!, drafted: 0 } }));
    await expect(recoverQueueWorker(changed.manager, original.workflow, original.instance, original.worker)).rejects.toThrow(/queue history/);
  });
  it("never broadens a one-new worker or saved queue policy during adoption", async () => {
    for (const source of ["worker", "workflow"]) {
      const f = fixture(true); const target = f.target("110");
      if (source === "worker") target.worker.queuePolicy = "one-new";
      else target.workflow.recipe.queue!.policy = "one-new";
      expect(queueDeliveryAdoptionCandidate(target.worker, "owner", target.workflow, target.instance)).toBe(false);
      await expect(adoptQueueCanvasDelivery(f.manager, target.workflow, target.instance, target.worker)).rejects.toThrow(/assignment changed/);
      expect(f.events).toEqual([]);
    }
  });
});
