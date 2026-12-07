import type { ManagedInstance, ManagedWorkflow } from "./recorded-workflow-manager";

export const queuePaginationError = "The FAC queue must show every result on one page before observing new submissions.";
export const queueEvidenceReason = "watch-evidence-unavailable";
export type QueueArchive = {
  successorId: string;
  updatedAt: number;
  tabId: number;
  reason: typeof queueEvidenceReason;
  status: typeof queuePaginationError;
};

/** Recognize the 1.4.0 terminal observation error, before an attempt was selected. */
export function queueRecoveryEvidence(raw: unknown, ownerId: string | undefined, workflow: ManagedWorkflow, instance: ManagedInstance) {
  if (!ownerId || !raw || typeof raw !== "object" || instance.windowId === null || !instance.bindingToken || !instance.dedicatedWindowSession ||
      workflow.id !== instance.workflowId || workflow.recipe.steps.length !== 2 ||
      workflow.recipe.steps[0].kind !== "rubricFromReport" || workflow.recipe.steps[1].kind !== "generateFeedback") return null;
  const w = raw as Record<string, unknown>;
  if (w.ownerId !== ownerId || w.workflowId !== workflow.id || w.workflowVersion !== workflow.version || w.instanceId !== instance.id ||
      w.institutionId !== instance.institutionId || w.institutionOrigin !== "https://canvas.strayer.edu" ||
      w.windowId !== instance.windowId || w.bindingToken !== instance.bindingToken || w.dedicatedWindowSession !== instance.dedicatedWindowSession ||
      w.mode !== "queue" || w.state !== "blocked" || w.reason !== queueEvidenceReason || w.status !== queuePaginationError ||
      w.key !== "https://fac.strayer.edu/grading/needs-grading" || w.approvedScope !== null || w.activeTabId != null || w.activeKey != null ||
      w.queueCandidate != null || w.queueWeek != null || w.resumeToken != null || w.completedAttempt || w.inFlight ||
      typeof w.updatedAt !== "number" || !Number.isSafeInteger(w.updatedAt) || w.updatedAt <= 0 ||
      typeof w.tabId !== "number" || !Number.isSafeInteger(w.tabId) || w.tabId < 0) return null;
  return { updatedAt: w.updatedAt, tabId: w.tabId, reason: queueEvidenceReason, status: queuePaginationError } as const;
}

/** Retain only the identity and status fields verified for a never-dispatched run. */
export function queueRecoveryCommand(raw: unknown, ownerId: string, workflow: ManagedWorkflow, instance: ManagedInstance,
  observed: Pick<QueueArchive, "updatedAt" | "tabId">, browser: { version?: string; bindingToken: string }, successorId: string) {
  const evidence = queueRecoveryEvidence(raw, ownerId, workflow, instance);
  if (browser.version !== "1.4.0" || browser.bindingToken !== instance.bindingToken ||
      !evidence || evidence.tabId !== observed.tabId || evidence.updatedAt !== observed.updatedAt) {
    throw new Error("The original blocked run could not be verified in Replay Companion 1.4.0. Refresh its status before recovering.");
  }
  return { action: "recoverQueueInstance", workflowId: workflow.id, instanceId: instance.id, successorId,
    expectedInstitutionRevision: instance.institutionRevision ?? 0, companionVersion: browser.version,
    worker: { ...evidence, mode: "queue", state: "blocked", ownerId, workflowId: workflow.id, workflowVersion: workflow.version,
      instanceId: instance.id, institutionId: instance.institutionId, institutionOrigin: "https://canvas.strayer.edu",
      bindingToken: instance.bindingToken, windowId: instance.windowId, dedicatedWindowSession: instance.dedicatedWindowSession,
      key: "https://fac.strayer.edu/grading/needs-grading", approvedScope: null } };
}
