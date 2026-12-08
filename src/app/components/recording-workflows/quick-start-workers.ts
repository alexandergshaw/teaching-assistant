import type { ManagedInstance, ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import { canvasDeliveryUnavailableMessage, supportsQueueMonitor } from "./companion-client";
import { startInstanceWorker } from "./start-instance-worker";
import type { useWorkflowManager } from "./useWorkflowManager";
import type { useWorkflowWindowPreviews } from "./useWorkflowWindowPreviews";

type Manager = ReturnType<typeof useWorkflowManager>;
export type QuickStartTarget = { instance: ManagedInstance; workflow: ManagedWorkflow; institution: string; unavailable: string };
export type QuickStartOutcome = { state: "starting" | "started" | "failed"; reason: string };

export function quickStartTargets(manager: Manager): QuickStartTarget[] {
  return (manager.data?.instances ?? []).flatMap(instance => {
    const workflow = manager.data?.workflows.find(item => item.id === instance.workflowId);
    const institution = manager.data?.institutions.find(item => item.id === instance.institutionId);
    if (!workflow?.recipe.queue || instance.archivedQueueRun || !supportsQueueMonitor(workflow) || institution?.origin !== "https://canvas.strayer.edu") return [];
    const worker = manager.workers.find(item => item.instanceId === instance.id);
    const saved = workflow.recipe.queue;
    const unavailable = worker ? `${worker.state}: ${worker.status || worker.reason || "Use this instance's run controls."}`
      : !workflow.assignmentInstitutionIds.includes(instance.institutionId) ? "Institution assignment was removed."
      : !workflow.url ? "Set the workflow URL before starting."
      : instance.bindingToken && manager.bindingToken && instance.bindingToken !== manager.bindingToken ? "This instance belongs to another Chrome session."
      : !manager.bindingToken ? "Connect the Chrome companion, then refresh Chrome windows."
      : workflow.canvasDelivery && !manager.canvasAssessmentCommentDeliveryAvailable ? canvasDeliveryUnavailableMessage
      : !manager.backlogAvailable || !manager.queueAvailable || (saved && !manager.recordedQueueConfigurationAvailable) ||
        (saved?.assignment === "all-assignments" && !manager.generalAssignmentAssessmentAvailable) ||
        (saved && saved.sections !== "all" && !manager.selectedFacSectionsAvailable)
        ? "Download and reload the updated companion, then refresh Chrome windows."
      : "";
    return [{ instance, workflow, institution: institution.label, unavailable }];
  });
}

/** A click owns its explicit ID snapshot; failures never widen it or cancel other IDs. */
export class QuickStartWorkers {
  private busy = false;
  async start(ids: readonly string[], targets: readonly QuickStartTarget[], manager: Manager,
    windows: Pick<ReturnType<typeof useWorkflowWindowPreviews>, "action">,
    update: (id: string, outcome: QuickStartOutcome) => void) {
    if (this.busy || !manager.current()) return;
    this.busy = true;
    try {
      for (const id of new Set(ids)) {
        if (!manager.current()) break;
        const target = targets.find(item => item.instance.id === id);
        if (!target) continue;
        const { instance, workflow } = target;
        if (target.unavailable) { update(id, { state: "failed", reason: target.unavailable }); continue; }
        update(id, { state: "starting", reason: "Verifying saved scope and preparing its dedicated window…" });
        try {
          await startInstanceWorker({ manager, workflow, instance,
            mode: workflow.recipe.queue?.policy === "one-new" ? "queue" : "queue-backlog",
            openWindow: () => windows.action(instance.id, "workflowWindowOpen") });
          if (manager.current()) update(id, { state: "started", reason: workflow.canvasDelivery ? "Started with the saved Canvas delivery preference." : "Started. Feedback remains unposted." });
        } catch (error) {
          if (manager.current()) update(id, { state: "failed", reason: error instanceof Error ? error.message : "Could not start this instance." });
        }
      }
    } finally { this.busy = false; }
  }
}
