import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse } from "node-html-parser";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ManagedInstance, ManagedWorkflow, WorkflowManagerState } from "@/lib/recorded-workflow-manager";
import { QuickStartWorkers, quickStartTargets, type QuickStartOutcome } from "./quick-start-workers";
import WorkflowQuickStart from "./WorkflowQuickStart";
import type { useWorkflowManager } from "./useWorkflowManager";
import type { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";

const tab = { id: 42, key: "https://fac.strayer.edu/grading/needs-grading", origin: "https://fac.strayer.edu", title: "Needs Grading" };
const base: ManagedWorkflow = { id: "376", title: "CIS376 grading", version: 1, url: tab.key, assignmentInstitutionIds: ["school"], sourceRecordingId: null, sourceRecordingName: null,
  recipe: { title: "Grade", steps: [{ kind: "rubricFromReport", target: "Rubric", timeSec: 0 }, { kind: "generateFeedback", target: "Draft", timeSec: 1 }],
    queue: { source: "strayer-needs-grading", courseCode: "CIS376", sections: "all", assignment: "all-assignments", weeks: [], policy: "existing-and-new" } } };
function fixture(blockedId?: string) {
  const workflows = [base, { ...base, id: "110", title: "CIS110 selected sections", recipe: { ...base.recipe, queue: { ...base.recipe.queue!, courseCode: "CIS110", sections: ["001", "002"] } } }];
  const instances: ManagedInstance[] = ["A", "B", "110"].map((id, index) => ({ id, name: id, workflowId: id === "110" ? "110" : "376", institutionId: "school", windowId: index + 7, dedicatedWindowSession: `dedicated-${id}` }));
  const data: WorkflowManagerState = { ownerId: "owner", workflows, instances, institutions: [{ id: "school", label: "Strayer", origin: "https://canvas.strayer.edu" }] };
  const browser = { version: "1.5.0", bindingToken: "session", windows: instances.map(instance => ({ id: instance.windowId!, tabs: [{ ...tab, id: instance.windowId! + 40 }] })),
    watchAvailable: true, queueAvailable: true, backlogAvailable: true, recordedQueueConfigurationAvailable: true, generalAssignmentAssessmentAvailable: true, selectedFacSectionsAvailable: true, canvasAssessmentCommentDeliveryAvailable: false, queueRecoveryAvailable: false, canvasReviewQueueAvailable: false };
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal("window", { chrome: { runtime: { sendMessage: (_id: string, command: Record<string, unknown>, callback: (reply: object) => void) => {
    sent.push(command); const target = instances.find(item => item.id === command.instanceId)!;
    callback(command.action === "workerPrepareQueue" ? { queueTab: browser.windows.find(item => item.id === target.windowId)!.tabs[0] } : { worker: { ownerId: "owner", instanceId: target.id, state: target.id === blockedId ? "blocked" : "running", status: target.id === blockedId ? "Sign in to FAC and retry." : "Running" } });
  } } } });
  const manager = { ownerId: "owner", data, ...browser, busy: false, workers: [], current: () => true,
    request: vi.fn(async () => data), refreshBrowser: vi.fn(async () => browser), refreshWorkers: vi.fn(async () => {}),
    perform: vi.fn(async (operation: () => Promise<void>) => operation()) } as unknown as ReturnType<typeof useWorkflowManager>;
  const windows = { visible: true, views: {}, action: vi.fn(async () => {}) } as ReturnType<typeof useWorkflowWindowPreviews>;
  const outcomes: Record<string, QuickStartOutcome> = {};
  const controller = new QuickStartWorkers();
  const start = (ids: string[]) => controller.start(ids, quickStartTargets(manager), manager, windows, (id, result) => { outcomes[id] = result; });
  return { manager, data, browser, sent, windows, outcomes, controller, start };
}
afterEach(() => vi.unstubAllGlobals());
describe("explicit quick start selection", () => {
  it("renders named single and bulk controls with an empty initial selection, scopes and advance notice, without opening windows", () => {
    const f = fixture(); const root = parse(renderToStaticMarkup(createElement(WorkflowQuickStart, { manager: f.manager, instanceWindows: f.windows })));
    root.querySelectorAll("style").forEach(style => style.remove());
    expect(root.querySelectorAll('input[type="checkbox"]')).toHaveLength(3);
    expect(root.querySelectorAll('input[checked]')).toHaveLength(0);
    expect(root.querySelector("h3")?.textContent).toContain("Grade submissions");
    expect(root.textContent).toContain("Keep Chrome and this app open");
    expect(root.textContent).toContain("Grade existing submissions first, then watch for new ones");
    for (const name of ["A", "B", "110"]) {
      const start = root.querySelector(`button[aria-label="Start grading ${name}"]`);
      expect(start?.hasAttribute("disabled")).toBe(false); expect(start?.textContent).toBe("Start grading");
    }
    expect(root.querySelectorAll("button").find(button => button.textContent === "Grade selected (0)")?.hasAttribute("disabled")).toBe(true);
    expect(root.textContent).toContain("sections 001, 002"); expect(root.textContent).toContain("Gemini"); expect(root.textContent).toContain("unposted draft");
    expect(f.sent).toEqual([]); expect(f.windows.action).not.toHaveBeenCalled();
  });
  it("starts exactly A and CIS110 once, leaves B idle, and preserves their different scopes", async () => {
    const f = fixture(); await f.start(["A", "110", "A"]);
    const starts = f.sent.filter(command => command.action === "workerStart");
    expect(starts.map(command => command.instanceId)).toEqual(["A", "110"]);
    expect(starts[0]).toMatchObject({ recipe: { queue: { courseCode: "CIS376", sections: "all" } } });
    expect(starts[1]).toMatchObject({ recipe: { queue: { courseCode: "CIS110", sections: ["001", "002"] } } });
    expect(f.sent.map(command => [command.action, command.instanceId])).toEqual([["workerPrepareQueue", "A"], ["workerStart", "A"], ["workerPrepareQueue", "110"], ["workerStart", "110"]]);
    expect(f.windows.action).not.toHaveBeenCalled(); expect(f.outcomes.B).toBeUndefined();
  });
  it("continues with CIS110 when A's saved version is stale and reports both outcomes", async () => {
    const f = fixture(); f.manager.request = vi.fn(async () => ({ ...f.data, workflows: f.data.workflows.map(workflow => workflow.id === "376" ? { ...workflow, version: 2 } : workflow) }));
    await f.start(["A", "110"]);
    expect(f.sent.filter(command => command.action === "workerStart").map(command => command.instanceId)).toEqual(["110"]);
    expect(f.outcomes.A).toMatchObject({ state: "failed" }); expect(f.outcomes.A.reason).toContain("changed"); expect(f.outcomes["110"].state).toBe("started"); expect(f.outcomes.B).toBeUndefined();
  });
  it("reports a rejected launch as failed, continues the selection and excludes unconfigured legacy rows", async () => {
    const f = fixture("A"); await f.start(["A", "110"]);
    expect(f.outcomes.A).toEqual({ state: "failed", reason: "Sign in to FAC and retry." }); expect(f.outcomes["110"].state).toBe("started");
    f.data.workflows[0] = { ...base, recipe: { title: base.recipe.title, steps: base.recipe.steps } };
    expect(quickStartTargets(f.manager).map(target => target.instance.id)).toEqual(["110"]);
  });
  it("blocks duplicate clicks while a fanout is running and never starts an empty selection", async () => {
    const f = fixture(); let release!: () => void;
    vi.mocked(f.manager.refreshBrowser).mockImplementationOnce(() => new Promise<typeof f.browser>(resolve => { release = () => resolve(f.browser); }));
    const pending = f.start(["A"]);
    await vi.waitFor(() => expect(f.manager.refreshBrowser).toHaveBeenCalledOnce());
    await f.start(["A", "B"]); release(); await pending;
    await f.start([]);
    expect(f.sent.filter(command => command.action === "workerStart").map(command => command.instanceId)).toEqual(["A"]);
  });
  it("disables selected-section runs with an older companion while keeping all-section CIS376 available", () => {
    const f = fixture(); f.manager.selectedFacSectionsAvailable = false;
    const targets = quickStartTargets(f.manager);
    expect(targets.find(item => item.instance.id === "110")!.unavailable).toContain("updated companion"); expect(targets.find(item => item.instance.id === "A")!.unavailable).toBe("");
    const root = parse(renderToStaticMarkup(createElement(WorkflowQuickStart, { manager: f.manager, instanceWindows: f.windows })));
    expect(root.querySelector('button[aria-label="Start grading 110"]')?.hasAttribute("disabled")).toBe(true);
    expect(root.querySelector('button[aria-label="Start grading A"]')?.hasAttribute("disabled")).toBe(false);
  });
});
