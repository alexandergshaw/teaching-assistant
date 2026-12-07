import { parseRecordingRecipe, type RecordingRecipe } from "./recording-workflow";

export type ManagedInstitution = { id: string; label: string; origin: string | null };
export type ManagedInstance = { id: string; workflowId: string; institutionId: string; name: string; windowId: number | null; bindingToken?: string };
export type ManagedWorkflow = {
  id: string; title: string; recipe: RecordingRecipe; version: number;
  sourceRecordingId: string | null; sourceRecordingName: string | null; assignmentInstitutionIds: string[];
  url?: string | null;
};
export type WorkflowManagerState = { ownerId: string; workflows: ManagedWorkflow[]; instances: ManagedInstance[]; institutions: ManagedInstitution[] };
export type WorkflowEntry = { workflow: ManagedWorkflow; instances: ManagedInstance[] };
export class WorkflowManagerError extends Error {
  constructor(message: string, public readonly status = 400) { super(message); }
}
const invalid = (message: string, status = 400): never => { throw new WorkflowManagerError(message, status); };
export function managerId(value: unknown): string {
  if (typeof value !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)) return invalid("Invalid workflow or instance identifier.");
  return value.toLowerCase();
}
/** A user-opened bookmark only; never a runner destination or server fetch. */
export function normalizeWorkflowUrl(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string" || value.length > 4096 || /[\u0000-\u001f\u007f\\]/.test(value)) {
    return invalid("Use an HTTP or HTTPS URL without credentials or control characters.");
  }
  const text = value.trim();
  if (!text) return null;
  if (!/^https?:\/\//i.test(text)) return invalid("Use a complete HTTP or HTTPS URL.");
  let url: URL;
  try { url = new URL(text); } catch { return invalid("Use a valid HTTP or HTTPS URL."); }
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname || url.username || url.password || url.href.length > 4096) {
    return invalid("Use an HTTP or HTTPS URL without credentials.");
  }
  return url.href;
}
function optionText(value: unknown, max: number): string | null {
  if (value == null) return null;
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u001f]/.test(value)) return invalid("Use a short, nonempty name.");
  return value.trim();
}
function windowNumber(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return invalid("Select a valid Chrome window.");
  return value;
}
function ids(list: unknown): string[] {
  if (!Array.isArray(list) || !list.every(id => typeof id === "string" && id.length && id.length <= 160)) return invalid("Choose institutions from the directory.");
  return [...new Set<string>(list)].sort();
}
function sameIds(a: string[], b: string[]) { return a.length === b.length && a.every((v, i) => v === b[i]); }

// One entry holds a workflow and its children. Saving assignments and checking
// for dependent instances therefore share the same atomic revision.
export function editWorkflowEntry(current: WorkflowEntry | null, command: Record<string, unknown>, institutions: ManagedInstitution[]): WorkflowEntry {
  if (command.action === "saveWorkflow") {
    const id = managerId(command.id);
    let recipe: RecordingRecipe;
    try { recipe = parseRecordingRecipe(command.recipe); } catch { return invalid("Review the recipe before saving it."); }
    const sourceRecordingId = command.sourceRecordingId == null ? null : managerId(command.sourceRecordingId);
    const sourceRecordingName = optionText(command.sourceRecordingName, 255);
    const url = normalizeWorkflowUrl(command.url);
    if (current) {
      if (JSON.stringify(current.workflow.recipe) === JSON.stringify(recipe) &&
          current.workflow.sourceRecordingId === sourceRecordingId && current.workflow.sourceRecordingName === sourceRecordingName &&
          normalizeWorkflowUrl(current.workflow.url) === url) return current;
      return invalid("Another workflow already uses this identifier. Refresh the table.", 409);
    }
    return { workflow: { id, title: recipe.title, recipe, version: 1, sourceRecordingId, sourceRecordingName, assignmentInstitutionIds: [], url }, instances: [] };
  }
  if (!current) return invalid("This workflow is no longer available.", 404);
  const { workflow, instances } = current;
  if (command.action === "setWorkflowUrl") {
    if (!Object.hasOwn(command, "previousUrl") || !Object.hasOwn(command, "url")) return invalid("Include the previous and next workflow URL.");
    const url = normalizeWorkflowUrl(command.url);
    const previous = normalizeWorkflowUrl(command.previousUrl);
    const existing = normalizeWorkflowUrl(workflow.url);
    if (url === existing) return current;
    if (previous !== existing) return invalid("This workflow URL changed in another tab. Refresh before applying your changes.", 409);
    return { workflow: { ...workflow, url }, instances };
  }
  const owned = new Set(institutions.map(i => i.id));
  if (command.action === "assign") {
    const next = ids(command.institutionIds);
    if (next.some(id => !owned.has(id))) return invalid("An institution has changed or was removed. Refresh the table.", 409);
    const existing = [...workflow.assignmentInstitutionIds].sort();
    if (sameIds(next, existing)) return current;
    if (!sameIds(ids(command.previousInstitutionIds), existing)) return invalid("These assignments changed in another tab. Refresh before applying your changes.", 409);
    if (instances.some(i => !next.includes(i.institutionId))) return invalid("Remove the institution's instances before unassigning it.", 409);
    return { workflow: { ...workflow, assignmentInstitutionIds: next }, instances };
  }
  if (command.action === "createInstance") {
    const id = managerId(command.id);
    const institution = institutions.find(i => i.id === command.institutionId);
    if (!institution || !workflow.assignmentInstitutionIds.includes(institution.id)) return invalid("Assign the workflow to this institution first.", 409);
    const windowId = windowNumber(command.windowId);
    const name = optionText(command.name, 120) ?? `${institution.label} · ${id.slice(0, 8)}`;
    const previous = instances.find(i => i.id === id);
    if (previous) {
      if (previous.institutionId !== institution.id || previous.windowId !== windowId || previous.name !== name) return invalid("Instance identifier already in use.", 409);
      return current;
    }
    return { workflow, instances: [...instances, { id, workflowId: workflow.id, institutionId: institution.id, name, windowId }] };
  }
  const id = managerId(command.instanceId);
  if (command.action === "removeInstance") return { workflow, instances: instances.filter(i => i.id !== id) };
  if (command.action !== "updateInstance" && command.action !== "bindInstance") return invalid("Unknown workflow action.");
  const instance = instances.find(i => i.id === id);
  if (!instance) return invalid("This instance has been removed.", 404);
  if (!owned.has(instance.institutionId) || !workflow.assignmentInstitutionIds.includes(instance.institutionId)) {
    return invalid("This institution or assignment is no longer available. Remove the old instance.", 409);
  }
  const windowId = windowNumber(command.windowId);
  if (command.action === "bindInstance") {
    const token = managerId(command.bindingToken);
    if (windowId === null || instance.windowId !== windowId || (instance.bindingToken && instance.bindingToken !== token)) {
      return invalid("This instance belongs to a different Chrome window or session. Add a new instance to run here.", 409);
    }
    if (instance.bindingToken === token) return current;
    return { workflow, instances: instances.map(i => i.id === id ? { ...i, bindingToken: token } : i) };
  }
  if (instance.windowId === windowId) return current;
  if (instance.bindingToken) return invalid("A bound instance keeps its original Chrome window. Add a new instance to change it.", 409);
  if (instance.windowId !== windowNumber(command.previousWindowId)) return invalid("The instance's window changed in another tab.", 409);
  return { workflow, instances: instances.map(i => i.id === id ? { ...i, windowId } : i) };
}
