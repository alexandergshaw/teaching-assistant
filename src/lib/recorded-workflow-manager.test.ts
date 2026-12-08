import { describe, expect, it } from "vitest";
import { editWorkflowEntry, normalizeWorkflowUrl, workflowExecutionRecipe, WorkflowManagerError, type ManagedInstitution, type WorkflowEntry } from "./recorded-workflow-manager";

const workflowId = "11111111-1111-4111-8111-111111111111";
const firstId = "22222222-2222-4222-8222-222222222222";
const secondId = "33333333-3333-4333-8333-333333333333";
const recipe = { title: "Review evidence", steps: [{ kind: "verify", target: "Current report", timeSec: 0 }] };
const institutions: ManagedInstitution[] = [
  { id: "A@old", label: "Alpha", origin: "https://shared.test" },
  { id: "B@old", label: "Beta", origin: "https://shared.test" },
];
const saved = () => editWorkflowEntry(null, { action: "saveWorkflow", id: workflowId, recipe }, institutions);
const assigned = () => editWorkflowEntry(saved(), { action: "assign", institutionIds: ["A@old"], previousInstitutionIds: [] }, institutions);
const create = (entry: WorkflowEntry, id = firstId, windowId = 11) => editWorkflowEntry(entry,
  { action: "createInstance", id, institutionId: "A@old", name: "Review", windowId }, institutions);
function fails(operation: () => unknown, status: number) {
  try { operation(); expect.fail("Expected a rejected command"); }
  catch (error) { expect(error).toBeInstanceOf(WorkflowManagerError); expect((error as WorkflowManagerError).status).toBe(status); }
}

