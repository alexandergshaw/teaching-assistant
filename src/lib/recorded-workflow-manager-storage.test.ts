import { describe, expect, it } from "vitest";
import { changeWorkflowManager, getInstanceScope, getWorkflowManager, managerInstitutions } from "./recorded-workflow-manager-storage";

type Row = Record<string, unknown>;
type Db = Parameters<typeof changeWorkflowManager>[0];
const workflowId = "11111111-1111-4111-8111-111111111111";
const sourceId = "44444444-4444-4444-8444-444444444444";
const firstId = "22222222-2222-4222-8222-222222222222";
const secondId = "33333333-3333-4333-8333-333333333333";
const recipe = { title: "Inspect evidence", steps: [{ kind: "verify", target: "Current report", timeSec: 0 }] };
const save = { action: "saveWorkflow", id: workflowId, recipe };
const key = `workflow-manager:${workflowId}`;

// In-memory database transport only: production storage, domain and revision
// code execute unchanged. This is not hosted RLS or PostgreSQL evidence.
function database() {
  const tables: Record<string, Row[]> = {
    institution_directory_profiles: [
      { user_id: "a", acronym: "SCHOOL", full_name: "School A", created_at: "old" },
      { user_id: "b", acronym: "SCHOOL", full_name: "School B", created_at: "old" },
    ],
    institution_fields: [
      { user_id: "a", acronym: "SCHOOL", fields: [{ id: "lmsUrl", value: "https://shared.test/course", lms: "canvas" }] },
      { user_id: "b", acronym: "SCHOOL", fields: [{ id: "lmsUrl", value: "https://foreign.test/", lms: "canvas" }] },
    ],
    recording_account_state: [],
    recording_files: [{ user_id: "b", id: sourceId, kind: "recording" }],
  };
  let conflicts = 0;
  let writes = 0;
  const operations: { table: string; mode: string; filters: [string, unknown][] }[] = [];
  const db = { from(table: string) {
    let mode = "select";
    let value: Row = {};
    const filters: [string, unknown][] = [];
    let prefix: [string, string] | undefined;
    let ordering: string | undefined;
    function matches(row: Row) { return filters.every(([k, v]) => row[k] === v) && (!prefix || String(row[prefix[0]]).startsWith(prefix[1])); }
    function execute(single: boolean, range?: [number, number]) {
      operations.push({ table, mode, filters: [...filters] });
      if (mode !== "select") {
        writes++;
        if (conflicts > 0) { conflicts--; return { data: null, error: { code: "23505" } }; }
        if (mode === "insert") {
          if (tables[table].some(row => ["user_id", "namespace", "entry_key"].every(k => row[k] === value[k]))) return { data: null, error: { code: "23505" } };
          tables[table].push(structuredClone(value));
          return { data: structuredClone(value), error: null };
        }
        const target = tables[table].find(matches);
        if (!target) return { data: null, error: null };
        Object.assign(target, structuredClone(value));
        return { data: structuredClone(target), error: null };
      }
      let rows = tables[table].filter(matches);
      if (ordering) rows = rows.toSorted((a, b) => String(a[ordering!]).localeCompare(String(b[ordering!])));
      if (range) rows = rows.slice(range[0], range[1] + 1);
      return { data: structuredClone(single ? rows[0] ?? null : rows), error: null };
    }
    const query = {
      select(columns: string) { void columns; return query; },
      eq(column: string, expected: unknown) { filters.push([column, expected]); return query; },
      like(column: string, expected: string) { prefix = [column, expected.replace(/%$/, "")]; return query; },
      order(column: string) { ordering = column; return query; },
      range(start: number, end: number) { return Promise.resolve(execute(false, [start, end])); },
      maybeSingle() { return Promise.resolve(execute(true)); },
      single() { return Promise.resolve(execute(true)); },
      insert(next: Row) { mode = "insert"; value = next; return query; },
      update(next: Row) { mode = "update"; value = next; return query; },
    };
    return query;
  } } as unknown as Db;
  return { db, tables, operations, failClaims(count: number) { conflicts = count; }, writeCount: () => writes };
}

