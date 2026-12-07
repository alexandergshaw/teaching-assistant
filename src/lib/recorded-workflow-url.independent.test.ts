import { describe, expect, it } from "vitest";
import { editWorkflowEntry, normalizeWorkflowUrl, type WorkflowEntry } from "./recorded-workflow-manager";
import { getWorkflowManager } from "./recorded-workflow-manager-storage";

const workflowId = "11111111-1111-4111-8111-111111111111";
const recipe = { title: "Independent URL verification", steps: [{ kind: "manual", target: "Inspect the current assignment", timeSec: 0 }] };
const institutions = [{ id: "school@old", label: "School", origin: "https://lms.example.edu" }];
const create = (url?: unknown) => editWorkflowEntry(null, { action: "saveWorkflow", id: workflowId, recipe, url }, institutions);
const update = (entry: WorkflowEntry, previousUrl: unknown, url: unknown) => editWorkflowEntry(entry, { action: "setWorkflowUrl", workflowId, previousUrl, url }, institutions);

// Exercise the actual persisted decoder with independently supplied rows. The
// read-only transport deliberately cannot write or execute a workflow.
async function reopen(entry: WorkflowEntry) {
  const serialized = JSON.stringify(entry);
  const db = { from(table: string) {
    const filters: [string, unknown][] = [];
    const query = {
      select() { return query; }, eq(key: string, value: unknown) { filters.push([key, value]); return query; },
      like() { return query; }, order() { return query; },
      async range() {
        expect(filters).toContainEqual(["user_id", "owner-a"]);
        return { error: null, data: table === "recording_account_state" ? [{ entry_key: `workflow-manager:${workflowId}`, value: JSON.parse(serialized) }] : [] };
      },
    };
    return query;
  } } as unknown as Parameters<typeof getWorkflowManager>[0];
  return getWorkflowManager(db, "owner-a");
}

describe("independent per-workflow bookmark URL verification", () => {
  it("creates a canonical URL and recovers it through the actual saved-record decoder", async () => {
    const entry = create(" HTTPS://Example.EDU:443/course?assignment=3#rubric ");
    expect(entry.workflow.url).toBe("https://example.edu/course?assignment=3#rubric");
    const reopened = await reopen(entry);
    expect(reopened.workflows[0].url).toBe(entry.workflow.url);
    expect(reopened.workflows[0].recipe).toEqual(recipe);
  });
  it("edits and clears only bookmark metadata while preserving instances, assignments, recipe and version", async () => {
    let entry = create("http://example.edu/first");
    entry = editWorkflowEntry(entry, { action: "assign", institutionIds: ["school@old"], previousInstitutionIds: [] }, institutions);
    entry = editWorkflowEntry(entry, { action: "createInstance", id: "22222222-2222-4222-8222-222222222222", institutionId: "school@old", name: "Untouched", windowId: 7 }, institutions);
    const snapshot = JSON.stringify(entry);
    const changed = update(entry, entry.workflow.url, "https://example.edu/second");
    expect(changed.instances).toBe(entry.instances);
    expect(changed.workflow.recipe).toBe(entry.workflow.recipe);
    expect(changed.workflow.version).toBe(entry.workflow.version);
    expect(changed.workflow.assignmentInstitutionIds).toEqual(entry.workflow.assignmentInstitutionIds);
    expect(JSON.stringify(entry)).toBe(snapshot);
    expect((await reopen(changed)).workflows[0].url).toBe("https://example.edu/second");
    const cleared = update(changed, changed.workflow.url, "   ");
    expect(cleared.workflow.url).toBeNull();
    expect((await reopen(cleared)).workflows[0].url).toBeNull();
  });
  it("reads a legacy missing URL as empty and accepts an explicit compare-and-set from null", async () => {
    const entry = create();
    delete entry.workflow.url;
    expect((await reopen(entry)).workflows[0].url).toBeNull();
    expect(update(entry, null, "https://example.edu/new").workflow.url).toBe("https://example.edu/new");
  });
  it("preserves concurrent edits and makes exact repeated updates and first-save retries idempotent", () => {
    const original = create("https://example.edu/one");
    const changed = update(original, original.workflow.url, "https://example.edu/two");
    expect(update(changed, original.workflow.url, "https://example.edu/two")).toBe(changed);
    expect(() => update(changed, original.workflow.url, "https://example.edu/three")).toThrow(/another tab/i);
    expect(editWorkflowEntry(original, { action: "saveWorkflow", id: workflowId, recipe, url: "HTTPS://EXAMPLE.EDU:443/one" }, institutions)).toBe(original);
    expect(() => editWorkflowEntry(original, { action: "saveWorkflow", id: workflowId, recipe, url: "https://example.edu/different" }, institutions)).toThrow();
  });
  it.each([undefined, null, "", "   "])("normalizes absent URL %j to null", value => {
    expect(normalizeWorkflowUrl(value)).toBeNull();
  });
  it.each([
    "javascript:alert(1)", "data:text/html,script", "file:///C:/private", "mailto:person@example.edu", "//example.edu/path",
    "example.edu/path", "https://user:password@example.edu", "https://user@example.edu", "https://example.edu/\nother",
    "\thttps://example.edu", "https://example.edu/\\other", "https://", "https://example.edu/\u007f", 42, {}, "https://example.edu/" + "a".repeat(4096),
  ])("rejects unsafe or malformed URL %j without corrupting saved state", value => {
    const entry = create("https://example.edu/safe");
    const before = JSON.stringify(entry);
    expect(() => normalizeWorkflowUrl(value)).toThrow();
    expect(() => update(entry, entry.workflow.url, value)).toThrow();
    expect(JSON.stringify(entry)).toBe(before);
  });
  it("fails closed on an unsafe URL injected into persisted data", async () => {
    const entry = create();
    entry.workflow.url = "javascript:alert(1)";
    await expect(reopen(entry)).rejects.toThrow(/Unreadable saved workflow/);
  });
});
