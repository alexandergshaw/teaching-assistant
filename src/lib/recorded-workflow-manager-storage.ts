import "server-only";
import { institutionLogoSrc } from "./institution-logo";
import { queueEvidenceReason, queuePaginationError } from "./recorded-queue-recovery";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "./supabase/types";
import { parseRecordingRecipe } from "./recording-workflow";
import { readRecordingAccountState, RecordingAccountConflict, saveRecordingAccountState } from "./recording-account-state";
import { editWorkflowEntry, managerId, normalizeWorkflowUrl, parseCanvasDelivery, supportsCanvasReviewQueue, workflowExecutionRecipe, WorkflowManagerError, type ManagedInstitution, type WorkflowEntry, type WorkflowManagerState } from "./recorded-workflow-manager";

type Client = SupabaseClient<Database>;
const namespace = "recording-tools";
const prefix = "workflow-manager:";
const pageSize = 250;

function decodeEntry(value: Json, key: string): WorkflowEntry {
  const entry = value as unknown as WorkflowEntry;
  try {
    const w = entry.workflow;
    const recipe = parseRecordingRecipe(w.recipe);
    if (w.canvasDeliveryPreviousVersion !== undefined && (!w.canvasDelivery || !Number.isSafeInteger(w.canvasDeliveryPreviousVersion) ||
      w.canvasDeliveryPreviousVersion < 1 || w.canvasDeliveryPreviousVersion + 1 !== w.version)) throw new Error("Unreadable delivery version transition.");
    if (w.executionTitle !== undefined) workflowExecutionRecipe({ recipe, executionTitle: w.executionTitle });
    if (w.canvasDelivery !== undefined) {
      if (!recipe.queue) throw new Error("Canvas delivery requires a saved queue.");
      parseCanvasDelivery(w.canvasDelivery);
    }
    const validText = (v: unknown, max: number) => typeof v === "string" && !!v.trim() && v.length <= max;
    const assigned = w.assignmentInstitutionIds;
    if (prefix + managerId(w.id) !== key || !Number.isSafeInteger(w.version) || w.version < 1 || w.title !== recipe.title ||
        (w.sourceRecordingId !== null && !managerId(w.sourceRecordingId)) ||
        (w.sourceRecordingName !== null && !validText(w.sourceRecordingName, 255)) ||
        !Array.isArray(assigned) || !assigned.every(id => validText(id, 160)) || new Set(assigned).size !== assigned.length ||
        !Array.isArray(entry.instances) || new Set(entry.instances.map(i => managerId(i.id))).size !== entry.instances.length ||
        !entry.instances.every(i => i.workflowId === w.id && (assigned.includes(i.institutionId) || !!i.archivedQueueRun) && validText(i.name, 256) &&
          (i.canvasReviewQueue === undefined || i.canvasReviewQueue === true) &&
          (i.archivedQueueRun === undefined || (!!i.bindingToken && !!i.dedicatedWindowSession && validText(i.institutionId, 160) &&
            i.archivedQueueRun.reason === queueEvidenceReason && i.archivedQueueRun.status === queuePaginationError &&
            Number.isSafeInteger(i.archivedQueueRun.tabId) && i.archivedQueueRun.tabId >= 0 && Number.isSafeInteger(i.archivedQueueRun.updatedAt) && i.archivedQueueRun.updatedAt > 0 &&
            managerId(i.archivedQueueRun.successorId) !== i.id)) &&
          (i.institutionRevision === undefined || (Number.isSafeInteger(i.institutionRevision) && i.institutionRevision >= 0 && i.institutionRevision < Number.MAX_SAFE_INTEGER)) &&
          (i.bindingToken === undefined || (i.windowId !== null && !!managerId(i.bindingToken))) &&
          (i.dedicatedWindowSession === undefined || (i.windowId !== null && !!managerId(i.dedicatedWindowSession))) &&
          (i.windowId === null || (Number.isSafeInteger(i.windowId) && i.windowId >= 0)))) throw new Error();
    return { workflow: { ...w, recipe, url: normalizeWorkflowUrl(w.url) }, instances: entry.instances };
  } catch {
    throw new Error("Unreadable saved workflow.");
  }
}

