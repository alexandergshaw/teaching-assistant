import type { ManagedInstance, ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import { callCompanion, canvasDeliveryUnavailableMessage, type WorkerSnapshot } from "./companion-client";
import type { useWorkflowManager } from "./useWorkflowManager";

type Manager = ReturnType<typeof useWorkflowManager>;
type RecoveryWorker = WorkerSnapshot & Required<Pick<WorkerSnapshot, "institutionId" | "institutionOrigin" | "bindingToken" | "dedicatedWindowSession">>;
const queueUrl = "https://fac.strayer.edu/grading/needs-grading";
const delivery = (value: { canvasDelivery?: unknown }) => JSON.stringify(value.canvasDelivery ?? null);
const counts = (worker: WorkerSnapshot) => JSON.stringify(Object.entries(worker.queueCounts ?? {}).filter(([, count]) => count !== 0).sort(([a], [b]) => a.localeCompare(b)));

function originalBinding(worker: WorkerSnapshot | undefined, ownerId: string, workflow: ManagedWorkflow, instance: ManagedInstance): worker is RecoveryWorker {
  if (!worker) return false;
  return !instance.archivedQueueRun && !worker.inFlight && !!ownerId && worker.mode === "queue" &&
    worker.ownerId === ownerId && worker.instanceId === instance.id && worker.workflowId === workflow.id && instance.workflowId === workflow.id && workflow.assignmentInstitutionIds.includes(instance.institutionId) &&
    worker.institutionId === instance.institutionId && worker.institutionOrigin === "https://canvas.strayer.edu" && (worker.institutionRevision ?? 0) === (instance.institutionRevision ?? 0) &&
    worker.windowId === instance.windowId && Number.isInteger(worker.tabId) && worker.key === queueUrl &&
    !!worker.bindingToken && worker.bindingToken === instance.bindingToken && !!worker.dedicatedWindowSession && worker.dedicatedWindowSession === instance.dedicatedWindowSession;
}

export function queueRecoveryCandidate(worker: WorkerSnapshot | undefined, ownerId: string, workflow: ManagedWorkflow, instance: ManagedInstance): worker is RecoveryWorker {
  if (!originalBinding(worker, ownerId, workflow, instance)) return false;
  const eligibleState = worker.state === "paused" && worker.reason === "reauthentication-required" || worker.state === "idle" && worker.reason === "retrying-authorization" ||
    worker.state === "blocked" && ["scope-unavailable", "watch-evidence-unavailable"].includes(worker.reason);
  return eligibleState && worker.workflowVersion === workflow.version && delivery(worker) === delivery(workflow);
}

export function queueDeliveryAdoptionCandidate(worker: WorkerSnapshot | undefined, ownerId: string, workflow: ManagedWorkflow, instance: ManagedInstance): worker is RecoveryWorker {
  return originalBinding(worker, ownerId, workflow, instance) && !!workflow.canvasDelivery && !worker.canvasDelivery &&
    worker.queuePolicy === "existing-and-new" && workflow.recipe.queue?.policy === "existing-and-new" &&
    workflow.canvasDeliveryPreviousVersion === worker.workflowVersion && workflow.version === worker.workflowVersion + 1 && ["paused", "blocked", "idle"].includes(worker.state);
}

function sameBinding(a: WorkerSnapshot, b: WorkerSnapshot) {
  return ["ownerId", "instanceId", "workflowId", "workflowVersion", "institutionId", "institutionOrigin", "windowId", "tabId", "key", "bindingToken", "dedicatedWindowSession", "mode", "queuePolicy"]
    .every(field => a[field as keyof WorkerSnapshot] === b[field as keyof WorkerSnapshot]) && (a.institutionRevision ?? 0) === (b.institutionRevision ?? 0) && delivery(a) === delivery(b);
}

async function recoveryContext(manager: Manager, workflow: ManagedWorkflow, instance: ManagedInstance, expected: WorkerSnapshot, adoption = false) {
  if (!manager.current()) return;
  const saved = await manager.request();
  if (!manager.current()) return;
  const freshWorkflow = saved.workflows.find(item => item.id === workflow.id);
  const freshInstance = saved.instances.find(item => item.id === instance.id);
  const freshInstitution = saved.institutions.find(item => item.id === freshInstance?.institutionId);
  const candidate = adoption ? queueDeliveryAdoptionCandidate : queueRecoveryCandidate;
  if (!freshWorkflow || !freshInstance || freshWorkflow.version !== workflow.version || freshInstitution?.origin !== expected.institutionOrigin || !candidate(expected, manager.ownerId, freshWorkflow, freshInstance)) throw new Error("The original worker assignment changed. Refresh and inspect this same instance before recovery.");
  const browser = await manager.refreshBrowser();
  if (!manager.current()) return;
  if (!browser.queueRecoveryAvailable) throw new Error("Update the companion to support recovery in place. Keep this worker and its original Chrome window; no replacement is needed.");
  if (browser.bindingToken !== expected.bindingToken || !browser.windows.some(window => window.id === expected.windowId && window.tabs.some(tab => tab.id === expected.tabId && tab.key === expected.key))) {
    throw new Error("Restore this worker's original Chrome session and FAC tab before recovery. No new window was opened.");
  }
  if (freshWorkflow.canvasDelivery && !browser.canvasAssessmentCommentDeliveryAvailable) throw new Error(canvasDeliveryUnavailableMessage);
  const status = await callCompanion({ action: "workerStatus", ownerId: manager.ownerId, instanceId: instance.id });
  if (!manager.current()) return;
  const matches = status.workers?.filter(worker => worker.ownerId === manager.ownerId && worker.instanceId === instance.id) ?? [];
  const worker = matches.length === 1 ? matches[0] : undefined;
  if (!candidate(worker, manager.ownerId, freshWorkflow, freshInstance) || !sameBinding(expected, worker)) throw new Error("The worker status or binding changed. Refresh before recovering it.");
  return { worker, workflow: freshWorkflow, counts: counts(worker) };
}

function recoveryBinding(worker: RecoveryWorker) {
  return { ownerId: worker.ownerId, instanceId: worker.instanceId, workflowId: worker.workflowId, workflowVersion: worker.workflowVersion,
    institutionId: worker.institutionId, institutionOrigin: worker.institutionOrigin, institutionRevision: worker.institutionRevision ?? 0,
    windowId: worker.windowId, tabId: worker.tabId, key: worker.key, bindingToken: worker.bindingToken, dedicatedWindowSession: worker.dedicatedWindowSession };
}

async function verifyRecovery(manager: Manager, expected: WorkerSnapshot, expectedCounts: string, actual?: WorkerSnapshot) {
  if (!manager.current()) return;
  // Only the command reply must preserve counts; the subsequent observer may legitimately make progress.
  if (!actual || !sameBinding(expected, actual) || expectedCounts !== counts(actual)) {
    await manager.refreshWorkers().catch(() => {}); throw new Error("Recovery returned an unverified identity or queue history. Refresh this worker before taking another action.");
  }
  await manager.refreshWorkers();
  if (!["idle", "watching"].includes(actual.state)) throw new Error(actual.status || "This worker remains paused or blocked. Its existing queue history is preserved.");
  return actual;
}

/** Recovery never binds, creates or replaces anything; only the companion may prove the old target safe. */
export async function recoverQueueWorker(manager: Manager, workflow: ManagedWorkflow, instance: ManagedInstance, expected: WorkerSnapshot) {
  const context = await recoveryContext(manager, workflow, instance, expected);
  if (!context || !manager.current()) return;
  const reply = await callCompanion({ action: "workerRecoverQueue", ...recoveryBinding(context.worker) });
  return verifyRecovery(manager, context.worker, context.counts, reply.worker);
}

/** A distinct explicit consent action, never a fallback from ordinary Resume or Recover. */
export async function adoptQueueCanvasDelivery(manager: Manager, workflow: ManagedWorkflow, instance: ManagedInstance, expected: WorkerSnapshot) {
  const context = await recoveryContext(manager, workflow, instance, expected, true);
  if (!context || !manager.current()) return;
  const reply = await callCompanion({ action: "workerAdoptCanvasDelivery", ...recoveryBinding(context.worker),
    nextWorkflowVersion: context.workflow.version, canvasDelivery: context.workflow.canvasDelivery });
  return verifyRecovery(manager, { ...context.worker, workflowVersion: context.workflow.version, canvasDelivery: context.workflow.canvasDelivery }, context.counts, reply.worker);
}
