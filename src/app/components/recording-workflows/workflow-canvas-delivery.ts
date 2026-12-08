import type { CanvasDelivery, ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import { canvasDeliveryUnavailableMessage, supportsQueueMonitor } from "./companion-client";
import type { useWorkflowManager } from "./useWorkflowManager";

type Manager = ReturnType<typeof useWorkflowManager>;
export const canvasSubmissionPreference: CanvasDelivery = { kind: "canvas-assessment-and-comment", protocol: 1, closeCompletedTabs: "automation-created-only" };

export function supportsCanvasDeliverySetting(workflow: ManagedWorkflow, manager: Manager) {
  return workflow.recipe.queue?.assignment === "all-assignments" && workflow.recipe.queue.policy === "existing-and-new" &&
    supportsQueueMonitor(workflow) && workflow.assignmentInstitutionIds.length > 0 &&
    workflow.assignmentInstitutionIds.every(id => manager.data?.institutions.some(institution => institution.id === id && institution.origin === "https://canvas.strayer.edu"));
}

export async function saveCanvasDeliveryPreference(manager: Manager, workflow: ManagedWorkflow, expectedVersion: number, canvasDelivery: CanvasDelivery | null) {
  if (!manager.current()) return false;
  if (canvasDelivery) {
    if (!supportsCanvasDeliverySetting(workflow, manager)) throw new Error("Canvas submission requires a saved Strayer queue and Strayer institution assignments.");
    const fresh = await manager.refreshBrowser();
    if (!manager.current()) return false;
    if (!fresh.canvasAssessmentCommentDeliveryAvailable) throw new Error(canvasDeliveryUnavailableMessage);
  }
  await manager.request({ action: "setCanvasDelivery", workflowId: workflow.id, expectedVersion, canvasDelivery });
  return manager.current();
}
