import { parseRecordingRecipe, type RecordingRecipe } from "./recording-workflow";
import { queueRecoveryEvidence, type QueueArchive } from "./recorded-queue-recovery";

export type ManagedInstitution = { id: string; label: string; origin: string | null; logoSrc?: string };
export type ManagedInstance = { id: string; workflowId: string; institutionId: string; institutionRevision?: number; name: string; windowId: number | null; bindingToken?: string; dedicatedWindowSession?: string; canvasReviewQueue?: true; archivedQueueRun?: QueueArchive };
export type CanvasDelivery = {
  kind: "canvas-assessment-and-comment";
  protocol: 1;
  closeCompletedTabs: "automation-created-only";
};
export type ManagedWorkflow = {
  id: string; title: string; recipe: RecordingRecipe; version: number;
  executionTitle?: string;
  canvasDelivery?: CanvasDelivery;
  canvasDeliveryPreviousVersion?: number;
  sourceRecordingId: string | null; sourceRecordingName: string | null; assignmentInstitutionIds: string[];
  url?: string | null;
};
export type WorkflowManagerState = { ownerId: string; workflows: ManagedWorkflow[]; instances: ManagedInstance[]; institutions: ManagedInstitution[] };
export type WorkflowEntry = { workflow: ManagedWorkflow; instances: ManagedInstance[] };
export function supportsCanvasReviewQueue(workflow: ManagedWorkflow, origin: string | null | undefined) {
  return (origin === "https://canvas.rize.education" || origin === "https://mpcc.instructure.com") &&
    !workflow.recipe.queue && workflow.recipe.steps.length > 0 &&
    workflow.recipe.steps.every(step => step.kind === "verify" || step.kind === "manual");
}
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

export function parseCanvasDelivery(value: unknown): CanvasDelivery {
  const policy = value as Partial<CanvasDelivery> | null;
  if (!policy || Object.keys(policy).length !== 3 || policy.kind !== "canvas-assessment-and-comment" ||
      policy.protocol !== 1 || policy.closeCompletedTabs !== "automation-created-only") {
    return invalid("Choose a supported Canvas delivery policy.");
  }
  return { kind: policy.kind, protocol: policy.protocol, closeCompletedTabs: policy.closeCompletedTabs };
}

function withDraftDelivery(workflow: ManagedWorkflow): ManagedWorkflow {
  const next = { ...workflow };
  delete next.canvasDelivery;
  delete next.canvasDeliveryPreviousVersion;
  return next;
}

/** Cosmetic names must not change the recipe signature held by old companions. */
export function workflowExecutionRecipe(workflow: Pick<ManagedWorkflow, "recipe" | "executionTitle">): RecordingRecipe {
  return parseRecordingRecipe(workflow.executionTitle === undefined ? workflow.recipe : { ...workflow.recipe, title: workflow.executionTitle });
}

