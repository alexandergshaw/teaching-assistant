import { callCompanion, supportsQueueMonitor, type WorkerSnapshot } from "./companion-client";
import { quickStartTargets, type QuickStartTarget } from "./quick-start-workers";
import { startInstanceWorker } from "./start-instance-worker";
import type { useWorkflowManager } from "./useWorkflowManager";
import type { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";
import { adoptQueueCanvasDelivery, queueDeliveryAdoptionCandidate, queueRecoveryCandidate, recoverQueueWorker } from "./queue-worker-recovery";

type Manager = ReturnType<typeof useWorkflowManager>;
export type WorkerRow = QuickStartTarget & { worker?: WorkerSnapshot; group: "current" | "attention" | "previous"; action: "start" | "pause" | "resume" | "recover" | "adopt-delivery" | "manage" };

export function safeQueueResume(row: QuickStartTarget, worker: WorkerSnapshot, manager: Manager) {
  const queue = row.workflow.recipe.queue;
  return worker.ownerId === manager.ownerId && worker.workflowId === row.workflow.id && worker.workflowVersion === row.workflow.version &&
    (!worker.bindingToken || worker.bindingToken === manager.bindingToken) && (!row.instance.bindingToken || row.instance.bindingToken === manager.bindingToken) &&
    JSON.stringify(worker.canvasDelivery ?? null) === JSON.stringify(row.workflow.canvasDelivery ?? null) && (!row.workflow.canvasDelivery || manager.canvasAssessmentCommentDeliveryAvailable) &&
    worker.windowId === row.instance.windowId && worker.mode === "queue" && worker.state === "paused" &&
    (!queue || queue.policy === (worker.queuePolicy ?? "one-new")) && manager.queueAvailable &&
    (worker.queuePolicy !== "existing-and-new" || manager.backlogAvailable) &&
    (!queue || manager.recordedQueueConfigurationAvailable) &&
    (queue?.assignment !== "all-assignments" || manager.generalAssignmentAssessmentAvailable) &&
    (!queue || queue.sections === "all" || manager.selectedFacSectionsAvailable) &&
    !!manager.windows.find(window => window.id === worker.windowId)?.tabs.some(tab => tab.id === worker.tabId && tab.key === worker.key);
}

export function quickWorkerRows(manager: Manager): WorkerRow[] {
  const startTargets = new Map(quickStartTargets(manager).map(target => [target.instance.id, target]));
  return (manager.data?.instances ?? []).flatMap(instance => {
    const workflow = manager.data?.workflows.find(item => item.id === instance.workflowId);
    const institution = manager.data?.institutions.find(item => item.id === instance.institutionId);
    const worker = manager.workers.find(item => item.instanceId === instance.id);
    if (!workflow || institution?.origin !== "https://canvas.strayer.edu" || !supportsQueueMonitor(workflow) || (!workflow.recipe.queue && !worker && !instance.archivedQueueRun)) return [];
    const target = startTargets.get(instance.id) ?? { instance, workflow, institution: institution.label,
      unavailable: instance.archivedQueueRun ? instance.archivedQueueRun.status : worker?.status || worker?.reason || "Inspect this instance's saved settings." };
    const previous = !!instance.archivedQueueRun || !!worker && ["stopped", "completed"].includes(worker.state);
    const canPause = !!worker && worker.ownerId === manager.ownerId && ["running", "watching", "idle"].includes(worker.state);
    const canResume = !!worker && safeQueueResume(target, worker, manager);
    const originalSession = worker?.bindingToken === manager.bindingToken && !!manager.bindingToken;
    const canRecover = originalSession && manager.queueRecoveryAvailable && queueRecoveryCandidate(worker, manager.ownerId, workflow, instance) && (!workflow.canvasDelivery || manager.canvasAssessmentCommentDeliveryAvailable);
    const canAdopt = originalSession && manager.queueRecoveryAvailable && manager.canvasAssessmentCommentDeliveryAvailable && queueDeliveryAdoptionCandidate(worker, manager.ownerId, workflow, instance);
    const canStart = !worker && !instance.archivedQueueRun && !target.unavailable;
    const earlierSession = !!instance.bindingToken && !!manager.bindingToken && instance.bindingToken !== manager.bindingToken;
    const action: WorkerRow["action"] = canPause ? "pause" : canAdopt ? "adopt-delivery" : canRecover ? "recover" : canResume ? "resume" : canStart ? "start" : "manage";
    const group: WorkerRow["group"] = previous ? "previous" : earlierSession ? "attention" : !worker || canPause || canResume || worker && ["pausing", "stopping"].includes(worker.state) ? "current" : "attention";
    return [{ ...target, worker, group, action }];
  }).sort((a, b) => {
    const rank = (row: WorkerRow) => row.worker && ["running", "watching", "idle"].includes(row.worker.state) ? 0 : row.action === "resume" ? 1 : row.action === "start" ? 2 : 3;
    return rank(a) - rank(b);
  });
}

const sameScope = (a: WorkerSnapshot, b: WorkerSnapshot) => a.ownerId === b.ownerId && a.instanceId === b.instanceId &&
  a.workflowId === b.workflowId && a.workflowVersion === b.workflowVersion && a.windowId === b.windowId && a.tabId === b.tabId &&
  a.key === b.key && a.mode === b.mode && a.queuePolicy === b.queuePolicy;

export async function controlQuickWorker(action: "pause" | "resume" | "recover" | "adopt-delivery", row: WorkerRow, manager: Manager,
  windows: Pick<ReturnType<typeof useWorkflowWindowPreviews>, "action">) {
  if (!manager.current()) return;
  if (action === "recover" || action === "adopt-delivery") {
    if (!row.worker) throw new Error("Refresh this worker's status before recovery.");
    const result = await (action === "adopt-delivery" ? adoptQueueCanvasDelivery : recoverQueueWorker)(manager, row.workflow, row.instance, row.worker);
    return result?.status || "The existing worker was recovered in place. Its queue history is preserved.";
  }
  const reply = await callCompanion({ action: "workerStatus", ownerId: manager.ownerId, instanceId: row.instance.id });
  if (!manager.current()) return;
  const worker = reply.workers?.find(item => item.instanceId === row.instance.id && item.ownerId === manager.ownerId);
  if (!worker || !row.worker || !sameScope(worker, row.worker)) throw new Error("This worker changed. Refresh its status before using this control.");
  if (action === "pause") {
    if (!["running", "watching", "idle"].includes(worker.state)) throw new Error("This worker is no longer running. Refresh its status.");
    await callCompanion({ action: "workerPause", ownerId: manager.ownerId, instanceId: row.instance.id });
    if (manager.current()) await manager.refreshWorkers();
    return "Pause requested. The worker pauses at a safe boundary.";
  }
  if (!safeQueueResume(row, worker, manager)) throw new Error("Open Manage to review this worker's scope before resuming.");
  const tab = manager.windows.find(window => window.id === worker.windowId)?.tabs.find(item => item.id === worker.tabId && item.key === worker.key);
  const result = await startInstanceWorker({ manager, workflow: row.workflow, instance: row.instance, worker, tab,
    mode: worker.queuePolicy === "existing-and-new" ? "queue-backlog" : "queue", openWindow: () => windows.action(row.instance.id, "workflowWindowOpen") });
  return result?.status || result?.reason || "Resume requested. Refreshing worker status.";
}
