import { afterEach, describe, expect, it, vi } from "vitest";
import type { ManagedInstance, ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import type { useWorkflowManager } from "./useWorkflowManager";
import type { WorkerSnapshot } from "./companion-client";
import { startInstanceWorker, type InstanceRunMode } from "./start-instance-worker";
import { canvasSubmissionPreference } from "./workflow-canvas-delivery";

const queueTab = { id: 42, key: "https://fac.strayer.edu/grading/needs-grading", origin: "https://fac.strayer.edu", title: "Needs Grading" };
const attempt = { ...queueTab, origin: "https://canvas.strayer.edu", key: "attempt" };
const instance: ManagedInstance = { id: "i", workflowId: "w", institutionId: "school", name: "A", windowId: 7, dedicatedWindowSession: "dedicated", institutionRevision: 2 };
const workflow: ManagedWorkflow = { id: "w", title: "Review", version: 1, url: queueTab.key, assignmentInstitutionIds: ["school"], sourceRecordingId: null, sourceRecordingName: null,
  recipe: { title: "Review", steps: [{ kind: "rubricFromReport", target: "Report", timeSec: 0 }, { kind: "generateFeedback", target: "Draft", timeSec: 1 }] } };
function fixture(saved = workflow, capabilities = {}, tab = queueTab) {
  const data = { ownerId: "owner", instances: [instance], workflows: [saved], institutions: [{ id: "school", label: "School", origin: "https://canvas.strayer.edu" }] };
  const browser = { version: "1.5.0", windows: [{ id: 7, tabs: [tab] }], bindingToken: "binding", queueAvailable: true, backlogAvailable: true, watchAvailable: true,
    recordedQueueConfigurationAvailable: true, generalAssignmentAssessmentAvailable: true, selectedFacSectionsAvailable: true, canvasAssessmentCommentDeliveryAvailable: false, queueRecoveryAvailable: false, canvasReviewQueueAvailable: false, ...capabilities };
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal("window", { chrome: { runtime: { sendMessage: (_id: string, command: Record<string, unknown>, callback: (reply: object) => void) => {
    sent.push(command); callback(command.action === "workerPrepareQueue" ? { queueTab } : { worker: { ownerId: "owner", instanceId: "i", state: "running" } });
  } } } });
  const manager = { ownerId: "owner", current: () => true, bindingToken: "binding", request: vi.fn(async () => data), refreshBrowser: vi.fn(async () => browser), refreshWorkers: vi.fn(async () => {}) } as unknown as ReturnType<typeof useWorkflowManager>;
  const openWindow = vi.fn(async () => {});
  const run = (mode: InstanceRunMode = "queue-backlog", worker?: WorkerSnapshot) => startInstanceWorker({ manager, workflow: saved, instance, mode, tab, worker, openWindow });
  return { manager, browser, data, sent, openWindow, run };
}
afterEach(() => vi.unstubAllGlobals());
describe("explicit instance Start", () => {
  it("never starts a saved Canvas submission preference on older/preflight-only companions, nor upgrades a draft resume", async () => {
    const configured: ManagedWorkflow = { ...workflow, canvasDelivery: canvasSubmissionPreference, recipe: { ...workflow.recipe,
      queue: { source: "strayer-needs-grading", courseCode: "CIS376", sections: "all", assignment: "all-assignments", weeks: [], policy: "existing-and-new" } } };
    const older = fixture(configured); await expect(older.run()).rejects.toThrow(/Canvas submission is unavailable/); expect(older.sent).toEqual([]);
    const capable = fixture(configured, { canvasAssessmentCommentDeliveryAvailable: true }); await capable.run();
    expect(capable.sent.find(command => command.action === "workerStart")).toMatchObject({ canvasDelivery: canvasSubmissionPreference, workflowVersion: 1 });
    const downgraded = fixture(configured, { canvasAssessmentCommentDeliveryAvailable: true });
    vi.mocked(downgraded.manager.refreshBrowser).mockImplementation(async () => ({ ...downgraded.browser, canvasAssessmentCommentDeliveryAvailable: vi.mocked(downgraded.manager.refreshBrowser).mock.calls.length < 2 }));
    await expect(downgraded.run()).rejects.toThrow(/Canvas submission is unavailable/); expect(downgraded.sent.map(command => command.action)).toEqual(["workerPrepareQueue"]);
    await expect(capable.run("queue-backlog", { mode: "queue", queuePolicy: "existing-and-new", state: "paused" } as WorkerSnapshot)).rejects.toThrow(/original Canvas delivery/);
  });
  it("uses an existing assigned window without preview focus, prepares FAC and starts its exact backlog", async () => {
    const f = fixture(); await f.run();
    expect(f.openWindow).not.toHaveBeenCalled();
    expect(f.manager.refreshBrowser).toHaveBeenCalledTimes(2);
    expect(f.sent.map(command => command.action)).toEqual(["workerPrepareQueue", "workerStart"]);
    expect(f.sent[1]).toMatchObject({ instanceId: "i", windowId: 7, institutionRevision: 2, mode: "queue", queuePolicy: "existing-and-new" });
  });
  it("does not call an already-busy preview while starting a claimed window with no execution binding", async () => {
    const f = fixture(); f.openWindow.mockRejectedValue(new Error("This dedicated window is already being updated."));
    await expect(f.run()).resolves.toMatchObject({ instanceId: "i", state: "running" });
    expect(f.openWindow).not.toHaveBeenCalled();
    expect(f.manager.request).toHaveBeenLastCalledWith(expect.objectContaining({ action: "bindInstance", windowId: 7, institutionId: "school", expectedInstitutionRevision: 2 }));
    expect(f.sent.map(command => command.action)).toEqual(["workerPrepareQueue", "workerStart"]);
  });
  it("retains the explicit open and claim flow when an unbound window is absent from the current snapshot", async () => {
    const f = fixture(); vi.mocked(f.manager.refreshBrowser).mockImplementation(async () => ({ ...f.browser, windows: vi.mocked(f.manager.refreshBrowser).mock.calls.length === 1 ? [] : f.browser.windows }));
    await f.run();
    expect(f.openWindow).toHaveBeenCalledOnce(); expect(f.manager.refreshBrowser).toHaveBeenCalledTimes(3);
    expect(f.sent.map(command => command.action)).toEqual(["workerPrepareQueue", "workerStart"]);
  });
  it("prepares an assigned Canvas dashboard without contending with preview focus before FAC exists", async () => {
    const f = fixture();
    const dashboard = { ...queueTab, key: "https://canvas.strayer.edu/", origin: "https://canvas.strayer.edu" };
    vi.mocked(f.manager.refreshBrowser).mockImplementation(async () => ({ ...f.browser,
      windows: [{ id: 7, tabs: vi.mocked(f.manager.refreshBrowser).mock.calls.length === 1 ? [dashboard] : [queueTab] }] }));
    f.openWindow.mockRejectedValue(new Error("This dedicated window is already being updated."));
    await expect(f.run()).resolves.toMatchObject({ state: "running" });
    expect(f.openWindow).not.toHaveBeenCalled();
    expect(f.sent.map(command => command.action)).toEqual(["workerPrepareQueue", "workerStart"]);
  });
  it("starts the CAS replacement after an absent dedicated window is repaired during the same Start", async () => {
    const f = fixture(); f.browser.windows = [];
    f.openWindow.mockImplementation(async () => {
      f.data.instances = [{ ...instance, windowId: 8, dedicatedWindowSession: "replacement" }];
      f.browser.windows = [{ id: 8, tabs: [queueTab] }];
    });
    await f.run();
    expect(f.openWindow).toHaveBeenCalledOnce();
    expect(f.sent[0]).toMatchObject({ action: "workerPrepareQueue", windowId: 8, dedicatedWindowSession: "replacement" });
    expect(f.sent[1]).toMatchObject({ action: "workerStart", windowId: 8, dedicatedWindowSession: "replacement" });
    expect(f.manager.request).toHaveBeenCalledWith(expect.objectContaining({ action: "bindInstance", windowId: 8 }));
  });
  it("never replaces an execution-bound window or browser session", async () => {
    for (const missing of [false, true]) {
      const f = fixture(); const bound = { ...instance, bindingToken: missing ? "binding" : "another-session" };
      f.data.instances = [bound]; if (missing) f.browser.windows = [];
      await expect(startInstanceWorker({ manager: f.manager, workflow, instance: bound, mode: "queue-backlog", openWindow: f.openWindow })).rejects.toThrow(/original Chrome window and session/);
      expect(f.openWindow).not.toHaveBeenCalled(); expect(f.sent).toEqual([]);
    }
  });
  it("preserves an execution-bound window whose FAC tab is absent even when Canvas is still listed", async () => {
    const f = fixture(); const bound = { ...instance, bindingToken: "binding" };
    f.data.instances = [bound]; f.browser.windows[0].tabs = [{ ...queueTab, key: "https://canvas.strayer.edu/", origin: "https://canvas.strayer.edu" }];
    await expect(startInstanceWorker({ manager: f.manager, workflow, instance: bound, mode: "queue-backlog", openWindow: f.openWindow })).rejects.toThrow(/original Chrome window and session/);
    expect(f.openWindow).not.toHaveBeenCalled(); expect(f.sent).toEqual([]);
  });
  it("keeps old one-new queue runs and once runs compatible without prepare or policy upgrade", async () => {
    const f = fixture(workflow, { backlogAvailable: false }); await f.run("queue");
    expect(f.openWindow).not.toHaveBeenCalled(); expect(f.sent).toHaveLength(1); expect(f.sent[0]).not.toHaveProperty("queuePolicy");
    const once = fixture(workflow, {}, attempt); await once.run("once");
    expect(once.openWindow).not.toHaveBeenCalled(); expect(once.sent[0]).toMatchObject({ mode: "once", tabId: 42 });
  });
  it("resumes the worker's original policy without preparing a new queue", async () => {
    const f = fixture(); await f.run("queue", { mode: "queue", state: "paused" } as WorkerSnapshot);
    expect(f.openWindow).not.toHaveBeenCalled(); expect(f.sent[0]).not.toHaveProperty("queuePolicy");
    await expect(f.run("queue-backlog", { mode: "queue", state: "paused" } as WorkerSnapshot)).rejects.toThrow(/original/);
  });
  it("requires saved policy and new capabilities before opening any window", async () => {
    const configured = { ...workflow, recipe: { ...workflow.recipe, queue: { source: "strayer-needs-grading" as const, courseCode: "CIS376", sections: "all" as const, assignment: "all-assignments" as const, weeks: [], policy: "one-new" as const } } };
    const f = fixture(configured); await expect(f.run()).rejects.toThrow(/saved queue policy/); expect(f.openWindow).not.toHaveBeenCalled();
    const outdated = fixture(configured, { generalAssignmentAssessmentAvailable: false });
    await expect(outdated.run("queue")).rejects.toThrow(/Download companion/); expect(outdated.sent).toEqual([]);
    const ready = fixture(configured); await ready.run("queue");
    expect(ready.sent[1]).toMatchObject({ queuePolicy: "one-new", recipe: configured.recipe });
  });
  it("requires selected-section support for subsets, while old all-section configurations still work", async () => {
    const queue = { source: "strayer-needs-grading" as const, courseCode: "CIS110", sections: ["001", "002"], assignment: "all-assignments" as const, weeks: [], policy: "existing-and-new" as const };
    const saved = { ...workflow, recipe: { ...workflow.recipe, queue } };
    const outdated = fixture(saved, { selectedFacSectionsAvailable: false });
    await expect(outdated.run()).rejects.toThrow(/Download companion/); expect(outdated.sent).toEqual([]);
    const ready = fixture(saved); await ready.run(); expect(ready.sent[1]).toMatchObject({ recipe: { queue } });
    const all = fixture({ ...saved, recipe: { ...saved.recipe, queue: { ...queue, courseCode: "CIS376", sections: "all" } } }, { selectedFacSectionsAvailable: false });
    await all.run(); expect(all.sent[1]).toMatchObject({ recipe: { queue: { courseCode: "CIS376", sections: "all" } } });
  });
  it("revokes backlog on a later older handshake and rejects a replaced prepared tab", async () => {
    const f = fixture(); vi.mocked(f.manager.refreshBrowser).mockImplementation(async () => ({ ...f.browser, backlogAvailable: vi.mocked(f.manager.refreshBrowser).mock.calls.length < 2 }));
    await expect(f.run()).rejects.toThrow(/Download companion/); expect(f.sent).toHaveLength(1);
    const moved = fixture(); moved.browser.windows[0].tabs = [{ ...queueTab, key: "replaced" }];
    await expect(moved.run()).rejects.toThrow(/current attempt/); expect(moved.sent).toHaveLength(1);
  });
  it("does not dispatch after account authority changes during prepare", async () => {
    const f = fixture(); f.manager.current = () => f.sent.length === 0;
    await f.run(); expect(f.sent.map(command => command.action)).toEqual(["workerPrepareQueue"]);
  });
  it("stops before dispatch when preparing FAC changes the binding or saved scope", async () => {
    const f = fixture(); vi.mocked(f.manager.refreshBrowser).mockImplementation(async () => ({ ...f.browser, bindingToken: vi.mocked(f.manager.refreshBrowser).mock.calls.length === 2 ? "new" : "binding" }));
    await expect(f.run()).rejects.toThrow(/session changed/); expect(f.sent.map(command => command.action)).toEqual(["workerPrepareQueue"]);
    const changed = fixture(); vi.mocked(changed.manager.request).mockImplementation(async () => ({ ...changed.data, instances: [{ ...instance, windowId: vi.mocked(changed.manager.request).mock.calls.length >= 2 ? 9 : 7 }] }));
    await expect(changed.run()).rejects.toThrow(/scope changed/); expect(changed.sent).toHaveLength(1);
  });
  it("refuses changed institution, session, revision or binding after authoritative queue preparation", async () => {
    for (const change of [{ institutionRevision: 3 }, { dedicatedWindowSession: "other-window" }, { bindingToken: "other-session" }]) {
      const f = fixture(); vi.mocked(f.manager.request).mockImplementation(async () => ({ ...f.data, instances: [{ ...instance, ...(vi.mocked(f.manager.request).mock.calls.length >= 2 ? change : {}) }] }));
      await expect(f.run()).rejects.toThrow(/scope changed/); expect(f.openWindow).not.toHaveBeenCalled();
      expect(f.sent.map(command => command.action)).toEqual(["workerPrepareQueue"]);
      expect(vi.mocked(f.manager.request).mock.calls.every(args => !args[0])).toBe(true);
    }
    const f = fixture(); vi.mocked(f.manager.request).mockImplementation(async () => ({ ...f.data, institutions: [{ ...f.data.institutions[0], origin: vi.mocked(f.manager.request).mock.calls.length >= 2 ? "https://other.edu" : "https://canvas.strayer.edu" }] }));
    await expect(f.run()).rejects.toThrow(/scope changed/); expect(f.sent).toHaveLength(1); expect(f.openWindow).not.toHaveBeenCalled();
  });
});