// One entry holds a workflow and its children. Saving assignments and checking
// for dependent instances therefore share the same atomic revision.
export function editWorkflowEntry(current: WorkflowEntry | null, command: Record<string, unknown>, institutions: ManagedInstitution[], ownerId?: string): WorkflowEntry {
  if (command.action === "saveWorkflow") {
    const id = managerId(command.id);
    let recipe: RecordingRecipe;
    try { recipe = parseRecordingRecipe(command.recipe); } catch { return invalid("Review the recipe before saving it."); }
    const sourceRecordingId = command.sourceRecordingId == null ? null : managerId(command.sourceRecordingId);
    const sourceRecordingName = optionText(command.sourceRecordingName, 255);
    const url = normalizeWorkflowUrl(command.url) ?? (recipe.queue ? "https://fac.strayer.edu/grading/needs-grading" : null);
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
  if (command.action === "setCanvasDelivery") {
    if (managerId(command.workflowId) !== workflow.id) return invalid("This workflow is no longer available.", 404);
    if (command.expectedVersion !== workflow.version) return invalid("The saved workflow changed. Refresh before editing Canvas delivery.", 409);
    const next = command.canvasDelivery === null ? undefined : parseCanvasDelivery(command.canvasDelivery);
    if (next && (workflow.recipe.queue?.assignment !== "all-assignments" || workflow.recipe.queue.policy !== "existing-and-new" || !workflow.assignmentInstitutionIds.length ||
      workflow.assignmentInstitutionIds.some(id => !institutions.some(item => item.id === id && item.origin === "https://canvas.strayer.edu")))) {
      return invalid("Canvas submission requires a Strayer queue for all assignments, including existing and new submissions.", 409);
    }
    if (Boolean(next) === Boolean(workflow.canvasDelivery)) return current;
    if (workflow.version >= Number.MAX_SAFE_INTEGER) return invalid("Workflow version limit reached.", 409);
    return { workflow: { ...withDraftDelivery(workflow), version: workflow.version + 1,
      ...(next && { canvasDelivery: next, canvasDeliveryPreviousVersion: workflow.version }) }, instances };
  }
  if (command.action === "renameWorkflow" || command.action === "renameInstance") {
    if (managerId(command.workflowId) !== workflow.id) return invalid("This workflow is no longer available.", 404);
    if (!Object.hasOwn(command, "previousName") || !Object.hasOwn(command, "name")) return invalid("Include the previous and next display name.");
    const name = optionText(command.name, 120);
    const previous = optionText(command.previousName, command.action === "renameInstance" ? 256 : 120);
    if (name === null || previous === null) return invalid("Use a short, nonempty name.");
    if (command.action === "renameWorkflow") {
      let recipe: RecordingRecipe;
      try { recipe = parseRecordingRecipe({ ...workflow.recipe, title: name }); }
      catch { return invalid("Use a short workflow name without private data or unsupported action text."); }
      if (name === workflow.title) return current;
      if (previous !== workflow.title) return invalid("This workflow name changed in another tab. Refresh before renaming it.", 409);
      return { workflow: { ...workflow, title: name, recipe, executionTitle: workflow.executionTitle ?? workflow.recipe.title }, instances };
    }
    const id = managerId(command.instanceId);
    const instance = instances.find(candidate => candidate.id === id);
    if (!instance) return invalid("This instance has been removed.", 404);
    if (instance.archivedQueueRun) return invalid("This previous queue run is read-only.", 409);
    if (name === instance.name) return current;
    if (previous !== instance.name) return invalid("This browser name changed in another tab. Refresh before renaming it.", 409);
    return { workflow, instances: instances.map(candidate => candidate.id === id ? { ...candidate, name } : candidate) };
  }
  if (command.action === "setWorkflowQueue") {
    if (!Object.hasOwn(command, "queue") || !Number.isSafeInteger(command.expectedVersion)) return invalid("Include the saved workflow version and queue settings.");
    if (command.expectedVersion !== workflow.version) return invalid("This workflow changed in another tab. Refresh before saving queue settings.", 409);
    let recipe: RecordingRecipe;
    const { queue: oldQueue, ...base } = workflow.recipe;
    void oldQueue;
    try { recipe = parseRecordingRecipe(command.queue === null ? base : { ...base, queue: command.queue }); }
    catch { return invalid("Queue settings require a valid course and exactly rubric assessment followed by Generate Feedback."); }
    if (JSON.stringify(recipe) === JSON.stringify(workflow.recipe)) return current;
    if (workflow.version >= Number.MAX_SAFE_INTEGER) return invalid("Workflow version limit reached.", 409);
    return { workflow: { ...withDraftDelivery(workflow), recipe, version: workflow.version + 1,
      url: normalizeWorkflowUrl(workflow.url) ?? (recipe.queue ? "https://fac.strayer.edu/grading/needs-grading" : null) }, instances };
  }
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
    if (instances.some(i => !i.archivedQueueRun && !next.includes(i.institutionId))) return invalid("Remove the institution's instances before unassigning it.", 409);
    if (workflow.canvasDelivery && workflow.version >= Number.MAX_SAFE_INTEGER) return invalid("Workflow version limit reached.", 409);
    return { workflow: { ...withDraftDelivery(workflow), assignmentInstitutionIds: next,
      version: workflow.version + (workflow.canvasDelivery ? 1 : 0) }, instances };
  }
  if (command.action === "createInstance") {
    const id = managerId(command.id);
    const institution = institutions.find(i => i.id === command.institutionId);
    if (!institution || !workflow.assignmentInstitutionIds.includes(institution.id)) return invalid("Assign the workflow to this institution first.", 409);
    const windowId = windowNumber(command.windowId);
    const name = optionText(command.name, 120) ?? `${institution.label} · ${id.slice(0, 8)}`;
    const previous = instances.find(i => i.id === id);
    if (previous?.archivedQueueRun || (!previous && instances.some(i => i.archivedQueueRun?.successorId === id))) return invalid("Instance identifier already in use.", 409);
    if (previous) {
      if (previous.institutionId !== institution.id || previous.windowId !== windowId || previous.name !== name) return invalid("Instance identifier already in use.", 409);
      return current;
    }
    return { workflow, instances: [...instances, { id, workflowId: workflow.id, institutionId: institution.id, name, windowId }] };
  }
  const id = managerId(command.instanceId);
  const instance = instances.find(i => i.id === id);
  if (command.action === "recoverQueueInstance") {
    const successorId = managerId(command.successorId);
    if (!instance || !owned.has(instance.institutionId) || !workflow.assignmentInstitutionIds.includes(instance.institutionId) ||
        !institutions.some(i => i.id === instance.institutionId && i.origin === "https://canvas.strayer.edu") ||
        command.expectedInstitutionRevision !== (instance.institutionRevision ?? 0)) return invalid("The queue instance assignment changed.", 409);
    const evidence = queueRecoveryEvidence(command.worker, ownerId, workflow, instance);
    if (!evidence || command.companionVersion !== "1.4.0") return invalid("Recovery requires the original companion's blocked queue status before any attempt opened.", 409);
    if (instance.archivedQueueRun?.successorId === successorId && instance.archivedQueueRun.updatedAt === evidence.updatedAt && instance.archivedQueueRun.tabId === evidence.tabId) return current;
    if (instance.archivedQueueRun || instances.some(i => i.id === successorId || i.archivedQueueRun?.successorId === successorId)) return invalid("This queue recovery has changed. Refresh the table.", 409);
    const successor = { id: successorId, workflowId: workflow.id, institutionId: instance.institutionId, name: instance.name, windowId: null };
    return { workflow, instances: [...instances.map(i => i.id === id ? { ...i, archivedQueueRun: { ...evidence, successorId } } : i), successor] };
  }
  if (instance?.archivedQueueRun) return invalid("This previous queue run is read-only.", 409);
  if (command.action === "removeInstance") return { workflow, instances: instances.filter(i => i.id !== id) };
  if (!["updateInstance", "bindInstance", "claimWorkflowWindow", "setInstanceInstitution", "disconnectWorkflowWindow", "setCanvasReviewQueue"].includes(String(command.action))) return invalid("Unknown workflow action.");
  if (!instance) return invalid("This instance has been removed.", 404);
  if (!owned.has(instance.institutionId) || !workflow.assignmentInstitutionIds.includes(instance.institutionId)) {
    return invalid("This institution or assignment is no longer available. Remove the old instance.", 409);
  }
  if (command.action === "setCanvasReviewQueue") {
    const institution = institutions.find(candidate => candidate.id === instance.institutionId);
    if (typeof command.enabled !== "boolean" || typeof command.previous !== "boolean" ||
        command.institutionId !== instance.institutionId || command.expectedInstitutionRevision !== (instance.institutionRevision ?? 0) ||
        instance.bindingToken || instance.archivedQueueRun) return invalid("Refresh this idle instance before changing its queue mode.", 409);
    if (command.enabled && !supportsCanvasReviewQueue(workflow, institution?.origin)) return invalid("Choose a Rize or MPCC review workflow for Canvas queue monitoring.");
    if (command.enabled === Boolean(instance.canvasReviewQueue)) return current;
    if (command.previous !== Boolean(instance.canvasReviewQueue)) return invalid("The queue mode changed in another tab. Refresh before saving.", 409);
    return { workflow, instances: instances.map(item => {
      if (item.id !== instance.id) return item;
      const next = { ...item };
      if (command.enabled) next.canvasReviewQueue = true;
      else delete next.canvasReviewQueue;
      return next;
    }) };
  }
  if (command.action === "disconnectWorkflowWindow") {
    const previousWindow = windowNumber(command.previousWindowId);
    const previousSession = managerId(command.previousDedicatedWindowSession);
    const revision = instance.institutionRevision ?? 0;
    if (previousWindow === null || command.institutionId !== instance.institutionId || instance.bindingToken) {
      return invalid("Only this instance's idle dedicated preview can be disconnected. Execution bindings retain their window.", 409);
    }
    if (instance.windowId === null && !instance.dedicatedWindowSession && typeof command.expectedInstitutionRevision === "number" && revision === command.expectedInstitutionRevision + 1) return current;
    if (!instance.dedicatedWindowSession || instance.windowId !== previousWindow || instance.dedicatedWindowSession !== previousSession || command.expectedInstitutionRevision !== revision) {
      return invalid("This instance's window or scope changed. Refresh before disconnecting its preview.", 409);
    }
    return { workflow, instances: instances.map(i => {
      if (i.id !== id) return i;
      const changed = { ...i, windowId: null, institutionRevision: revision + 1 };
      delete changed.dedicatedWindowSession;
      return changed;
    }) };
  }
  if (command.action === "setInstanceInstitution") {
    const institutionId = command.institutionId;
    if (typeof institutionId !== "string" || !owned.has(institutionId) || !workflow.assignmentInstitutionIds.includes(institutionId)) {
      return invalid("Assign the workflow to an existing institution in this account first.", 409);
    }
    if (!Object.hasOwn(command, "previousWindowId") || !Object.hasOwn(command, "previousDedicatedWindowSession") || typeof command.previousInstitutionId !== "string") {
      return invalid("Include the previous institution, window and dedicated session.");
    }
    const previousWindow = windowNumber(command.previousWindowId);
    const previousSession = command.previousDedicatedWindowSession === null ? null : managerId(command.previousDedicatedWindowSession);
    if (instance.institutionId === institutionId) return current;
    if (instance.bindingToken) return invalid("An execution-bound instance keeps its original institution. Add a new instance for another school.", 409);
    if (instance.institutionId !== command.previousInstitutionId || (instance.institutionRevision ?? 0) !== command.expectedInstitutionRevision || instance.windowId !== previousWindow || (instance.dedicatedWindowSession ?? null) !== previousSession) {
      return invalid("This instance's institution or window changed in another tab. Refresh before changing schools.", 409);
    }
    return { workflow, instances: instances.map(i => {
      if (i.id !== id) return i;
      const changed = { ...i, institutionId, institutionRevision: (i.institutionRevision ?? 0) + 1, windowId: null };
      delete changed.dedicatedWindowSession;
      delete changed.canvasReviewQueue;
      return changed;
    }) };
  }
  if (["updateInstance", "bindInstance"].includes(String(command.action))) {
    const scoped = Object.hasOwn(command, "institutionId") || Object.hasOwn(command, "expectedInstitutionRevision");
    if ((scoped && (command.institutionId !== instance.institutionId || command.expectedInstitutionRevision !== (instance.institutionRevision ?? 0))) ||
        (!scoped && (instance.institutionRevision ?? 0) !== 0)) {
      return invalid("This instance's institution changed. Refresh before selecting or binding its Chrome window.", 409);
    }
  }
  const windowId = windowNumber(command.windowId);
  if (command.action === "claimWorkflowWindow") {
    const session = managerId(command.dedicatedWindowSession);
    if (command.institutionId !== instance.institutionId || command.expectedInstitutionRevision !== (instance.institutionRevision ?? 0)) return invalid("This instance's institution changed. Refresh before opening its window.", 409);
    if (!Object.hasOwn(command, "url") || normalizeWorkflowUrl(command.url) === null || normalizeWorkflowUrl(command.url) !== normalizeWorkflowUrl(workflow.url)) {
      return invalid("The workflow URL changed. Refresh before opening its window.", 409);
    }
    if (!Object.hasOwn(command, "previousWindowId") || !Object.hasOwn(command, "previousDedicatedWindowSession")) {
      return invalid("Include the previous dedicated window and session.");
    }
    const previousWindow = windowNumber(command.previousWindowId);
    const previousSession = command.previousDedicatedWindowSession === null ? null : managerId(command.previousDedicatedWindowSession);
    if (windowId === null || instance.bindingToken || (instance.windowId !== null && !instance.dedicatedWindowSession)) {
      return invalid("This instance already has a manual or execution-bound window. Add a new instance.", 409);
    }
    if (instance.windowId === windowId && instance.dedicatedWindowSession === session) return current;
    if (instance.windowId !== previousWindow || (instance.dedicatedWindowSession ?? null) !== previousSession ||
        (previousWindow !== null && command.previousWindowClosed !== true)) {
      return invalid("The dedicated window changed or has not been confirmed closed. Refresh before reopening.", 409);
    }
    return { workflow, instances: instances.map(i => i.id === id ? { ...i, windowId, dedicatedWindowSession: session } : i) };
  }
  if (command.action === "bindInstance") {
    const token = managerId(command.bindingToken);
    if (Boolean(instance.canvasReviewQueue) !== (command.canvasReviewQueue === true)) {
      return invalid("The saved Canvas queue mode changed. Refresh the workflow before binding.", 409);
    }
    if (windowId === null || instance.windowId !== windowId || (instance.bindingToken && instance.bindingToken !== token)) {
      return invalid("This instance belongs to a different Chrome window or session. Add a new instance to run here.", 409);
    }
    if (instance.bindingToken === token) return current;
    return { workflow, instances: instances.map(i => i.id === id ? { ...i, bindingToken: token } : i) };
  }
  if (instance.windowId === windowId) return current;
  if (instance.bindingToken || instance.dedicatedWindowSession) return invalid("A bound instance keeps its original Chrome window. Add a new instance to change it.", 409);
  if (instance.windowId !== windowNumber(command.previousWindowId)) return invalid("The instance's window changed in another tab.", 409);
  return { workflow, instances: instances.map(i => i.id === id ? { ...i, windowId } : i) };
}