async function allPages<T>(page: (start: number, end: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const result: T[] = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await page(start, start + pageSize - 1);
    if (error || !data) throw new Error("Cannot read saved workflow data.");
    result.push(...data);
    if (data.length < pageSize) return result;
  }
}
function lmsOrigin(fields: Json | undefined) {
  if (!Array.isArray(fields)) return null;
  const field = fields.find(f => f && typeof f === "object" && !Array.isArray(f) && f.id === "lmsUrl");
  if (!field || typeof field !== "object" || Array.isArray(field) || typeof field.value !== "string") return null;
  try {
    const url = new URL(field.value);
    return url.protocol === "https:" && !url.username && !url.password ? url.origin : null;
  } catch { return null; }
}
export async function managerInstitutions(db: Client, owner: string): Promise<ManagedInstitution[]> {
  const [profiles, fields] = await Promise.all([
    allPages((a,b) => db.from("institution_directory_profiles").select("acronym,full_name,created_at,logo_src").eq("user_id", owner).order("acronym").range(a,b)),
    allPages((a,b) => db.from("institution_fields").select("acronym,fields").eq("user_id", owner).order("acronym").range(a,b)),
  ]);
  const byAcronym = new Map(fields.map(f => [f.acronym, lmsOrigin(f.fields)]));
  // Recreating a removed institution under the same acronym must not inherit its assignments.
  return profiles.map(p => {
    const logoSrc = institutionLogoSrc(p.logo_src);
    const origin = byAcronym.get(p.acronym) ?? null;
    // MPCC can keep its Microsoft sign-in bookmark while the workflow is
    // restricted to the institution's own Canvas tenant after authentication.
    const replayOrigin = p.acronym.toUpperCase() === "MPCC" && origin === "https://myapplications.microsoft.com"
      ? "https://mpcc.instructure.com" : origin;
    return { id: p.acronym + "@" + p.created_at, label: p.full_name || p.acronym, origin: replayOrigin, ...(logoSrc ? { logoSrc } : {}) };
  });
}
export async function getWorkflowManager(db: Client, ownerId: string): Promise<WorkflowManagerState> {
  const [institutions, rows] = await Promise.all([
    managerInstitutions(db, ownerId),
    allPages((a,b) => db.from("recording_account_state").select("entry_key,value").eq("user_id", ownerId)
      .eq("namespace", namespace).like("entry_key", prefix + "%").order("entry_key").range(a,b)),
  ]);
  const entries = rows.map(r => decodeEntry(r.value, r.entry_key));
  return { ownerId, institutions, workflows: entries.map(e => e.workflow), instances: entries.flatMap(e => e.instances) };
}
export async function getInstanceScope(db: Client, ownerId: string, workflowId: string, instanceId: string, includeDedicatedWindow = false) {
  const key = prefix + managerId(workflowId);
  const id = managerId(instanceId);
  const [row, institutions] = await Promise.all([readRecordingAccountState(db, ownerId, namespace, key), managerInstitutions(db, ownerId)]);
  const entry = row && decodeEntry(row.value, key);
  const instance = entry?.instances.find(i => i.id === id);
  const institution = instance && institutions.find(i => i.id === instance.institutionId);
  if (!instance?.bindingToken || instance.archivedQueueRun || !institution?.origin || !entry?.workflow.assignmentInstitutionIds.includes(institution.id)) {
    throw new WorkflowManagerError("This instance no longer has a verified assignment and window.", 404);
  }
  return { ownerId, windowId: instance.windowId, institutionId: institution.id, institutionOrigin: institution.origin, bindingToken: instance.bindingToken,
    workflowVersion: entry.workflow.version, queueConfig: entry.workflow.recipe.queue ?? null,
    ...(instance.canvasReviewQueue && supportsCanvasReviewQueue(entry.workflow, institution.origin) && { canvasReviewQueue: true }),
    ...(entry.workflow.canvasDelivery && institution.origin === "https://canvas.strayer.edu" && {
      canvasDelivery: entry.workflow.canvasDelivery,
      ...(entry.workflow.canvasDeliveryPreviousVersion !== undefined && {
        canvasDeliveryPreviousVersion: entry.workflow.canvasDeliveryPreviousVersion,
        executionRecipe: workflowExecutionRecipe(entry.workflow),
      }),
    }),
    ...(includeDedicatedWindow ? { dedicatedWindowSession: instance.dedicatedWindowSession ?? null, institutionRevision: instance.institutionRevision ?? 0 } : {}) };
}
/** Minimal authorization for a user-opened bookmark; no grading state is exposed. */
export async function getWorkflowWindowScope(db: Client, ownerId: string, workflowId: string, instanceId: string) {
  const id = managerId(workflowId);
  const childId = managerId(instanceId);
  const key = prefix + id;
  const [row, institutions] = await Promise.all([readRecordingAccountState(db, ownerId, namespace, key), managerInstitutions(db, ownerId)]);
  const entry = row && decodeEntry(row.value, key);
  const url = entry?.workflow.url;
  const instance = entry?.instances.find(child => child.id === childId);
  const institution = instance && institutions.find(candidate => candidate.id === instance.institutionId);
  if (!url || !instance || instance.archivedQueueRun || !institution || !entry?.workflow.assignmentInstitutionIds.includes(institution.id)) {
    throw new WorkflowManagerError("This instance no longer has an assigned institution and workflow URL.", 404);
  }
  return { ownerId, workflowId: id, instanceId: childId, url, windowId: instance.windowId,
    bindingToken: instance.bindingToken ?? null, dedicatedWindowSession: instance.dedicatedWindowSession ?? null,
    institutionId: institution.id, institutionOrigin: institution.origin, institutionRevision: instance.institutionRevision ?? 0 };
}
export async function changeWorkflowManager(db: Client, ownerId: string, command: Record<string, unknown>) {
  const key = prefix + managerId(command.action === "saveWorkflow" ? command.id : command.workflowId);
  const institutions = await managerInstitutions(db, ownerId);
  if (command.action === "saveWorkflow" && command.sourceRecordingId != null) {
    const sourceId = managerId(command.sourceRecordingId);
    const { data, error } = await db.from("recording_files").select("id,kind").eq("user_id", ownerId).eq("id", sourceId).maybeSingle();
    if (error) throw error;
    if (data?.kind !== "recording") throw new WorkflowManagerError("Choose a saved recording from this account.", 400);
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await readRecordingAccountState(db, ownerId, namespace, key);
    const current = row ? decodeEntry(row.value, key) : null;
    const next = editWorkflowEntry(current, command, institutions, ownerId);
    if (current === next) return;
    try {
      await saveRecordingAccountState(db, ownerId, namespace, key, next as unknown as Json, row?.revision ?? 0);
      return;
    } catch (error) {
      if (!(error instanceof RecordingAccountConflict)) throw error;
    }
  }
  throw new WorkflowManagerError("Another tab changed this workflow. Refresh and try again.", 409);
}
