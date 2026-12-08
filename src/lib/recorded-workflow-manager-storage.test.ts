import { describe, expect, it } from "vitest";
import { changeWorkflowManager, getInstanceScope, getWorkflowManager, getWorkflowWindowScope, managerInstitutions } from "./recorded-workflow-manager-storage";
import { queuePaginationError, queueEvidenceReason, queueRecoveryCommand, queueRecoveryEvidence } from "./recorded-queue-recovery";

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
  it("returns the saved version transition and original execution recipe only to the bound Strayer instance", async () => {
    const { db, tables } = database();
    tables.institution_fields[0].fields = [{ id: "lmsUrl", value: "https://canvas.strayer.edu/" }];
    const queueRecipe = { title: "Assignment review", steps: [{ kind: "rubricFromReport", target: "Report", timeSec: 0 }, { kind: "generateFeedback", target: "Feedback", timeSec: 1 }],
      queue: { source: "strayer-needs-grading", courseCode: "CIS110", sections: ["030", "033"], assignment: "all-assignments", weeks: [], policy: "existing-and-new" } };
    await changeWorkflowManager(db, "a", { ...save, recipe: queueRecipe });
    await changeWorkflowManager(db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    await changeWorkflowManager(db, "a", { action: "createInstance", workflowId, id: firstId, institutionId: "SCHOOL@old", windowId: 11 });
    await changeWorkflowManager(db, "a", { action: "bindInstance", workflowId, instanceId: firstId, windowId: 11, bindingToken: secondId });
    await changeWorkflowManager(db, "a", { action: "renameWorkflow", workflowId, previousName: queueRecipe.title, name: "Sections 30 and 33" });
    const optIn = { action: "setCanvasDelivery", workflowId, expectedVersion: 1, canvasDelivery: { kind: "canvas-assessment-and-comment", protocol: 1, closeCompletedTabs: "automation-created-only" } };
    await changeWorkflowManager(db, "a", optIn);
    expect(await getInstanceScope(db, "a", workflowId, firstId, true)).toMatchObject({ workflowVersion: 2, canvasDeliveryPreviousVersion: 1,
      canvasDelivery: optIn.canvasDelivery, executionRecipe: queueRecipe, institutionId: "SCHOOL@old", windowId: 11, bindingToken: secondId });
    await expect(getInstanceScope(db, "b", workflowId, firstId, true)).rejects.toMatchObject({ status: 404 });
    const entry = tables.recording_account_state[0].value as { workflow: Record<string, unknown> };
    entry.workflow.canvasDeliveryPreviousVersion = 2;
    await expect(getInstanceScope(db, "a", workflowId, firstId)).rejects.toThrow("Unreadable saved workflow");
    delete entry.workflow.canvasDeliveryPreviousVersion;
    expect(await getInstanceScope(db, "a", workflowId, firstId)).not.toHaveProperty("executionRecipe");
    await changeWorkflowManager(db, "a", { ...optIn, expectedVersion: 2, canvasDelivery: null });
    expect(await getInstanceScope(db, "a", workflowId, firstId)).not.toHaveProperty("canvasDelivery");
  });
  it("persists cosmetic workflow and browser renames through account CAS without changing authorization or execution identity", async () => {
    const fixture = database();
    await changeWorkflowManager(fixture.db, "a", save);
    await changeWorkflowManager(fixture.db, "b", save);
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    await changeWorkflowManager(fixture.db, "a", { action: "setWorkflowUrl", workflowId, previousUrl: null, url: "https://shared.test/workflow" });
    for (const [id, windowId] of [[firstId, 11], [secondId, 22]] as const) {
      await changeWorkflowManager(fixture.db, "a", { action: "createInstance", workflowId, id, institutionId: "SCHOOL@old", name: "Review", windowId });
    }
    await changeWorkflowManager(fixture.db, "a", { action: "bindInstance", workflowId, instanceId: firstId, windowId: 11, bindingToken: secondId });
    const before = await getWorkflowManager(fixture.db, "a");
    const accountB = await getWorkflowManager(fixture.db, "b");
    const authorization = await getInstanceScope(fixture.db, "a", workflowId, firstId, true);
    const window = await getWorkflowWindowScope(fixture.db, "a", workflowId, firstId);
    const workflowCommand = { action: "renameWorkflow", workflowId, previousName: recipe.title, name: "CIS376 browser review" };
    const instanceCommand = { action: "renameInstance", workflowId, instanceId: firstId, previousName: "Review", name: "CIS110 browser" };
    fixture.failClaims(1);
    await Promise.all([changeWorkflowManager(fixture.db, "a", workflowCommand), changeWorkflowManager(fixture.db, "a", instanceCommand)]);
    const renamed = await getWorkflowManager(fixture.db, "a");
    expect(renamed.workflows[0]).toEqual({ ...before.workflows[0], title: workflowCommand.name, recipe: { ...before.workflows[0].recipe, title: workflowCommand.name }, executionTitle: recipe.title });
    expect(renamed.instances).toEqual(before.instances.map(instance => instance.id === firstId ? { ...instance, name: instanceCommand.name } : instance));
    expect(await getInstanceScope(fixture.db, "a", workflowId, firstId, true)).toEqual(authorization);
    expect(await getWorkflowWindowScope(fixture.db, "a", workflowId, firstId)).toEqual(window);
    expect(await getWorkflowManager(fixture.db, "b")).toEqual(accountB);
    const writes = fixture.writeCount();
    await changeWorkflowManager(fixture.db, "a", workflowCommand);
    await changeWorkflowManager(fixture.db, "a", instanceCommand);
    expect(fixture.writeCount()).toBe(writes);
    await expect(changeWorkflowManager(fixture.db, "a", { ...workflowCommand, name: "Lost update" })).rejects.toMatchObject({ status: 409 });
    await expect(changeWorkflowManager(fixture.db, "a", { ...instanceCommand, name: "Lost browser" })).rejects.toMatchObject({ status: 409 });
    expect(fixture.writeCount()).toBe(writes);
    await expect(changeWorkflowManager(fixture.db, "b", instanceCommand)).rejects.toMatchObject({ status: 404 });
    expect(await getWorkflowManager(fixture.db, "b")).toEqual(accountB);
  });
  it("validates persisted execution titles without requiring the optional field on legacy saved workflows", async () => {
    const fixture = database();
    await changeWorkflowManager(fixture.db, "a", save);
    expect((await getWorkflowManager(fixture.db, "a")).workflows[0].executionTitle).toBeUndefined();
    const entry = fixture.tables.recording_account_state[0].value as { workflow: Row };
    for (const executionTitle of [null, "", "A".repeat(121), "https://private.test", 3]) {
      entry.workflow.executionTitle = executionTitle;
      await expect(getWorkflowManager(fixture.db, "a")).rejects.toThrow("Unreadable saved workflow");
    }
    entry.workflow.executionTitle = recipe.title;
    expect((await getWorkflowManager(fixture.db, "a")).workflows[0].executionTitle).toBe(recipe.title);
  });
  it("saves a separate CIS110 selected-section workflow without changing the CIS376 workflow or its instance", async () => {
    const fixture = database();
    const queueRecipe = { title: "CIS376 assignment review", steps: [{ kind: "rubricFromReport", target: "Assignment rubric and current submitted work", timeSec: 0 }, { kind: "generateFeedback", target: "Generate Feedback", timeSec: 1 }],
      queue: { source: "strayer-needs-grading", courseCode: "CIS376", sections: "all", assignment: "all-assignments", weeks: [], policy: "existing-and-new" } };
    await changeWorkflowManager(fixture.db, "a", { ...save, recipe: queueRecipe });
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    await changeWorkflowManager(fixture.db, "a", { action: "createInstance", workflowId, id: firstId, institutionId: "SCHOOL@old", windowId: 11 });
    const original = await getWorkflowManager(fixture.db, "a");
    const separate = { ...queueRecipe, title: "CIS110 sections 30 and 33 assignment review", queue: { ...queueRecipe.queue, courseCode: "CIS110", sections: ["033", "030"] } };
    await changeWorkflowManager(fixture.db, "a", { ...save, id: sourceId, recipe: JSON.parse(JSON.stringify(separate)) });
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId: sourceId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    await changeWorkflowManager(fixture.db, "a", { action: "createInstance", workflowId: sourceId, id: secondId, institutionId: "SCHOOL@old", windowId: 22 });
    await changeWorkflowManager(fixture.db, "a", { action: "bindInstance", workflowId: sourceId, instanceId: secondId, windowId: 22, bindingToken: sourceId });
    const restored = await getWorkflowManager(fixture.db, "a");
    expect(restored.workflows.find(workflow => workflow.id === workflowId)).toEqual(original.workflows[0]);
    expect(restored.instances.find(instance => instance.id === firstId)).toEqual(original.instances[0]);
    expect(restored.workflows.find(workflow => workflow.id === sourceId)).toMatchObject({ version: 1, recipe: { queue: { courseCode: "CIS110", sections: ["030", "033"], assignment: "all-assignments", weeks: [] } } });
    expect(await getInstanceScope(fixture.db, "a", sourceId, secondId)).toMatchObject({ windowId: 22, queueConfig: { courseCode: "CIS110", sections: ["030", "033"] } });
    expect((await getWorkflowManager(fixture.db, "b")).workflows).toEqual([]);
  });
  it("persists normalized queue edits in account storage, protects revisions, and returns validated runner authorization", async () => {
    const fixture = database();
    const queueRecipe = { title: "Review course evidence", steps: [{ kind: "rubricFromReport", target: "Course report", timeSec: 0 }, { kind: "generateFeedback", target: "Generate Feedback", timeSec: 1 }] };
    await changeWorkflowManager(fixture.db, "a", { ...save, recipe: queueRecipe });
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    await changeWorkflowManager(fixture.db, "a", { action: "createInstance", workflowId, id: firstId, institutionId: "SCHOOL@old", windowId: 11 });
    await changeWorkflowManager(fixture.db, "a", { action: "bindInstance", workflowId, instanceId: firstId, windowId: 11, bindingToken: secondId });
    const before = await getWorkflowManager(fixture.db, "a");
    const queue = { source: "strayer-needs-grading", courseCode: " cis376 ", sections: "all", assignment: "weekly-extra-credit-quiz", weeks: [3, 1], policy: "existing-and-new" };
    const edit = { action: "setWorkflowQueue", workflowId, expectedVersion: 1, queue };
    await changeWorkflowManager(fixture.db, "a", edit);
    const after = await getWorkflowManager(fixture.db, "a");
    expect(after.instances).toEqual(before.instances);
    expect(after.workflows[0]).toMatchObject({ version: 2, recipe: { queue: { ...queue, courseCode: "CIS376", weeks: [1, 3] } } });
    expect(await getInstanceScope(fixture.db, "a", workflowId, firstId)).toMatchObject({ workflowVersion: 2, queueConfig: after.workflows[0].recipe.queue });
    await expect(changeWorkflowManager(fixture.db, "a", edit)).rejects.toMatchObject({ status: 409 });
    await expect(changeWorkflowManager(fixture.db, "a", { ...edit, expectedVersion: 2, queue: { ...queue, weeks: [100] } })).rejects.toMatchObject({ status: 400 });
    expect((await getWorkflowManager(fixture.db, "a")).workflows[0].version).toBe(2);
    await changeWorkflowManager(fixture.db, "a", { ...edit, expectedVersion: 2, queue: { ...queue, assignment: "all-assignments", weeks: [] } });
    expect(await getInstanceScope(fixture.db, "a", workflowId, firstId)).toMatchObject({ workflowVersion: 3, queueConfig: { ...queue, courseCode: "CIS376", assignment: "all-assignments", weeks: [] } });
    expect((await getWorkflowManager(fixture.db, "a")).instances).toEqual(before.instances);
    await changeWorkflowManager(fixture.db, "a", { ...edit, expectedVersion: 3, queue: null });
    expect(await getInstanceScope(fixture.db, "a", workflowId, firstId)).toMatchObject({ workflowVersion: 4, queueConfig: null });
    expect((await getWorkflowManager(fixture.db, "b")).workflows).toEqual([]);
  });
  it("recovers exactly one verified pre-dispatch FAC failure and permanently revokes the previous row's scope", async () => {
    const fixture = database();
    const { db } = fixture;
    const origin = "https://canvas.strayer.edu";
    const queueUrl = "https://fac.strayer.edu/grading/needs-grading";
    fixture.tables.institution_fields[0].fields = [{ id: "lmsUrl", value: origin }];
    const steps = [{ kind: "rubricFromReport", target: "Quiz report", timeSec: 0 }, { kind: "generateFeedback", target: "Draft", timeSec: 1 }];
    await changeWorkflowManager(db, "a", { ...save, recipe: { ...recipe, steps }, url: origin });
    await changeWorkflowManager(db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    for (const [id, name] of [[firstId, "Quiz review A"], [secondId, "Quiz review B"]]) {
      await changeWorkflowManager(db, "a", { action: "createInstance", workflowId, id, name, institutionId: "SCHOOL@old", windowId: null });
    }
    await changeWorkflowManager(db, "a", { action: "claimWorkflowWindow", workflowId, instanceId: firstId, institutionId: "SCHOOL@old",
      expectedInstitutionRevision: 0, url: origin, windowId: 11, dedicatedWindowSession: firstId, previousWindowId: null, previousDedicatedWindowSession: null });
    await changeWorkflowManager(db, "a", { action: "bindInstance", workflowId, instanceId: firstId, windowId: 11, bindingToken: secondId });
    const { instances: [first, sibling], workflows: [workflow] } = await getWorkflowManager(db, "a");
    const observed = { updatedAt: 1733946720000, tabId: 5 };
    const worker = { ...observed, state: "blocked", reason: queueEvidenceReason, status: queuePaginationError, mode: "queue", key: queueUrl,
      ownerId: "a", workflowId, instanceId: firstId, windowId: 11, institutionId: "SCHOOL@old", institutionOrigin: origin,
      bindingToken: secondId, dedicatedWindowSession: firstId, workflowVersion: 1, approvedScope: null };
    const browser = { version: "1.4.0", bindingToken: secondId };
    const command = queueRecoveryCommand(worker, "a", workflow, first, observed, browser, sourceId);
    expect(() => queueRecoveryCommand(worker, "a", workflow, first, { ...observed, updatedAt: 100 }, browser, sourceId)).toThrow();
    expect(() => queueRecoveryCommand(worker, "a", workflow, first, observed, { ...browser, version: "1.4.1" }, sourceId)).toThrow();
    expect(() => queueRecoveryCommand(worker, "a", workflow, first, observed, { ...browser, bindingToken: firstId }, sourceId)).toThrow();
    const writes = fixture.writeCount();
    for (const patch of [{ state: "idle" }, { mode: "once" }, { status: "Another error" }, { reason: "another" }, { ownerId: "b" },
      { instanceId: secondId }, { workflowVersion: 2 }, { dedicatedWindowSession: secondId }, { bindingToken: firstId },
      { institutionId: "OTHER" }, { institutionOrigin: "https://other.test" }, { key: origin }, { windowId: 22 }, { tabId: -1 },
      { approvedScope: "selected" }, { queueCandidate: {} }, { queueWeek: 2 }, { activeTabId: 7 }, { activeKey: "selected" },
      { inFlight: true }, { completedAttempt: true }, { resumeToken: "paused" }]) {
      expect(queueRecoveryEvidence({ ...worker, ...patch }, "a", workflow, first)).toBeNull();
      await expect(changeWorkflowManager(db, "a", { ...command, worker: { ...worker, ...patch } })).rejects.toMatchObject({ status: 409 });
    }
    await expect(changeWorkflowManager(db, "a", { ...command, expectedInstitutionRevision: 1 })).rejects.toMatchObject({ status: 409 });
    await expect(changeWorkflowManager(db, "a", { ...command, successorId: secondId })).rejects.toMatchObject({ status: 409 });
    await expect(changeWorkflowManager(db, "b", command)).rejects.toMatchObject({ status: 404 });
    expect(fixture.writeCount()).toBe(writes);
    await changeWorkflowManager(db, "a", command);
    await changeWorkflowManager(db, "a", command);
    expect(fixture.writeCount()).toBe(writes + 1);
    const after = await getWorkflowManager(db, "a");
    expect(after.instances).toEqual([
      { ...first, archivedQueueRun: { ...observed, successorId: sourceId, status: queuePaginationError, reason: queueEvidenceReason } },
      sibling, { id: sourceId, workflowId, institutionId: first.institutionId, name: first.name, windowId: null },
    ]);
    await expect(getInstanceScope(db, "a", workflowId, firstId)).rejects.toMatchObject({ status: 404 });
    await expect(getWorkflowWindowScope(db, "a", workflowId, firstId)).rejects.toMatchObject({ status: 404 });
    await expect(getInstanceScope(db, "a", workflowId, sourceId)).rejects.toMatchObject({ status: 404 });
    expect(await getWorkflowWindowScope(db, "a", workflowId, sourceId)).toMatchObject({ windowId: null, bindingToken: null });
    for (const action of ["removeInstance", "bindInstance", "setInstanceInstitution", "disconnectWorkflowWindow"]) {
      await expect(changeWorkflowManager(db, "a", { action, workflowId, instanceId: firstId })).rejects.toMatchObject({ status: 409 });
    }
    await expect(changeWorkflowManager(db, "a", { ...command, successorId: workflowId })).rejects.toMatchObject({ status: 409 });
    await changeWorkflowManager(db, "a", { action: "removeInstance", workflowId, instanceId: sourceId });
    await changeWorkflowManager(db, "a", command);
    await expect(changeWorkflowManager(db, "a", { action: "createInstance", workflowId, id: sourceId, institutionId: first.institutionId, windowId: null })).rejects.toMatchObject({ status: 409 });
    expect((await getWorkflowManager(db, "a")).instances.map(i => i.id)).toEqual([firstId, secondId]);
  });
  it("exposes validated institution icons only within the current owner's current directory", async () => {
    const fixture = database();
    const logo = "data:image/webp;base64,UklGRjoAAABXRUJQVlA4IC4AAADQAQCdASoBAAEAAUAmJaACdLoB+AADsAD+9Bi3/q0PlofLQ/hIf+Uq8FjdmwAA";
    const foreignLogo = "data:image/webp;base64,UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoBAAEAAUAmJaACdLoAA5gA/vUnX5vse1Ff/ucD/ucD/ucD+JAAAA==";
    fixture.tables.institution_directory_profiles[0].logo_src = logo;
    fixture.tables.institution_directory_profiles[1].logo_src = foreignLogo;
    fixture.tables.institution_directory_profiles.push({ user_id: "a", acronym: "SECOND", full_name: "Second", created_at: "old", logo_src: "data:image/svg+xml,<svg onload='alert(1)'/>" });
    const owned = await managerInstitutions(fixture.db, "a");
    expect(owned.find(i => i.id === "SCHOOL@old")?.logoSrc).toBe(logo);
    expect(owned.find(i => i.id === "SECOND@old")?.logoSrc).toBeUndefined();
    expect((await managerInstitutions(fixture.db, "b"))[0].logoSrc).toBe(foreignLogo);
    for (const invalid of [null, "https://foreign.test/private-logo.png", "data:image/webp;base64,YQ==", logo + "a".repeat(44000)]) {
      fixture.tables.institution_directory_profiles[0].logo_src = invalid;
      expect((await managerInstitutions(fixture.db, "a")).find(i => i.id === "SCHOOL@old")?.logoSrc).toBeUndefined();
    }
    fixture.tables.institution_directory_profiles[0] = { user_id: "a", acronym: "SCHOOL", full_name: "Recreated", created_at: "new" };
    const recreated = await managerInstitutions(fixture.db, "a");
    expect(recreated.some(i => i.id === "SCHOOL@old")).toBe(false);
    expect(recreated.find(i => i.id === "SCHOOL@new")?.logoSrc).toBeUndefined();
    expect(fixture.writeCount()).toBe(0);
  });
  it("persists explicit preview disconnect as one owner-scoped revision and rejects stale reconnect", async () => {
    const fixture = database();
    await changeWorkflowManager(fixture.db, "a", { ...save, url: "https://example.test/" });
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    await changeWorkflowManager(fixture.db, "a", { action: "createInstance", workflowId, id: firstId, institutionId: "SCHOOL@old", windowId: null });
    const claim = { action: "claimWorkflowWindow", workflowId, instanceId: firstId, institutionId: "SCHOOL@old", expectedInstitutionRevision: 0, url: "https://example.test/", windowId: 11, dedicatedWindowSession: firstId, previousWindowId: null, previousDedicatedWindowSession: null };
    await changeWorkflowManager(fixture.db, "a", claim);
    const disconnect = { action: "disconnectWorkflowWindow", workflowId, instanceId: firstId, institutionId: "SCHOOL@old", expectedInstitutionRevision: 0, previousWindowId: 11, previousDedicatedWindowSession: firstId };
    await expect(changeWorkflowManager(fixture.db, "b", disconnect)).rejects.toMatchObject({ status: 404 });
    const writes = fixture.writeCount();
    await changeWorkflowManager(fixture.db, "a", disconnect);
    await changeWorkflowManager(fixture.db, "a", disconnect);
    expect(fixture.writeCount()).toBe(writes + 1);
    expect(await getWorkflowWindowScope(fixture.db, "a", workflowId, firstId)).toMatchObject({ institutionRevision: 1, windowId: null, dedicatedWindowSession: null, bindingToken: null });
    await expect(changeWorkflowManager(fixture.db, "a", claim)).rejects.toMatchObject({ status: 409 });
    await changeWorkflowManager(fixture.db, "a", { ...claim, expectedInstitutionRevision: 1, windowId: 33 });
    expect((await getWorkflowWindowScope(fixture.db, "a", workflowId, firstId)).windowId).toBe(33);
  });
  it("persists independent child claims through contention and releases only the reassigned child's scope", async () => {
    const fixture = database();
    fixture.tables.institution_directory_profiles.push({ user_id: "a", acronym: "SECOND", full_name: "Second School", created_at: "old" });
    await changeWorkflowManager(fixture.db, "a", { ...save, url: "https://example.test/course" });
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId, institutionIds: ["SCHOOL@old", "SECOND@old"], previousInstitutionIds: [] });
    for (const id of [firstId, secondId]) await changeWorkflowManager(fixture.db, "a", { action: "createInstance", workflowId, id, institutionId: "SCHOOL@old", windowId: null });
    const claim = { action: "claimWorkflowWindow", workflowId, institutionId: "SCHOOL@old", expectedInstitutionRevision: 0, url: "https://example.test/course", previousWindowId: null, previousDedicatedWindowSession: null };
    await Promise.all([
      changeWorkflowManager(fixture.db, "a", { ...claim, instanceId: firstId, windowId: 11, dedicatedWindowSession: firstId }),
      changeWorkflowManager(fixture.db, "a", { ...claim, instanceId: secondId, windowId: 22, dedicatedWindowSession: secondId }),
    ]);
    const before = await getWorkflowManager(fixture.db, "a");
    expect(before.instances.map(i => i.windowId)).toEqual([11, 22]);
    const move = { action: "setInstanceInstitution", workflowId, instanceId: firstId, previousInstitutionId: "SCHOOL@old", institutionId: "SECOND@old", expectedInstitutionRevision: 0, previousWindowId: 11, previousDedicatedWindowSession: firstId };
    await changeWorkflowManager(fixture.db, "a", move);
    const after = await getWorkflowManager(fixture.db, "a");
    expect(after.instances[0]).toMatchObject({ institutionId: "SECOND@old", institutionRevision: 1, windowId: null });
    expect(after.instances[0].dedicatedWindowSession).toBeUndefined();
    expect(after.instances[1]).toEqual(before.instances[1]);
    const writes = fixture.writeCount();
    await changeWorkflowManager(fixture.db, "a", move);
    expect(fixture.writeCount()).toBe(writes);
    await expect(changeWorkflowManager(fixture.db, "b", move)).rejects.toMatchObject({ status: 404 });
    await expect(changeWorkflowManager(fixture.db, "a", { ...claim, instanceId: firstId, windowId: 33, dedicatedWindowSession: firstId })).rejects.toMatchObject({ status: 409 });
    expect(await getWorkflowWindowScope(fixture.db, "a", workflowId, firstId)).toMatchObject({ institutionId: "SECOND@old", institutionRevision: 1, windowId: null, dedicatedWindowSession: null });
  });
  it("window probe reads only the owner's current canonical bookmark and performs no writes", async () => {
    const fixture = database();
    const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    await changeWorkflowManager(fixture.db, "a", { ...save, id, url: "HTTPS://EXAMPLE.TEST/course" });
    await changeWorkflowManager(fixture.db, "a", { action: "assign", workflowId: id, institutionIds: ["SCHOOL@old"], previousInstitutionIds: [] });
    await changeWorkflowManager(fixture.db, "a", { action: "createInstance", workflowId: id, id: firstId, institutionId: "SCHOOL@old", windowId: null });
    const writes = fixture.writeCount();
    expect(await getWorkflowWindowScope(fixture.db, "a", id.toUpperCase(), firstId)).toEqual({ ownerId: "a", workflowId: id, instanceId: firstId, url: "https://example.test/course", windowId: null, bindingToken: null, dedicatedWindowSession: null, institutionId: "SCHOOL@old", institutionOrigin: "https://shared.test", institutionRevision: 0 });
    await expect(getWorkflowWindowScope(fixture.db, "b", id, firstId)).rejects.toMatchObject({ status: 404 });
    await expect(getWorkflowWindowScope(fixture.db, "a", id, secondId)).rejects.toMatchObject({ status: 404 });
    await expect(getWorkflowWindowScope(fixture.db, "a", "bad", firstId)).rejects.toMatchObject({ status: 400 });
    expect(fixture.writeCount()).toBe(writes);
    await changeWorkflowManager(fixture.db, "a", { action: "setWorkflowUrl", workflowId: id, previousUrl: "https://example.test/course", url: null });
    await expect(getWorkflowWindowScope(fixture.db, "a", id, firstId)).rejects.toMatchObject({ status: 404 });
    const row = fixture.tables.recording_account_state[0].value as { workflow: Row };
    delete row.workflow.url;
    await expect(getWorkflowWindowScope(fixture.db, "a", id, firstId)).rejects.toMatchObject({ status: 404 });
  });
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
    expect(await getInstanceScope(fixture.db, "a", workflowId, firstId)).toEqual({ ownerId: "a", windowId: 11, institutionId: "SCHOOL@old", institutionOrigin: "https://shared.test", bindingToken: secondId, workflowVersion: 1, queueConfig: null });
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
  it.each(["duplicate-instance", "unassigned-instance", "duplicate-assignment", "wrong-version", "invalid-source", "title-mismatch", "bound-without-window", "dedicated-without-window", "invalid-scope-revision"])("refuses invalid stored record %s", async corruption => {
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
    if (corruption === "dedicated-without-window") { entry.instances[0].dedicatedWindowSession = secondId; entry.instances[0].windowId = null; }
    if (corruption === "invalid-scope-revision") entry.instances[0].institutionRevision = -1;
    if (corruption === "bound-without-window") { entry.instances[0].bindingToken = secondId; entry.instances[0].windowId = null; }
    await expect(getWorkflowManager(fixture.db, "a")).rejects.toThrow("Unreadable saved workflow");
  });
});