describe("recorded workflow manager persistence with real domain and CAS code", () => {
  it("persists and clears owner-scoped bookmarks while reading legacy absent URLs as null", async () => {
    const fixture = database();
    await changeWorkflowManager(fixture.db, "a", save);
    await changeWorkflowManager(fixture.db, "b", { ...save, url: "https://foreign.test/link" });
    const old = fixture.tables.recording_account_state.find(row => row.user_id === "a")!.value as { workflow: Row };
    delete old.workflow.url;
    expect((await getWorkflowManager(fixture.db, "a")).workflows[0].url).toBeNull();
    const update = { action: "setWorkflowUrl", workflowId, previousUrl: null, url: "HTTP://example.com:80/course?x=1#unit" };
    await changeWorkflowManager(fixture.db, "a", update);
    const writes = fixture.writeCount();
    await changeWorkflowManager(fixture.db, "a", update);
    expect(fixture.writeCount()).toBe(writes);
    expect((await getWorkflowManager(fixture.db, "a")).workflows[0].url).toBe("http://example.com/course?x=1#unit");
    expect((await getWorkflowManager(fixture.db, "b")).workflows[0].url).toBe("https://foreign.test/link");
    await expect(changeWorkflowManager(fixture.db, "a", { ...update, url: "https://stale.test" })).rejects.toMatchObject({ status: 409 });
    await changeWorkflowManager(fixture.db, "a", { ...update, previousUrl: "http://example.com/course?x=1#unit", url: null });
    expect((await getWorkflowManager(fixture.db, "a")).workflows[0].url).toBeNull();
  });
  it("preserves both a bookmark edit and a concurrent independent instance creation through CAS", async () => {
    const fixture = database();
    await changeWorkflowManager(fixture.db, "a", save);
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    await Promise.all([
      changeWorkflowManager(fixture.db, "a", { action: "setWorkflowUrl", workflowId, previousUrl: null, url: "https://example.com" }),
      changeWorkflowManager(fixture.db, "a", { action: "createInstance", workflowId, id: firstId, institutionId: "SCHOOL@old", windowId: 11 }),
    ]);
    const state = await getWorkflowManager(fixture.db, "a");
    expect(state.workflows[0].url).toBe("https://example.com/");
    expect(state.instances.map(instance => instance.id)).toEqual([firstId]);
    expect(state.workflows[0].version).toBe(1);
  });
  it("refuses unsafe bookmarks in commands and persisted state without exposing a clickable URL", async () => {
    const fixture = database();
    await expect(changeWorkflowManager(fixture.db, "a", { ...save, url: "javascript:alert(1)" })).rejects.toMatchObject({ status: 400 });
    expect(fixture.writeCount()).toBe(0);
    await changeWorkflowManager(fixture.db, "a", save);
    const entry = fixture.tables.recording_account_state[0].value as { workflow: Row };
    entry.workflow.url = "javascript:alert(1)";
    await expect(getWorkflowManager(fixture.db, "a")).rejects.toThrow("Unreadable saved workflow");
  });
  it("exposes only current bound owner scope and refuses unbound, foreign, removed or malformed scope", async () => {
    const fixture = database();
    await changeWorkflowManager(fixture.db, "a", save);
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    await changeWorkflowManager(fixture.db, "a", { action: "createInstance", workflowId, id: firstId, institutionId: "SCHOOL@old", name: "Private instance name", windowId: 11 });
    await expect(getInstanceScope(fixture.db, "a", workflowId, firstId)).rejects.toMatchObject({ status: 404 });
    const bind = { action: "bindInstance", workflowId, instanceId: firstId, windowId: 11, bindingToken: secondId };
    await changeWorkflowManager(fixture.db, "a", bind);
    const writes = fixture.writeCount();
    await changeWorkflowManager(fixture.db, "a", bind);
    expect(fixture.writeCount()).toBe(writes);
    expect(await getInstanceScope(fixture.db, "a", workflowId, firstId)).toEqual({ ownerId: "a", windowId: 11, institutionId: "SCHOOL@old", institutionOrigin: "https://shared.test", bindingToken: secondId });
    await expect(getInstanceScope(fixture.db, "b", workflowId, firstId)).rejects.toMatchObject({ status: 404 });
    await expect(getInstanceScope(fixture.db, "a", workflowId, secondId)).rejects.toMatchObject({ status: 404 });
    await expect(getInstanceScope(fixture.db, "a", "bad", firstId)).rejects.toMatchObject({ status: 400 });
    fixture.tables.institution_directory_profiles[0].created_at = "new";
    await expect(getInstanceScope(fixture.db, "a", workflowId, firstId)).rejects.toMatchObject({ status: 404 });
    expect(fixture.writeCount()).toBe(writes);
  });
  it("isolates accounts with identical workflow IDs through A to B to A transitions", async () => {
    const fixture = database();
    await changeWorkflowManager(fixture.db, "a", save);
    await changeWorkflowManager(fixture.db, "b", { ...save, recipe: { ...recipe, title: "B only" } });
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    for (const owner of ["a", "b", "a"]) {
      const state = await getWorkflowManager(fixture.db, owner);
      expect(state.ownerId).toBe(owner);
      expect(state.workflows.map(w => w.title)).toEqual([owner === "a" ? "Inspect evidence" : "B only"]);
      expect(state.workflows[0].assignmentInstitutionIds).toEqual(owner === "a" ? ["SCHOOL@old"] : []);
      expect(state.institutions[0].origin).toBe(owner === "a" ? "https://shared.test" : "https://foreign.test");
    }
    expect(fixture.operations.filter(op => op.mode === "select").every(op => op.filters.some(([key]) => key === "user_id"))).toBe(true);
  });
  it("rejects foreign original source IDs before persisting and permits an owned original", async () => {
    const fixture = database();
    await expect(changeWorkflowManager(fixture.db, "a", { ...save, sourceRecordingId: sourceId })).rejects.toMatchObject({ status: 400 });
    expect(fixture.writeCount()).toBe(0);
    fixture.tables.recording_files.push({ user_id: "a", id: sourceId, kind: "captioned" });
    await expect(changeWorkflowManager(fixture.db, "a", { ...save, sourceRecordingId: sourceId })).rejects.toMatchObject({ status: 400 });
    fixture.tables.recording_files.at(-1)!.kind = "recording";
    await changeWorkflowManager(fixture.db, "a", { ...save, sourceRecordingId: sourceId });
    expect((await getWorkflowManager(fixture.db, "a")).workflows[0].sourceRecordingId).toBe(sourceId);
  });
  it("deduplicates concurrent saves and merges independently created instances through CAS retry", async () => {
    const fixture = database();
    await Promise.all([changeWorkflowManager(fixture.db, "a", save), changeWorkflowManager(fixture.db, "a", save)]);
    expect(fixture.tables.recording_account_state).toHaveLength(1);
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    const create = (id: string, windowId: number) => ({ action: "createInstance", workflowId, id, institutionId: "SCHOOL@old", name: "Review", windowId });
    await Promise.all([changeWorkflowManager(fixture.db, "a", create(firstId, 11)), changeWorkflowManager(fixture.db, "a", create(secondId, 22))]);
    const state = await getWorkflowManager(fixture.db, "a");
    expect(state.instances.map(i => i.id).sort()).toEqual([firstId, secondId]);
    const writes = fixture.writeCount();
    await changeWorkflowManager(fixture.db, "a", create(secondId, 22));
    expect(fixture.writeCount()).toBe(writes);
    expect((await getWorkflowManager(fixture.db, "a")).instances).toHaveLength(2);
  });
  it("returns conflict after bounded exhausted CAS retries without a duplicate entry", async () => {
    const fixture = database(); fixture.failClaims(4);
    await expect(changeWorkflowManager(fixture.db, "a", save)).rejects.toMatchObject({ status: 409 });
    expect(fixture.writeCount()).toBe(4); expect(fixture.tables.recording_account_state).toEqual([]);
  });
  it("canonicalizes equivalent UUID spelling so a retried save cannot duplicate a workflow", async () => {
    const fixture = database();
    const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    await changeWorkflowManager(fixture.db, "a", { ...save, id });
    await changeWorkflowManager(fixture.db, "a", { ...save, id: id.toUpperCase() });
    expect((await getWorkflowManager(fixture.db, "a")).workflows.map(workflow => workflow.id)).toEqual([id]);
    expect(fixture.tables.recording_account_state).toHaveLength(1);
  });
  it("does not turn legacy recording-tool state or same-origin institutions into assignments", async () => {
    const fixture = database();
    fixture.tables.recording_account_state.push({ user_id: "a", namespace: "recording-tools", entry_key: "old-recipe", value: { recipe }, revision: 1 });
    await changeWorkflowManager(fixture.db, "a", save);
    fixture.tables.institution_directory_profiles.push({ user_id: "a", acronym: "NEW", full_name: "New", created_at: "new" });
    fixture.tables.institution_fields.push({ user_id: "a", acronym: "NEW", fields: [{ id: "lmsUrl", value: "https://shared.test/" }] });
    const state = await getWorkflowManager(fixture.db, "a");
    expect(state.workflows).toHaveLength(1); expect(state.workflows[0].assignmentInstitutionIds).toEqual([]);
    expect(state.instances).toEqual([]); expect(state.institutions).toHaveLength(2);
  });
  it("recreated institutions have a new identity and cannot use stale assignments", async () => {
    const fixture = database();
    await changeWorkflowManager(fixture.db, "a", save);
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    fixture.tables.institution_directory_profiles[0].created_at = "new";
    expect((await managerInstitutions(fixture.db, "a"))[0].id).toBe("SCHOOL@new");
    await expect(changeWorkflowManager(fixture.db, "a", { action: "createInstance", workflowId, id: firstId, institutionId: "SCHOOL@new", windowId: 11 })).rejects.toMatchObject({ status: 409 });
  });
  it("fails closed on corrupt saved entries and does not overwrite them", async () => {
    const fixture = database();
    fixture.tables.recording_account_state.push({ user_id: "a", namespace: "recording-tools", entry_key: key, value: { workflow: { id: workflowId } }, revision: 1 });
    await expect(getWorkflowManager(fixture.db, "a")).rejects.toThrow();
    await expect(changeWorkflowManager(fixture.db, "a", save)).rejects.toThrow();
    expect(fixture.writeCount()).toBe(0);
  });
  it("rejects malformed persisted instance fields before exposing a manager state", async () => {
    const fixture = database();
    await changeWorkflowManager(fixture.db, "a", save);
    const entry = fixture.tables.recording_account_state[0].value as { instances: unknown[] };
    entry.instances.push({ id: firstId, workflowId, institutionId: "SCHOOL@old", name: { private: "invalid name object" }, windowId: "not-a-window" });
    await expect(getWorkflowManager(fixture.db, "a")).rejects.toThrow();
  });
  it.each(["duplicate-instance", "unassigned-instance", "duplicate-assignment", "wrong-version", "invalid-source", "title-mismatch", "bound-without-window"])("refuses invalid stored record %s", async corruption => {
    const fixture = database();
    await changeWorkflowManager(fixture.db, "a", save);
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    await changeWorkflowManager(fixture.db, "a", { action: "createInstance", workflowId, id: firstId, institutionId: "SCHOOL@old", name: "Review", windowId: 11 });
    const entry = fixture.tables.recording_account_state[0].value as { workflow: Row; instances: Row[] };
    if (corruption === "duplicate-instance") entry.instances.push({ ...entry.instances[0] });
    if (corruption === "unassigned-instance") entry.workflow.assignmentInstitutionIds = [];
    if (corruption === "duplicate-assignment") entry.workflow.assignmentInstitutionIds = ["SCHOOL@old", "SCHOOL@old"];
    if (corruption === "wrong-version") entry.workflow.version = "one";
    if (corruption === "invalid-source") entry.workflow.sourceRecordingId = "not-an-id";
    if (corruption === "title-mismatch") entry.workflow.title = "Wrong title";
    if (corruption === "bound-without-window") { entry.instances[0].bindingToken = secondId; entry.instances[0].windowId = null; }
    await expect(getWorkflowManager(fixture.db, "a")).rejects.toThrow("Unreadable saved workflow");
  });
});
