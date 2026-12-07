import { describe, expect, it } from "vitest";
import { editWorkflowEntry, normalizeWorkflowUrl, WorkflowManagerError, type ManagedInstitution, type WorkflowEntry } from "./recorded-workflow-manager";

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