describe("recorded workflow manager commands", () => {
  it("records the exact draft version that may adopt delivery and clears it on scope or policy changes", () => {
    const sites = institutions.map(site => ({ ...site, origin: "https://canvas.strayer.edu" }));
    const entry = create(create(assigned()), secondId, 22);
    entry.workflow.recipe.steps = [{ kind: "rubricFromReport", target: "Report", timeSec: 0 }, { kind: "generateFeedback", target: "Feedback", timeSec: 1 }];
    const queue = { source: "strayer-needs-grading", courseCode: "CIS376", sections: "all", assignment: "all-assignments", weeks: [], policy: "existing-and-new" };
    const configure = { action: "setWorkflowQueue", queue, expectedVersion: 1 };
    const ready = editWorkflowEntry(entry, configure, sites);
    const canvasDelivery = { kind: "canvas-assessment-and-comment", protocol: 1, closeCompletedTabs: "automation-created-only" };
    const optIn = { action: "setCanvasDelivery", workflowId, expectedVersion: 2, canvasDelivery };
    const enabled = editWorkflowEntry(ready, optIn, sites);
    expect(enabled.workflow).toMatchObject({ version: 3, canvasDelivery, canvasDeliveryPreviousVersion: 2 });
    expect(enabled.instances).toBe(ready.instances);
    expect(editWorkflowEntry(enabled, { ...optIn, expectedVersion: 3 }, sites)).toBe(enabled);
    fails(() => editWorkflowEntry(enabled, optIn, sites), 409);
    for (const command of [
      { ...optIn, canvasDelivery: null, expectedVersion: 3 },
      { ...configure, queue: { ...queue, sections: ["030", "033"] }, expectedVersion: 3 },
      { action: "assign", previousInstitutionIds: ["A@old"], institutionIds: ["A@old", "B@old"] },
    ]) {
      const next = editWorkflowEntry(enabled, command, sites);
      expect(next.workflow).not.toHaveProperty("canvasDeliveryPreviousVersion");
      expect(next.workflow).not.toHaveProperty("canvasDelivery");
      expect(next.instances).toBe(ready.instances);
    }
    for (const variant of [{ ...queue, policy: "one-new" }, { ...queue, assignment: "weekly-extra-credit-quiz", weeks: [1] }]) {
      const unsupported = editWorkflowEntry(entry, { ...configure, queue: variant }, sites);
      fails(() => editWorkflowEntry(unsupported, optIn, sites), 409);
    }
  });
  it("persists Canvas queue mode on one assigned institution instance and verifies it at bind time", () => {
    const sites = [{ ...institutions[0], origin: "https://canvas.rize.education" }, { ...institutions[1], origin: "https://mpcc.instructure.com" }];
    const entry = create(create(assigned()), secondId, 22);
    const scope = { workflowId, instanceId: firstId, institutionId: "A@old", expectedInstitutionRevision: 0 };
    const configure = { ...scope, action: "setCanvasReviewQueue", enabled: true, previous: false };
    const bind = { ...scope, action: "bindInstance", windowId: 11, bindingToken: secondId };
    fails(() => editWorkflowEntry(entry, configure, institutions), 400);
    const configured = editWorkflowEntry(entry, configure, sites);
    expect(configured.instances[0].canvasReviewQueue).toBe(true);
    expect(configured.instances[1].canvasReviewQueue).toBeUndefined();
    expect(editWorkflowEntry(configured, configure, sites)).toBe(configured);
    fails(() => editWorkflowEntry(configured, bind, sites), 409);
    const bound = editWorkflowEntry(configured, { ...bind, canvasReviewQueue: true }, sites);
    fails(() => editWorkflowEntry(bound, { ...configure, enabled: false, previous: true }, sites), 409);
    const disabled = editWorkflowEntry(configured, { ...configure, enabled: false, previous: true }, sites);
    expect(disabled.instances[0].canvasReviewQueue).toBeUndefined();
    expect(editWorkflowEntry(disabled, bind, sites).instances[0].bindingToken).toBe(secondId);
  });
  it("renames workflow labels and recipe titles without changing execution version, source or bound children", () => {
    const entry = create(create(assigned()), secondId, 22);
    entry.instances[0].bindingToken = secondId;
    entry.instances[0].dedicatedWindowSession = workflowId;
    const execution = workflowExecutionRecipe(entry.workflow);
    const command = { action: "renameWorkflow", workflowId, previousName: recipe.title, name: "  CIS376 browser review  " };
    const renamed = editWorkflowEntry(entry, command, institutions);
    expect(renamed.workflow).toEqual({ ...entry.workflow, title: "CIS376 browser review", recipe: { ...entry.workflow.recipe, title: "CIS376 browser review" }, executionTitle: recipe.title });
    expect(renamed.instances).toBe(entry.instances);
    expect(workflowExecutionRecipe(renamed.workflow)).toEqual(execution);
    expect(editWorkflowEntry(renamed, command, institutions)).toBe(renamed);
    const again = editWorkflowEntry(renamed, { ...command, previousName: renamed.workflow.title, name: "Evidence browser" }, institutions);
    expect(again.workflow.executionTitle).toBe(recipe.title);
    expect(workflowExecutionRecipe(again.workflow)).toEqual(execution);
    expect(entry.workflow.title).toBe(recipe.title);
    fails(() => editWorkflowEntry(renamed, { ...command, name: "Stale rename" }, institutions), 409);
    fails(() => editWorkflowEntry(entry, { ...command, workflowId: secondId }, institutions), 404);
  });
  it("renames one execution-bound browser with name CAS while preserving workflow, identity and sibling metadata", () => {
    const entry = create(create(assigned()), secondId, 22);
    Object.assign(entry.instances[0], { institutionRevision: 4, bindingToken: secondId, dedicatedWindowSession: workflowId });
    const command = { action: "renameInstance", workflowId, instanceId: firstId, previousName: "Review", name: "  CIS110 sections 30 and 33  " };
    const renamed = editWorkflowEntry(entry, command, institutions);
    expect(renamed.workflow).toBe(entry.workflow);
    expect(renamed.instances[0]).toEqual({ ...entry.instances[0], name: "CIS110 sections 30 and 33" });
    expect(renamed.instances[1]).toBe(entry.instances[1]);
    expect(editWorkflowEntry(renamed, command, institutions)).toBe(renamed);
    fails(() => editWorkflowEntry(renamed, { ...command, name: "Stale browser" }, institutions), 409);
    fails(() => editWorkflowEntry(entry, { ...command, instanceId: workflowId }, institutions), 404);
  });
  it("validates rename commands before changing stored labels or execution titles", () => {
    const entry = create(assigned());
    for (const action of ["renameWorkflow", "renameInstance"]) {
      const command = { action, workflowId, instanceId: firstId, previousName: action === "renameWorkflow" ? recipe.title : "Review", name: "New browser" };
      for (const name of [null, undefined, "", " ", "A".repeat(121), "Bad\nname", 5]) fails(() => editWorkflowEntry(entry, { ...command, name }, institutions), 400);
      fails(() => editWorkflowEntry(entry, { ...command, previousName: null }, institutions), 400);
      const { previousName, ...missing } = command; void previousName;
      fails(() => editWorkflowEntry(entry, missing, institutions), 400);
    }
    fails(() => editWorkflowEntry(entry, { action: "renameWorkflow", workflowId, previousName: recipe.title, name: "https://private.test" }, institutions), 400);
    expect(entry.workflow.executionTitle).toBeUndefined();
    expect(entry.workflow.title).toBe(recipe.title);
  });
  it("edits saved queue settings with optimistic version checks while preserving source, siblings and archives", () => {
    const entry = create(create(assigned()), secondId, 22);
    entry.workflow.recipe.steps = [{ kind: "rubricFromReport", target: "Course report", timeSec: 0 }, { kind: "generateFeedback", target: "Generate Feedback", timeSec: 1 }];
    entry.workflow.sourceRecordingId = firstId;
    entry.workflow.sourceRecordingName = "original.webm";
    const queue = { source: "strayer-needs-grading", courseCode: " cis376 ", sections: "all", assignment: "weekly-extra-credit-quiz", weeks: [3, 1], policy: "one-new" };
    const command = { action: "setWorkflowQueue", expectedVersion: 1, queue };
    const edited = editWorkflowEntry(entry, command, institutions);
    expect(edited.workflow).toEqual({ ...entry.workflow, version: 2, url: "https://fac.strayer.edu/grading/needs-grading", recipe: { ...entry.workflow.recipe, queue: { ...queue, courseCode: "CIS376", weeks: [1, 3] } } });
    expect(edited.instances).toBe(entry.instances);
    fails(() => editWorkflowEntry(edited, command, institutions), 409);
    fails(() => editWorkflowEntry(entry, { ...command, expectedVersion: undefined }, institutions), 400);
    fails(() => editWorkflowEntry(entry, { ...command, queue: { ...queue, weeks: [0] } }, institutions), 400);
    const cleared = editWorkflowEntry(edited, { action: "setWorkflowQueue", expectedVersion: 2, queue: null }, institutions);
    expect(cleared.workflow.version).toBe(3);
    expect(cleared.workflow.recipe).toEqual(entry.workflow.recipe);
    expect(cleared.instances).toBe(entry.instances);
    const custom = { ...entry, workflow: { ...entry.workflow, url: "https://canvas.strayer.edu/" } };
    expect(editWorkflowEntry(custom, command, institutions).workflow.url).toBe(custom.workflow.url);
    expect(editWorkflowEntry(null, { action: "saveWorkflow", id: workflowId, recipe: edited.workflow.recipe }, institutions).workflow.url).toBe("https://fac.strayer.edu/grading/needs-grading");
    fails(() => editWorkflowEntry(saved(), command, institutions), 400);
  });
  it("explicitly disconnects only idle dedicated previews and invalidates delayed opens without changing school or siblings", () => {
    const entry = create(create(assigned()), secondId, 22);
    entry.workflow.url = "https://example.test/";
    entry.instances[0].dedicatedWindowSession = workflowId;
    const disconnect = { action: "disconnectWorkflowWindow", instanceId: firstId, institutionId: "A@old", expectedInstitutionRevision: 0, previousWindowId: 11, previousDedicatedWindowSession: workflowId };
    for (const override of [{ previousWindowId: 22 }, { previousDedicatedWindowSession: secondId }, { expectedInstitutionRevision: 1 }, { institutionId: "B@old" }]) fails(() => editWorkflowEntry(entry, { ...disconnect, ...override }, institutions), 409);
    fails(() => editWorkflowEntry(create(assigned()), disconnect, institutions), 409);
    const bound = editWorkflowEntry(entry, { action: "bindInstance", instanceId: firstId, windowId: 11, bindingToken: secondId }, institutions);
    fails(() => editWorkflowEntry(bound, disconnect, institutions), 409);
    const cleared = editWorkflowEntry(entry, disconnect, institutions);
    expect(cleared.instances[0]).toEqual({ ...entry.instances[0], windowId: null, dedicatedWindowSession: undefined, institutionRevision: 1 });
    expect(cleared.instances[1]).toBe(entry.instances[1]);
    expect(editWorkflowEntry(cleared, disconnect, institutions)).toBe(cleared);
    const open = { action: "claimWorkflowWindow", instanceId: firstId, institutionId: "A@old", expectedInstitutionRevision: 0, url: entry.workflow.url, windowId: 33, dedicatedWindowSession: secondId, previousWindowId: null, previousDedicatedWindowSession: null };
    fails(() => editWorkflowEntry(cleared, open, institutions), 409);
    expect(editWorkflowEntry(cleared, { ...open, expectedInstitutionRevision: 1 }, institutions).instances[0].windowId).toBe(33);
  });
  it("rejects delayed manual selection and execution binds after a school change while accepting legacy revision-zero clients", () => {
    const both = editWorkflowEntry(assigned(), { action: "assign", institutionIds: ["A@old", "B@old"], previousInstitutionIds: ["A@old"] }, institutions);
    const entry = editWorkflowEntry(both, { action: "createInstance", id: firstId, institutionId: "A@old", windowId: null }, institutions);
    const manual = { action: "updateInstance", instanceId: firstId, previousWindowId: null, windowId: 11 };
    expect(editWorkflowEntry(entry, manual, institutions).instances[0].windowId).toBe(11);
    fails(() => editWorkflowEntry(entry, { ...manual, institutionId: "B@old", expectedInstitutionRevision: 0 }, institutions), 409);
    const moved = editWorkflowEntry(entry, { action: "setInstanceInstitution", instanceId: firstId, previousInstitutionId: "A@old", institutionId: "B@old", expectedInstitutionRevision: 0, previousWindowId: null, previousDedicatedWindowSession: null }, institutions);
    fails(() => editWorkflowEntry(moved, manual, institutions), 409);
    fails(() => editWorkflowEntry(moved, { ...manual, institutionId: "A@old", expectedInstitutionRevision: 0 }, institutions), 409);
    const scoped = { institutionId: "B@old", expectedInstitutionRevision: 1 };
    const selected = editWorkflowEntry(moved, { ...manual, ...scoped }, institutions);
    const bind = { action: "bindInstance", instanceId: firstId, windowId: 11, bindingToken: secondId };
    fails(() => editWorkflowEntry(selected, bind, institutions), 409);
    fails(() => editWorkflowEntry(selected, { ...bind, institutionId: "A@old", expectedInstitutionRevision: 0 }, institutions), 409);
    expect(editWorkflowEntry(selected, { ...bind, ...scoped }, institutions).instances[0].bindingToken).toBe(secondId);
  });
  it("reassigns an idle preview atomically without transferring its window or changing sibling rows", () => {
    const both = editWorkflowEntry(assigned(), { action: "assign", institutionIds: ["A@old", "B@old"], previousInstitutionIds: ["A@old"] }, institutions);
    const entry = create(create(both), secondId, 22);
    entry.workflow.url = "https://example.test/";
    entry.instances[0].dedicatedWindowSession = workflowId;
    const command = { action: "setInstanceInstitution", instanceId: firstId, previousInstitutionId: "A@old", institutionId: "B@old", expectedInstitutionRevision: 0, previousWindowId: 11, previousDedicatedWindowSession: workflowId };
    const changed = editWorkflowEntry(entry, command, institutions);
    expect(changed.instances[0]).toEqual({ ...entry.instances[0], institutionId: "B@old", institutionRevision: 1, windowId: null, dedicatedWindowSession: undefined });
    expect(changed.instances[1]).toBe(entry.instances[1]);
    expect(editWorkflowEntry(changed, command, institutions)).toBe(changed);
    expect(entry.instances[0].windowId).toBe(11);
    const returned = editWorkflowEntry(changed, { ...command, previousInstitutionId: "B@old", institutionId: "A@old", expectedInstitutionRevision: 1, previousWindowId: null, previousDedicatedWindowSession: null }, institutions);
    expect(returned.instances[0].institutionRevision).toBe(2);
    fails(() => editWorkflowEntry(returned, { action: "claimWorkflowWindow", instanceId: firstId, institutionId: "A@old", expectedInstitutionRevision: 0, url: entry.workflow.url, windowId: 33, dedicatedWindowSession: secondId, previousWindowId: null, previousDedicatedWindowSession: null }, institutions), 409);
    fails(() => editWorkflowEntry(returned, command, institutions), 409);
  });
  it("protects school changes against stale windows, foreign assignments and execution bindings", () => {
    const both = editWorkflowEntry(assigned(), { action: "assign", institutionIds: ["A@old", "B@old"], previousInstitutionIds: ["A@old"] }, institutions);
    const entry = create(both);
    const command = { action: "setInstanceInstitution", instanceId: firstId, previousInstitutionId: "A@old", institutionId: "B@old", expectedInstitutionRevision: 0, previousWindowId: 11, previousDedicatedWindowSession: null };
    for (const override of [{ previousInstitutionId: "stale" }, { expectedInstitutionRevision: 1 }, { previousWindowId: 12 }, { previousDedicatedWindowSession: workflowId }, { institutionId: "foreign" }]) fails(() => editWorkflowEntry(entry, { ...command, ...override }, institutions), 409);
    fails(() => editWorkflowEntry(entry, command, institutions.slice(0, 1)), 409);
    fails(() => editWorkflowEntry(create(assigned()), command, institutions), 409);
    fails(() => editWorkflowEntry(entry, { ...command, previousWindowId: undefined }, institutions), 400);
    const bound = editWorkflowEntry(entry, { action: "bindInstance", instanceId: firstId, windowId: 11, bindingToken: workflowId }, institutions);
    fails(() => editWorkflowEntry(bound, command, institutions), 409);
    expect(editWorkflowEntry(entry, command, institutions).instances[0].windowId).toBeNull();
  });
  it("atomically claims a child window independently of execution and permits only confirmed-closed CAS reopen", () => {
    const created = editWorkflowEntry(assigned(), { action: "createInstance", id: firstId, institutionId: "A@old", windowId: null }, institutions);
    const entry = editWorkflowEntry(created, { action: "setWorkflowUrl", previousUrl: null, url: "https://example.test" }, institutions);
    const claim = { action: "claimWorkflowWindow", institutionId: "A@old", expectedInstitutionRevision: 0, instanceId: firstId, url: "https://example.test/", windowId: 31, dedicatedWindowSession: secondId, previousWindowId: null, previousDedicatedWindowSession: null };
    const opened = editWorkflowEntry(entry, claim, institutions);
    expect(opened.instances[0]).toMatchObject({ windowId: 31, dedicatedWindowSession: secondId });
    expect(opened.instances[0].bindingToken).toBeUndefined();
    expect(editWorkflowEntry(opened, claim, institutions)).toBe(opened);
    fails(() => editWorkflowEntry(opened, { ...claim, windowId: 32 }, institutions), 409);
    const reopen = { ...claim, windowId: 32, dedicatedWindowSession: workflowId, previousWindowId: 31, previousDedicatedWindowSession: secondId };
    fails(() => editWorkflowEntry(opened, reopen, institutions), 409);
    const reopened = editWorkflowEntry(opened, { ...reopen, previousWindowClosed: true }, institutions);
    expect(reopened.instances[0]).toMatchObject({ windowId: 32, dedicatedWindowSession: workflowId });
    fails(() => editWorkflowEntry(reopened, { action: "updateInstance", instanceId: firstId, previousWindowId: 32, windowId: null }, institutions), 409);
  });
  it("refuses dedicated claims over manual or execution-bound windows, stale URLs and removed institutions", () => {
    const withUrl = (entry: WorkflowEntry) => editWorkflowEntry(entry, { action: "setWorkflowUrl", previousUrl: null, url: "https://example.test" }, institutions);
    const manual = withUrl(create(assigned()));
    const claim = { action: "claimWorkflowWindow", institutionId: "A@old", expectedInstitutionRevision: 0, instanceId: firstId, url: "https://example.test/", windowId: 31, dedicatedWindowSession: secondId, previousWindowId: null, previousDedicatedWindowSession: null };
    fails(() => editWorkflowEntry(manual, claim, institutions), 409);
    const fresh = withUrl(editWorkflowEntry(assigned(), { action: "createInstance", id: firstId, institutionId: "A@old", windowId: null }, institutions));
    fails(() => editWorkflowEntry(fresh, { ...claim, url: "https://changed.test" }, institutions), 409);
    fails(() => editWorkflowEntry(fresh, claim, []), 409);
    const opened = editWorkflowEntry(fresh, claim, institutions);
    const running = editWorkflowEntry(opened, { action: "bindInstance", instanceId: firstId, windowId: 31, bindingToken: workflowId }, institutions);
    fails(() => editWorkflowEntry(running, { ...claim, windowId: 32, previousWindowId: 31, previousDedicatedWindowSession: secondId, previousWindowClosed: true }, institutions), 409);
  });
  it("normalizes optional bookmarks without changing their path, query or fragment meaning", () => {
    expect(normalizeWorkflowUrl(" HTTPS://Example.COM:443/a/../course?q=one%20two#section ")).toBe("https://example.com/course?q=one%20two#section");
    expect(normalizeWorkflowUrl("http://example.com:80")).toBe("http://example.com/");
    for (const value of [undefined, null, "", "   "]) expect(normalizeWorkflowUrl(value)).toBeNull();
  });
  it.each(["javascript:alert(1)", "data:text/html,test", "file:///tmp/file", "//example.com", "example.com", "https:example.com",
    "https://user:secret@example.com", "https://user@example.com", "https://example.com\\other", "https://exa\nmple.com",
    "https://example.com/\u0000", "https://example.com/\u007f", "https://", 4, {}, "https://example.com/" + "a".repeat(4096),
  ])("rejects unsafe or malformed bookmark %#", url => fails(() => normalizeWorkflowUrl(url), 400));
  it("saves an initial bookmark and retries its canonical form without duplication", () => {
    const command = { action: "saveWorkflow", id: workflowId, recipe, url: "https://EXAMPLE.com:443" };
    const entry = editWorkflowEntry(null, command, institutions);
    expect(entry.workflow.url).toBe("https://example.com/");
    expect(editWorkflowEntry(entry, { ...command, url: "https://example.com/" }, institutions)).toBe(entry);
    fails(() => editWorkflowEntry(entry, { ...command, url: "https://different.test" }, institutions), 409);
  });
  it("sets, updates and clears the bookmark without changing recipes, versions, assignments or instances", () => {
    const entry = create(assigned());
    const command = { action: "setWorkflowUrl", previousUrl: null, url: "https://EXAMPLE.com:443" };
    const linked = editWorkflowEntry(entry, command, institutions);
    expect(linked.workflow).toEqual({ ...entry.workflow, url: "https://example.com/" });
    expect(linked.instances).toBe(entry.instances);
    expect(editWorkflowEntry(linked, command, institutions)).toBe(linked);
    const changed = editWorkflowEntry(linked, { ...command, previousUrl: "https://example.com", url: "http://example.com/course" }, institutions);
    expect(changed.workflow.url).toBe("http://example.com/course");
    const cleared = editWorkflowEntry(changed, { action: "setWorkflowUrl", previousUrl: "http://example.com/course", url: " " }, institutions);
    expect(cleared.workflow.url).toBeNull();
    expect(entry.workflow.url).toBeNull();
  });
  it("rejects stale bookmark replacement and incomplete commands without losing the existing value", () => {
    const linked = editWorkflowEntry(saved(), { action: "setWorkflowUrl", previousUrl: null, url: "https://first.test" }, institutions);
    fails(() => editWorkflowEntry(linked, { action: "setWorkflowUrl", previousUrl: null, url: "https://second.test" }, institutions), 409);
    fails(() => editWorkflowEntry(linked, { action: "setWorkflowUrl", previousUrl: null, url: null }, institutions), 409);
    for (const command of [{ action: "setWorkflowUrl", url: null }, { action: "setWorkflowUrl", previousUrl: "https://first.test" }]) {
      fails(() => editWorkflowEntry(linked, command, institutions), 400);
    }
    expect(linked.workflow.url).toBe("https://first.test/");
  });
  it("saves unassigned despite same LMS origins and leaves new institutions unassigned", () => {
    const entry = saved();
    expect(entry.workflow.assignmentInstitutionIds).toEqual([]);
    expect(entry.instances).toEqual([]);
    const next = editWorkflowEntry(entry, { action: "assign", institutionIds: ["A@old"], previousInstitutionIds: [] },
      [...institutions, { id: "C@new", label: "Gamma", origin: "https://shared.test" }]);
    expect(next.workflow.assignmentInstitutionIds).toEqual(["A@old"]);
    expect(next.instances).toEqual([]);
    expect(entry.workflow.assignmentInstitutionIds).toEqual([]);
  });
  it("applies explicit bulk selection once and protects against stale assignment replacement", () => {
    const original = saved();
    const next = editWorkflowEntry(original, { action: "assign", institutionIds: ["B@old", "A@old", "A@old"], previousInstitutionIds: [] }, institutions);
    expect(next.workflow.assignmentInstitutionIds).toEqual(["A@old", "B@old"]);
    expect(editWorkflowEntry(next, { action: "assign", institutionIds: ["B@old", "A@old"], previousInstitutionIds: [] }, institutions)).toBe(next);
    fails(() => editWorkflowEntry(next, { action: "assign", institutionIds: [], previousInstitutionIds: [] }, institutions), 409);
  });
  it("allows independent same-name instances at the same institution and distinct windows", () => {
    const one = create(assigned());
    const two = create(one, secondId, 22);
    expect(two.instances.map(i => [i.id, i.windowId])).toEqual([[firstId, 11], [secondId, 22]]);
    const changed = editWorkflowEntry(two, { action: "updateInstance", instanceId: firstId, previousWindowId: 11, windowId: 33 }, institutions);
    expect(changed.instances.map(i => i.windowId)).toEqual([33, 22]);
    expect(two.instances.map(i => i.windowId)).toEqual([11, 22]);
    const removed = editWorkflowEntry(changed, { action: "removeInstance", instanceId: firstId }, institutions);
    expect(removed.instances.map(i => i.id)).toEqual([secondId]);
  });
  it("deduplicates retried instance creation and rejects reused IDs with different properties", () => {
    const entry = create(assigned());
    expect(create(entry)).toBe(entry);
    fails(() => create(entry, firstId, 12), 409);
    expect(entry.instances).toHaveLength(1);
  });
  it("accepts repeated window updates but rejects conflicting stale writes", () => {
    const entry = create(assigned());
    const command = { action: "updateInstance", instanceId: firstId, previousWindowId: 11, windowId: 33 };
    const changed = editWorkflowEntry(entry, command, institutions);
    expect(editWorkflowEntry(changed, command, institutions)).toBe(changed);
    fails(() => editWorkflowEntry(changed, { ...command, windowId: 44 }, institutions), 409);
  });
  it("binds one instance idempotently to its selected window and Chrome session", () => {
    const entry = create(assigned());
    const command = { action: "bindInstance", instanceId: firstId, windowId: 11, bindingToken: secondId };
    const bound = editWorkflowEntry(entry, command, institutions);
    expect(bound.instances[0]).toMatchObject({ id: firstId, windowId: 11, bindingToken: secondId });
    expect(editWorkflowEntry(bound, command, institutions)).toBe(bound);
    fails(() => editWorkflowEntry(bound, { ...command, bindingToken: workflowId }, institutions), 409);
    fails(() => editWorkflowEntry(bound, { ...command, windowId: 12 }, institutions), 409);
    fails(() => editWorkflowEntry(bound, { action: "updateInstance", instanceId: firstId, previousWindowId: 11, windowId: 12 }, institutions), 409);
  });
  it("cannot bind an unselected window, missing institution or malformed session token", () => {
    const entry = create(assigned());
    const command = { action: "bindInstance", instanceId: firstId, windowId: 11, bindingToken: secondId };
    fails(() => editWorkflowEntry(entry, { ...command, windowId: 12 }, institutions), 409);
    fails(() => editWorkflowEntry(entry, { ...command, bindingToken: "not-a-session" }, institutions), 400);
    fails(() => editWorkflowEntry(entry, command, []), 409);
  });
  it("does not inherit assignment on recreated institution or allow stale creation", () => {
    const entry = assigned();
    const recreated = [{ ...institutions[0], id: "A@new" }];
    for (const institutionId of ["A@old", "A@new"]) {
      fails(() => editWorkflowEntry(entry, { action: "createInstance", id: firstId, institutionId, windowId: 11 }, recreated), 409);
    }
    fails(() => editWorkflowEntry(entry, { action: "assign", institutionIds: ["A@old"], previousInstitutionIds: ["A@old"] }, recreated), 409);
  });
  it("rejects a new window binding for an instance whose institution was removed", () => {
    const entry = create(assigned());
    fails(() => editWorkflowEntry(entry, { action: "updateInstance", instanceId: firstId, previousWindowId: 11, windowId: 33 }, []), 409);
    expect(entry.instances[0].windowId).toBe(11);
  });
  it("requires assignment and prevents unassigning an institution with retained instances", () => {
    fails(() => create(saved()), 409);
    const entry = create(assigned());
    fails(() => editWorkflowEntry(entry, { action: "assign", institutionIds: [], previousInstitutionIds: ["A@old"] }, institutions), 409);
    const removed = editWorkflowEntry(entry, { action: "removeInstance", instanceId: firstId }, institutions);
    expect(editWorkflowEntry(removed, { action: "assign", institutionIds: [], previousInstitutionIds: ["A@old"] }, institutions).workflow.assignmentInstitutionIds).toEqual([]);
  });
  it("preserves idempotent recipe save and rejects silent overwrite", () => {
    const entry = saved();
    expect(editWorkflowEntry(entry, { action: "saveWorkflow", id: workflowId, recipe }, institutions)).toBe(entry);
    fails(() => editWorkflowEntry(entry, { action: "saveWorkflow", id: workflowId, recipe: { ...recipe, title: "Changed" } }, institutions), 409);
  });
  it.each([undefined, -1, 1.5, "12", Number.MAX_SAFE_INTEGER + 1])("rejects invalid window value %s", windowId => {
    fails(() => editWorkflowEntry(assigned(), { action: "createInstance", id: firstId, institutionId: "A@old", windowId }, institutions), 400);
  });
  it.each([
    { action: "mystery", instanceId: firstId },
    { action: "createInstance", id: "not-an-id", institutionId: "A@old", windowId: 11 },
    { action: "assign", institutionIds: "A@old", previousInstitutionIds: [] },
    { action: "saveWorkflow", id: workflowId, recipe: { title: "Bad", steps: [] } },
  ])("rejects invalid commands %#", command => fails(() => editWorkflowEntry(assigned(), command, institutions), 400));
});
