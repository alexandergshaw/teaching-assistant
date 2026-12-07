import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "./supabase/types";
import { parseRecordingRecipe } from "./recording-workflow";
import { readRecordingAccountState, RecordingAccountConflict, saveRecordingAccountState } from "./recording-account-state";
import { editWorkflowEntry, managerId, normalizeWorkflowUrl, WorkflowManagerError, type ManagedInstitution, type WorkflowEntry, type WorkflowManagerState } from "./recorded-workflow-manager";

type Client = SupabaseClient<Database>;
const namespace = "recording-tools";
const prefix = "workflow-manager:";
const pageSize = 250;

function decodeEntry(value: Json, key: string): WorkflowEntry {
  const entry = value as unknown as WorkflowEntry;
  try {
    const w = entry.workflow;
    const recipe = parseRecordingRecipe(w.recipe);
    const validText = (v: unknown, max: number) => typeof v === "string" && !!v.trim() && v.length <= max;
    const assigned = w.assignmentInstitutionIds;
    if (prefix + managerId(w.id) !== key || w.version !== 1 || w.title !== recipe.title ||
        (w.sourceRecordingId !== null && !managerId(w.sourceRecordingId)) ||
        (w.sourceRecordingName !== null && !validText(w.sourceRecordingName, 255)) ||
        !Array.isArray(assigned) || !assigned.every(id => validText(id, 160)) || new Set(assigned).size !== assigned.length ||
        !Array.isArray(entry.instances) || new Set(entry.instances.map(i => managerId(i.id))).size !== entry.instances.length ||
        !entry.instances.every(i => i.workflowId === w.id && assigned.includes(i.institutionId) && validText(i.name, 256) &&
          (i.bindingToken === undefined || (i.windowId !== null && !!managerId(i.bindingToken))) &&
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
    allPages((a,b) => db.from("institution_directory_profiles").select("acronym,full_name,created_at").eq("user_id", owner).order("acronym").range(a,b)),
    allPages((a,b) => db.from("institution_fields").select("acronym,fields").eq("user_id", owner).order("acronym").range(a,b)),
  ]);
  const byAcronym = new Map(fields.map(f => [f.acronym, lmsOrigin(f.fields)]));
  // Recreating a removed institution under the same acronym must not inherit its assignments.
  return profiles.map(p => ({ id: p.acronym + "@" + p.created_at, label: p.full_name || p.acronym, origin: byAcronym.get(p.acronym) ?? null }));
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
export async function getInstanceScope(db: Client, ownerId: string, workflowId: string, instanceId: string) {
  const key = prefix + managerId(workflowId);
  const id = managerId(instanceId);
  const [row, institutions] = await Promise.all([readRecordingAccountState(db, ownerId, namespace, key), managerInstitutions(db, ownerId)]);
  const entry = row && decodeEntry(row.value, key);
  const instance = entry?.instances.find(i => i.id === id);
  const institution = instance && institutions.find(i => i.id === instance.institutionId);
  if (!instance?.bindingToken || !institution?.origin || !entry?.workflow.assignmentInstitutionIds.includes(institution.id)) {
    throw new WorkflowManagerError("This instance no longer has a verified assignment and window.", 404);
  }
  return { ownerId, windowId: instance.windowId, institutionId: institution.id, institutionOrigin: institution.origin, bindingToken: instance.bindingToken };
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
    const next = editWorkflowEntry(current, command, institutions);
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
