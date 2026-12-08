import { afterEach, describe, expect, it, vi } from "vitest";
import type { ManagedInstance, ManagedWorkflow, WorkflowManagerState } from "@/lib/recorded-workflow-manager";
import { startInstanceWorker } from "./start-instance-worker";
import { QuickStartWorkers, quickStartTargets, type QuickStartOutcome } from "./quick-start-workers";
import type { useWorkflowManager } from "./useWorkflowManager";
import type { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";

const fac = "https://fac.strayer.edu/grading/needs-grading";
function readyFixture() {
  const workflows: ManagedWorkflow[] = ["CIS376", "CIS110"].map((courseCode, index) => ({ id: "w" + index, title: courseCode, version: 3,
    url: fac, assignmentInstitutionIds: ["strayer"], sourceRecordingId: null, sourceRecordingName: null,
    recipe: { title: courseCode, steps: [{ kind: "rubricFromReport", target: "Rubric", timeSec: 0 }, { kind: "generateFeedback", target: "Feedback", timeSec: 1 }],
      queue: { source: "strayer-needs-grading", courseCode, sections: index ? ["030", "033"] : "all", assignment: "all-assignments", weeks: [], policy: "existing-and-new" } } }));
  const instances: ManagedInstance[] = ["A", "D", "B"].map((id, index) => ({ id, name: id, workflowId: id === "D" ? "w1" : "w0", institutionId: "strayer",
    institutionRevision: 2, windowId: 70 + index, dedicatedWindowSession: "dedicated-" + id, bindingToken: "binding" }));
  const data: WorkflowManagerState = { ownerId: "owner", workflows, instances, institutions: [{ id: "strayer", label: "Strayer", origin: "https://canvas.strayer.edu" }] };
  const tabs = instances.map((row, index) => ({ id: 80 + index, key: fac, origin: "https://fac.strayer.edu", title: "Needs Grading" }));
  const browser = { bindingToken: "binding", version: "1.5.2", windows: instances.map((row, index) => ({ id: row.windowId!, tabs: [tabs[index]] })),
    queueAvailable: true, backlogAvailable: true, recordedQueueConfigurationAvailable: true, generalAssignmentAssessmentAvailable: true, selectedFacSectionsAvailable: true };
  const sent: Record<string, unknown>[] = [], persisted: Record<string, unknown>[] = [];
  const hooks = { current: true, prepare: () => {}, read: () => data, bind: () => {} };
  vi.stubGlobal("window", { chrome: { runtime: { sendMessage: (_extension: string, command: Record<string, unknown>, reply: (value: object) => void) => {
    sent.push(command);
    if (command.action === "workerPrepareQueue") { hooks.prepare(); reply({ queueTab: tabs[instances.findIndex(row => row.id === command.instanceId)] }); return; }
    if (command.action !== "workerStart") throw Error("Unexpected extension action");
    reply({ worker: { ownerId: "owner", instanceId: command.instanceId, state: "watching", mode: "queue", queuePolicy: "existing-and-new" } });
  } } } });
  const manager = { ...browser, data, ownerId: "owner", workers: [], current: () => hooks.current,
    request: vi.fn(async (command?: Record<string, unknown>) => { if (command) { persisted.push(command); hooks.bind(); } return hooks.read(); }),
    refreshBrowser: vi.fn(async () => browser), refreshWorkers: vi.fn(async () => {}) } as unknown as ReturnType<typeof useWorkflowManager>;
  const windows = { visible: true, views: Object.fromEntries(instances.map(row => [row.id, { state: "ready", busy: true, windowId: row.windowId, dedicatedWindowSession: row.dedicatedWindowSession }])),
    action: vi.fn(async () => { throw Error("This window is already being updated."); }) } as unknown as ReturnType<typeof useWorkflowWindowPreviews>;
  const run = (id = "A") => {
    const instance = instances.find(row => row.id === id)!;
    return startInstanceWorker({ manager, instance, workflow: workflows.find(row => row.id === instance.workflowId)!, mode: "queue-backlog", openWindow: () => windows.action(id, "workflowWindowOpen") });
  };
  return { data, instances, workflows, tabs, browser, manager, windows, hooks, sent, persisted, run };
}
afterEach(() => vi.unstubAllGlobals());

describe("verified existing dedicated window Start", () => {
  it("starts both ready scopes despite busy thumbnail callbacks without opening either window or touching B", async () => {
    const f = readyFixture(); const outcomes: Record<string, QuickStartOutcome> = {};
    let release: (() => void) | undefined;
    vi.mocked(f.windows.action).mockImplementation(async id => {
      if (id === "A") throw Error("This window is already being updated.");
      await new Promise<void>(resolve => { release = resolve; });
    });
    const start = new QuickStartWorkers().start(["A", "D"], quickStartTargets(f.manager), f.manager, f.windows, (id, result) => { outcomes[id] = result; });
    let timer: ReturnType<typeof setTimeout>;
    try { await Promise.race([start, new Promise((_, reject) => { timer = setTimeout(() => reject(Error("Start waited on thumbnail work")), 500); })]); }
    finally { clearTimeout(timer!); release?.(); await start; }
    expect(f.windows.action).not.toHaveBeenCalled();
    expect(f.sent.map(command => [command.action, command.instanceId])).toEqual([["workerPrepareQueue", "A"], ["workerStart", "A"], ["workerPrepareQueue", "D"], ["workerStart", "D"]]);
    expect(f.sent[3]).toMatchObject({ windowId: 71, tabId: 81, institutionRevision: 2, recipe: { queue: { courseCode: "CIS110", sections: ["030", "033"] } } });
    expect(f.persisted).toEqual(["A", "D"].map((instanceId, index) => ({ action: "bindInstance", workflowId: "w" + index, instanceId, institutionId: "strayer", expectedInstitutionRevision: 2, windowId: 70 + index, bindingToken: "binding" })));
    expect(outcomes.A.state).toBe("started"); expect(outcomes.D.state).toBe("started"); expect(outcomes.B).toBeUndefined();
  });
  it("uses a claimed and listed dedicated FAC window before its first execution binding", async () => {
    const f = readyFixture(); delete f.instances[0].bindingToken;
    await f.run(); expect(f.windows.action).not.toHaveBeenCalled();
    expect(f.sent.map(command => command.action)).toEqual(["workerPrepareQueue", "workerStart"]);
  });
  it("refuses an execution-bound window missing from the fresh browser inventory without reopening it", async () => {
    const f = readyFixture(); f.browser.windows = [];
    await expect(f.run()).rejects.toThrow(); expect(f.windows.action).not.toHaveBeenCalled(); expect(f.sent).toEqual([]);
  });
  it("retains explicit opening and claiming for an instance without a dedicated window", async () => {
    const f = readyFixture(); f.instances[0] = { ...f.instances[0], windowId: null, bindingToken: undefined, dedicatedWindowSession: undefined };
    vi.mocked(f.windows.action).mockImplementation(async () => { f.instances[0] = { ...f.instances[0], windowId: 70, dedicatedWindowSession: "dedicated-A" }; });
    await f.run(); expect(f.windows.action).toHaveBeenCalledExactlyOnceWith("A", "workflowWindowOpen");
    expect(f.sent.map(command => command.action)).toEqual(["workerPrepareQueue", "workerStart"]);
  });
  it.each(["window", "dedicated-session", "institution-revision", "workflow-version", "queue", "browser-session", "server-binding", "institution-origin", "account", "prepared-tab"])("refuses changed %s after preparation before any worker dispatch", async changed => {
    const f = readyFixture();
    f.hooks.prepare = () => {
      if (changed === "browser-session") f.browser.bindingToken = "new-session";
      else if (changed === "account") f.hooks.current = false;
      else if (changed === "prepared-tab") f.browser.windows[0].tabs = [{ ...f.tabs[0], key: "https://fac.strayer.edu/unrelated" }];
      else f.hooks.read = () => ({ ...f.data,
        instances: f.instances.map(row => row.id !== "A" ? row : { ...row, ...(changed === "window" ? { windowId: 999 } : changed === "dedicated-session" ? { dedicatedWindowSession: "replaced" } : changed === "institution-revision" ? { institutionRevision: 3 } : changed === "server-binding" ? { bindingToken: "replaced" } : {}) }),
        workflows: f.workflows.map(row => row.id !== "w0" ? row : { ...row, ...(changed === "workflow-version" ? { version: 4 } : changed === "queue" ? { recipe: { ...row.recipe, queue: { ...row.recipe.queue!, weeks: [9] } } } : {}) }),
        institutions: f.data.institutions.map(row => changed === "institution-origin" ? { ...row, origin: "https://unrelated.example" } : row),
      });
    };
    if (changed === "account") await f.run(); else await expect(f.run()).rejects.toThrow();
    expect(f.sent.map(command => command.action)).toEqual(["workerPrepareQueue"]); expect(f.windows.action).not.toHaveBeenCalled(); expect(f.persisted).toEqual([]);
  });
  it("preserves the final server CAS failure without dispatching a worker or reopening a window", async () => {
    const f = readyFixture(); f.hooks.bind = () => { throw Error("Saved instance revision changed (409)"); };
    await expect(f.run()).rejects.toThrow(/409/);
    expect(f.sent.map(command => command.action)).toEqual(["workerPrepareQueue"]); expect(f.windows.action).not.toHaveBeenCalled();
  });
});
