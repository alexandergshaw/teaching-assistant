import { afterEach, describe, expect, it, vi } from "vitest";
import { activeWorker, instanceRunRequest, notifyCompanionAccountChange, readCompanionWindows, readCompanionRunCapabilities, supportsOpenAttemptWatch, type WorkerSnapshot } from "./companion-client";
import type { ManagedInstance, ManagedInstitution, ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import { workflowSaveAttempt } from "./workflow-save-attempt";

const institution: ManagedInstitution = { id: "school", label: "My institution", origin: "https://canvas.strayer.edu" };
const instance: ManagedInstance = { id: "instance", workflowId: "workflow", institutionId: institution.id, name: "Quiz instance", windowId: 7 };
const workflow: ManagedWorkflow = { id: "workflow", title: "Quiz review", version: 3, sourceRecordingId: null, sourceRecordingName: null,
  assignmentInstitutionIds: [institution.id], recipe: { title: "Quiz review", steps: [{ kind: "rubricFromReport", target: "Quiz report", timeSec: 0 }, { kind: "generateFeedback", target: "Fresh draft", timeSec: 1 }] } };
const tab = { id: 42, key: "exact-attempt", title: "Quiz attempt", origin: institution.origin! };
const windows = [{ id: 7, tabs: [tab] }];
const request = (changes: { institution?: ManagedInstitution; workflow?: ManagedWorkflow; instance?: ManagedInstance; windows?: typeof windows; tab?: typeof tab; token?: string } = {}) =>
  instanceRunRequest("owner", changes.workflow || workflow, changes.instance || instance, changes.institution || institution, changes.windows || windows, changes.tab || tab, changes.token ?? "browser-session");

afterEach(() => vi.unstubAllGlobals());
describe("explicit instance execution boundary", () => {
  it("requires automatic FAC selection as well as every existing queue capability in each handshake", () => {
    const capabilities = { explicitStrayerTab: true, automaticMonitoring: true, pauseAtSafeBoundary: true, watchOpenStrayerAttempts: true, queueDiscovery: true };
    const old = { version: "1.4.2", capabilities, windows, bindingToken: "browser-session" };
    expect(readCompanionWindows(old)).toEqual(windows);
    expect(readCompanionRunCapabilities(old)).toMatchObject({ watchAvailable: true, queueAvailable: false, backlogAvailable: false, recordedQueueConfigurationAvailable: false, generalAssignmentAssessmentAvailable: false });
    const updated = { ...old, capabilities: { ...capabilities, facCourseSelection: true } };
    expect(readCompanionRunCapabilities(updated)).toMatchObject({ watchAvailable: true, queueAvailable: true, backlogAvailable: false });
    const configured = { ...updated, capabilities: { ...updated.capabilities, queueBacklog: true, recordedQueueConfiguration: true, generalAssignmentAssessment: true, selectedFacSections: true } };
    expect(readCompanionRunCapabilities(configured)).toMatchObject({ backlogAvailable: true, recordedQueueConfigurationAvailable: true, generalAssignmentAssessmentAvailable: true, selectedFacSectionsAvailable: true });
    expect(readCompanionRunCapabilities({ ...configured, capabilities: { ...configured.capabilities, facCourseSelection: false } })).toMatchObject({ backlogAvailable: false, recordedQueueConfigurationAvailable: false, generalAssignmentAssessmentAvailable: false, selectedFacSectionsAvailable: false });
    expect(readCompanionRunCapabilities(updated).selectedFacSectionsAvailable).toBe(false);
    expect(readCompanionRunCapabilities({ ...configured, capabilities: { ...configured.capabilities, recordedQueueConfiguration: false } }).selectedFacSectionsAvailable).toBe(false);
    // A fresh older reply revokes availability even after a capable connection.
    expect(readCompanionRunCapabilities(old).queueAvailable).toBe(false);
    for (const capability of ["explicitStrayerTab", "automaticMonitoring", "pauseAtSafeBoundary", "queueDiscovery", "facCourseSelection"] as const) {
      expect(readCompanionRunCapabilities({ ...updated, capabilities: { ...updated.capabilities, [capability]: false } }).queueAvailable, capability).toBe(false);
    }
    expect(readCompanionRunCapabilities({}).queueAvailable).toBe(false);
  });
  it("binds exact owner, institution, workflow version, window, tab and browser session without monitoring by default", () => {
    expect(request()).toEqual({ action: "workerStart", ownerId: "owner", instanceId: "instance", workflowId: "workflow", workflowVersion: 3,
      institutionId: "school", institutionOrigin: "https://canvas.strayer.edu", windowId: 7, tabId: 42, key: "exact-attempt", bindingToken: "browser-session", recipe: workflow.recipe });
  });
  it("keeps the original execution recipe signature across cosmetic workflow and browser renames for live companions", () => {
    const original = request();
    const renamed = { ...workflow, title: "CIS110 browser review", recipe: { ...workflow.recipe, title: "CIS110 browser review" }, executionTitle: workflow.recipe.title };
    const run = request({ workflow: renamed, instance: { ...instance, name: "Renamed browser" } });
    expect(run).toEqual(original);
    expect(renamed.recipe.title).toBe("CIS110 browser review");
    expect(() => request({ workflow: { ...renamed, executionTitle: "" } })).toThrow();
  });
  it("requires the exact FAC queue, a dedicated window and both reviewed steps for queue monitoring", () => {
    const queue = { ...tab, origin: "https://fac.strayer.edu", key: "https://fac.strayer.edu/grading/needs-grading" };
    const dedicated = { ...instance, dedicatedWindowSession: "window-session" };
    const run = (target = queue, bound: ManagedInstance = dedicated, recipe = workflow) => instanceRunRequest("owner", recipe, bound, institution, [{ id: 7, tabs: [target] }], target, "browser-session", "queue");
    expect(run()).toMatchObject({ key: queue.key, dedicatedWindowSession: "window-session", tabId: queue.id, institutionRevision: 0 });
    expect(run(queue, { ...dedicated, institutionRevision: 3 }).institutionRevision).toBe(3);
    expect(() => run(queue, instance)).toThrow(/dedicated window/);
    expect(() => run(tab)).toThrow(/Needs Grading/);
    expect(() => run({ ...queue, key: queue.key + "?course=OTHER" })).toThrow(/Needs Grading/);
    expect(() => run(queue, dedicated, { ...workflow, recipe: { ...workflow.recipe, steps: workflow.recipe.steps.slice(0, 1) } })).toThrow(/quiz workflow/);
    expect(() => instanceRunRequest("owner", workflow, dedicated, institution, [{ id: 7, tabs: [queue] }], queue, "browser-session")).toThrow(/LMS origin/);
  });
  it("rejects missing authority, assignment changes, foreign origins and moved or replaced tabs", () => {
    expect(() => request({ institution: { ...institution, origin: null } })).toThrow(/LMS URL/);
    expect(() => request({ workflow: { ...workflow, assignmentInstitutionIds: [] } })).toThrow(/Assign/);
    expect(() => request({ institution: { ...institution, id: "another" } })).toThrow(/binding changed/);
    expect(() => request({ instance: { ...instance, workflowId: "another" } })).toThrow(/binding changed/);
    expect(() => request({ tab: { ...tab, key: "replaced-attempt" } })).toThrow(/current attempt/);
    expect(() => request({ windows: [{ id: 9, tabs: [tab] }] })).toThrow(/current attempt/);
    expect(() => request({ institution: { ...institution, origin: "https://other.edu" } })).toThrow(/LMS origin/);
    expect(() => request({ token: "" })).toThrow(/Refresh Chrome/);
  });
  it("supports generic bound-page checks but refuses report grading on another LMS", () => {
    const other = { ...institution, origin: "https://other.edu" };
    const otherTab = { ...tab, origin: other.origin };
    const generic = { ...workflow, recipe: { title: "Review instructions", steps: [{ kind: "verify" as const, target: "Course instructions", timeSec: 0 }] } };
    expect(request({ institution: other, tab: otherTab, windows: [{ id: 7, tabs: [otherTab] }], workflow: generic }).institutionOrigin).toBe(other.origin);
    expect(() => request({ institution: other, tab: otherTab, windows: [{ id: 7, tabs: [otherTab] }] })).toThrow(/only for verified Strayer/);
  });
  it("rejects old companions and treats idle watch plus stopping states as active", () => {
    expect(() => readCompanionWindows({ windows })).toThrow(/Update/);
    expect(activeWorker({ state: "idle" } as WorkerSnapshot)).toBe(true);
    expect(activeWorker({ state: "watching" } as WorkerSnapshot)).toBe(true);
    expect(activeWorker({ state: "stopping" } as WorkerSnapshot)).toBe(true);
    expect(activeWorker({ state: "completed" } as WorkerSnapshot)).toBe(false);
    expect(supportsOpenAttemptWatch(workflow)).toBe(true);
    expect(supportsOpenAttemptWatch({ ...workflow, recipe: { ...workflow.recipe, steps: [{ kind: "manual", target: "Review", timeSec: 0 }, ...workflow.recipe.steps] } })).toBe(false);
  });
  it("notifies the companion only when the prior account loses control", () => {
    const sendMessage = vi.fn((_id, _message, callback) => callback({ workers: [] }));
    vi.stubGlobal("window", { chrome: { runtime: { sendMessage } } });
    notifyCompanionAccountChange(null, "a"); notifyCompanionAccountChange("a", "a");
    expect(sendMessage).not.toHaveBeenCalled();
    notifyCompanionAccountChange("a", "b"); notifyCompanionAccountChange("b", null);
    expect(sendMessage.mock.calls.map(call => call[1])).toEqual([{ action: "workerStopOwner", ownerId: "a" }, { action: "workerStopOwner", ownerId: "b" }]);
  });
});

describe("saving a reviewed recipe with retry identity", () => {
  it("reuses an ID for JSON or video retries without an existing source reference", () => {
    const createId = vi.fn(() => "save-id");
    for (const file of [null, {} as File]) {
      const input = { epoch: Symbol(), content: "reviewed recipe", file };
      const first = workflowSaveAttempt(undefined, input, createId);
      expect(workflowSaveAttempt(first, input, createId)).toBe(first);
      expect(workflowSaveAttempt(first, { ...input, sourceId: null }, createId)).toBe(first);
    }
    expect(createId).toHaveBeenCalledTimes(2);
  });
  it("does not carry a completed save across a recipe/source edit or an account A-B-A transition", () => {
    let sequence = 0;
    const createId = () => String(++sequence);
    const input = { epoch: Symbol(), content: "reviewed recipe", file: null, sourceId: "original" };
    const first = workflowSaveAttempt(undefined, input, createId); first.complete = true;
    expect(workflowSaveAttempt(first, input, createId).complete).toBe(true);
    for (const next of [{ ...input, epoch: Symbol() }, { ...input, content: "edited" }, { ...input, sourceId: "other" }, { ...input, file: {} as File }]) {
      const changed = workflowSaveAttempt(first, next, createId);
      expect(changed.id).not.toBe(first.id); expect(changed.complete).toBe(false);
    }
  });
});
