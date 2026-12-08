import type { ManagedInstance, ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import { backlogCompanionUpdateMessage, callCompanion, canvasDeliveryUnavailableMessage, instanceRunRequest, isStrayerQueueTab, queueCompanionUpdateMessage, supportsOpenAttemptWatch, type CompanionTab, type WorkerSnapshot } from "./companion-client";
import type { useWorkflowManager } from "./useWorkflowManager";

type Manager = ReturnType<typeof useWorkflowManager>;
export type InstanceRunMode = "once" | "watch" | "queue" | "queue-backlog" | "canvas-review-queue";

export async function startInstanceWorker({ manager, workflow, instance, mode, tab, worker, openWindow }: {
  manager: Manager; workflow: ManagedWorkflow; instance: ManagedInstance; mode: InstanceRunMode;
  tab?: CompanionTab; worker?: WorkerSnapshot; openWindow(): Promise<void>;
}) {
  const queue = mode === "queue" || mode === "queue-backlog";
  const backlog = mode === "queue-backlog";
  const policy = worker ? worker.queuePolicy : backlog ? "existing-and-new" : workflow.recipe.queue?.policy;
  if (worker && ((worker.mode ?? "once") !== (queue ? "queue" : mode) || backlog !== (worker.queuePolicy === "existing-and-new"))) {
    throw new Error("Resume must retain this worker's original run mode and queue policy.");
  }
  if (worker && JSON.stringify(worker.canvasDelivery ?? null) !== JSON.stringify(workflow.canvasDelivery ?? null)) throw new Error("Resume must retain the original Canvas delivery preference. Review the saved workflow before starting a new run.");
  if (queue && workflow.recipe.queue && workflow.recipe.queue.policy !== (backlog ? "existing-and-new" : "one-new")) {
    throw new Error("Use the saved queue policy for this workflow. Change its queue settings before starting another policy.");
  }
  const latest = await manager.request();
  let freshInstance = latest.instances.find(item => item.id === instance.id);
  const freshWorkflow = latest.workflows.find(item => item.id === workflow.id);
  const freshInstitution = latest.institutions.find(item => item.id === instance.institutionId);
  const sameScope = (candidate: ManagedInstance | undefined) => candidate && candidate.institutionId === instance.institutionId &&
    (candidate.institutionRevision ?? 0) === (instance.institutionRevision ?? 0);
  if (!sameScope(freshInstance) || freshInstance!.windowId !== instance.windowId ||
    freshInstance?.dedicatedWindowSession !== instance.dedicatedWindowSession || freshInstance?.bindingToken !== instance.bindingToken || freshWorkflow?.version !== workflow.version ||
    freshInstance?.canvasReviewQueue !== instance.canvasReviewQueue ||
    JSON.stringify(freshWorkflow?.recipe.queue) !== JSON.stringify(workflow.recipe.queue) || JSON.stringify(freshWorkflow?.canvasDelivery ?? null) !== JSON.stringify(workflow.canvasDelivery ?? null)) {
    throw new Error("The saved instance or workflow changed. Review the refreshed row before running.");
  }
  let fresh = await manager.refreshBrowser();
  if (!manager.current()) return;
  if ((worker || !queue) && fresh.bindingToken !== manager.bindingToken) throw new Error("The Chrome session changed. Refresh the instance before running.");
  if ((mode === "watch" || queue) && freshInstitution?.origin !== "https://canvas.strayer.edu") throw new Error("This queue mode requires a verified Strayer institution.");
  if (mode === "canvas-review-queue" && !fresh.canvasReviewQueueAvailable) throw new Error("Reload the updated companion to start a Canvas queue.");
  if (mode === "watch" && (!fresh.watchAvailable || !supportsOpenAttemptWatch(freshWorkflow!))) throw new Error("Watching requires an updated companion and a Strayer rubric workflow with optional feedback only.");
  if (queue && !fresh.queueAvailable) throw new Error(queueCompanionUpdateMessage);
  if (backlog && !fresh.backlogAvailable) throw new Error(backlogCompanionUpdateMessage);
  const checkConfiguration = () => {
    if (freshWorkflow?.canvasDelivery && !fresh.canvasAssessmentCommentDeliveryAvailable) throw new Error(canvasDeliveryUnavailableMessage);
    if (queue && freshWorkflow?.recipe.queue && (!fresh.recordedQueueConfigurationAvailable ||
      (freshWorkflow.recipe.queue.assignment === "all-assignments" && !fresh.generalAssignmentAssessmentAvailable) ||
      (freshWorkflow.recipe.queue.sections !== "all" && !fresh.selectedFacSectionsAvailable))) {
      throw new Error(backlogCompanionUpdateMessage);
    }
  };
  checkConfiguration();
  if (queue && !worker && fresh.backlogAvailable) {
    if (!freshWorkflow?.url) throw new Error("Set this workflow's URL before starting its dedicated window. Use https://fac.strayer.edu/grading/needs-grading for FAC.");
    const existingWindow = !!freshInstance?.dedicatedWindowSession && freshInstance.windowId !== null &&
      fresh.windows.some(window => window.id === freshInstance!.windowId);
    if (freshInstance?.bindingToken && (freshInstance.bindingToken !== fresh.bindingToken || !existingWindow ||
      !fresh.windows.some(window => window.id === freshInstance!.windowId && window.tabs.some(isStrayerQueueTab)))) {
      throw new Error("This execution-bound instance keeps its original Chrome window and session. Restore that window before starting.");
    }
    if (!existingWindow) {
      // Start may create/claim a missing preview. An existing assigned window
      // goes directly to the authoritative queue probe without focus/capture.
      await openWindow();
      if (!manager.current()) return;
      const claimed = await manager.request();
      freshInstance = claimed.instances.find(item => item.id === instance.id);
      const claimedWorkflow = claimed.workflows.find(item => item.id === workflow.id);
      if (!sameScope(freshInstance) || claimedWorkflow?.version !== workflow.version || !freshInstance?.dedicatedWindowSession || freshInstance.windowId === null) {
        throw new Error("The dedicated window could not be verified. Review this instance's window status and retry Start.");
      }
      fresh = await manager.refreshBrowser();
      if (!manager.current()) return;
      if (!fresh.queueAvailable || (backlog && !fresh.backlogAvailable)) throw new Error(backlogCompanionUpdateMessage);
      checkConfiguration();
    }
    if (!freshInstance?.dedicatedWindowSession || freshInstance.windowId === null) {
      throw new Error("The dedicated window could not be verified. Review this instance's window status and retry Start.");
    }
    const preparationBinding = fresh.bindingToken;
    const prepared = await callCompanion({ action: "workerPrepareQueue", ownerId: manager.ownerId, instanceId: instance.id,
      institutionId: instance.institutionId, workflowId: workflow.id, windowId: freshInstance.windowId,
      dedicatedWindowSession: freshInstance.dedicatedWindowSession, bindingToken: fresh.bindingToken });
    if (!manager.current()) return;
    tab = prepared.queueTab;
    // Re-read the connected scope after FAC was opened; never dispatch from a provisional tab.
    fresh = await manager.refreshBrowser();
    if (!manager.current()) return;
    if (preparationBinding !== fresh.bindingToken) throw new Error("The Chrome session changed while preparing FAC. Retry Start.");
    const verified = await manager.request();
    const verifiedInstance = verified.instances.find(item => item.id === instance.id);
    const verifiedWorkflow = verified.workflows.find(item => item.id === workflow.id);
    const verifiedInstitution = verified.institutions.find(item => item.id === instance.institutionId);
    if (!manager.current()) return;
    if (!sameScope(verifiedInstance) || verifiedInstance?.windowId !== freshInstance.windowId ||
      verifiedInstance?.dedicatedWindowSession !== freshInstance.dedicatedWindowSession || verifiedWorkflow?.version !== freshWorkflow.version ||
      verifiedInstance?.bindingToken !== freshInstance.bindingToken || verifiedInstitution?.origin !== freshInstitution?.origin ||
      JSON.stringify(verifiedWorkflow?.recipe.queue) !== JSON.stringify(freshWorkflow.recipe.queue) || JSON.stringify(verifiedWorkflow?.canvasDelivery ?? null) !== JSON.stringify(freshWorkflow.canvasDelivery ?? null)) {
      throw new Error("The saved queue scope changed while preparing FAC. Review the refreshed row before starting.");
    }
  }
  if (queue && !fresh.queueAvailable) throw new Error(queueCompanionUpdateMessage);
  if (backlog && !fresh.backlogAvailable) throw new Error(backlogCompanionUpdateMessage);
  checkConfiguration();
  const command = instanceRunRequest(manager.ownerId, freshWorkflow!, freshInstance!, freshInstitution, fresh.windows, tab, fresh.bindingToken, mode === "queue-backlog" ? "queue" : mode);
  await manager.request({ action: "bindInstance", workflowId: workflow.id, instanceId: instance.id, institutionId: freshInstance!.institutionId,
    expectedInstitutionRevision: freshInstance!.institutionRevision ?? 0, windowId: freshInstance!.windowId, bindingToken: fresh.bindingToken,
    ...(mode === "canvas-review-queue" && { canvasReviewQueue: true }) });
  if (!manager.current()) return;
  const reply = await callCompanion({ ...command, mode: queue ? "queue" : mode, ...(queue && policy ? { queuePolicy: policy } : {}) });
  if (!manager.current()) return;
  if (!reply.worker || reply.worker.ownerId !== manager.ownerId || reply.worker.instanceId !== instance.id) throw new Error("The companion returned no verified instance outcome. Refresh status before retrying.");
  if (queue && !worker && !["running", "watching", "idle"].includes(reply.worker.state)) {
    await manager.refreshWorkers().catch(() => {});
    throw new Error(reply.worker.status || reply.worker.reason || `This instance did not start (${reply.worker.state}).`);
  }
  await manager.refreshWorkers();
  return reply.worker;
}
