import { supportsCanvasReviewQueue, workflowExecutionRecipe, type CanvasDelivery, type ManagedInstance, type ManagedInstitution, type ManagedWorkflow } from "@/lib/recorded-workflow-manager";

export type CompanionTab = { id: number; key: string; title: string; origin: string; canvasDashboard?: boolean };
export type CompanionWindow = { id: number; tabs: CompanionTab[] };
export type WorkerQueueDiagnostics = {
  verifiedSections: string[];
  reasons: { code: string; label: string; count: number }[];
  authorization?: { code: string; label: string };
};
export type WorkerSnapshot = {
  ownerId: string; instanceId: string; workflowId: string; workflowVersion: number;
  windowId: number; tabId: number; key: string;
  institutionId?: string; institutionOrigin?: string; institutionRevision?: number;
  bindingToken?: string; dedicatedWindowSession?: string; inFlight?: boolean;
  state: "running" | "watching" | "idle" | "pausing" | "paused" | "stopping" | "stopped" | "completed" | "blocked" | "manual";
  mode?: "once" | "watch" | "queue" | "canvas-review-queue";
  queuePolicy?: "existing-and-new" | "one-new";
  queueCounts?: { pending: number; drafted: number; skipped: number; needsReview: number; submitted?: number; closed?: number };
  queueDiagnostics?: WorkerQueueDiagnostics;
  canvasDelivery?: CanvasDelivery;
  approvedScope?: string;
  reason: string; status: string; updatedAt: number | string;
};
export type CompanionReply = {
  version?: string; error?: string; windows?: CompanionWindow[]; bindingToken?: string;
  capabilities?: { explicitStrayerTab: boolean; automaticMonitoring: boolean; pauseAtSafeBoundary: boolean; watchOpenStrayerAttempts?: boolean; queueDiscovery?: boolean; facCourseSelection?: boolean; generalAssignmentAssessment?: boolean; selectedFacSections?: boolean; queueBacklog?: boolean; recordedQueueConfiguration?: boolean; canvasAssessmentCommentDelivery?: boolean; canvasDeliveryPreflight?: boolean; canvasReviewQueue?: boolean; queueRecovery?: boolean };
  queueTab?: CompanionTab;
  worker?: WorkerSnapshot; workers?: WorkerSnapshot[];
};
type Runtime = { lastError?: { message?: string }; sendMessage(id: string, message: object, callback: (reply?: CompanionReply) => void): void };

/** Account changes revoke execution even while the Workflows view is unmounted. */
export function notifyCompanionAccountChange(previousOwnerId: string | null, nextOwnerId: string | null) {
  if (!previousOwnerId || previousOwnerId === nextOwnerId || typeof window === "undefined") return;
  void callCompanion({ action: "workerStopOwner", ownerId: previousOwnerId }).catch(() => {
    // Background workers independently check the app owner before dispatch.
  });
}

export function callCompanion<T = CompanionReply>(message: object): Promise<T> {
  const runtime = (window as Window & { chrome?: { runtime?: Runtime } }).chrome?.runtime;
  if (!runtime?.sendMessage) return Promise.reject(new Error("Open this app in Chrome with the updated companion enabled."));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The companion did not return a result. Refresh status before retrying; an already dispatched action may still finish.")), 15000);
    try {
      runtime.sendMessage("faemikklcnkaoaopggpgelpdlgkdbkpf", message, reply => {
        clearTimeout(timer);
        if (runtime.lastError || !reply) reject(new Error(runtime.lastError?.message || "The companion did not respond."));
        else if (reply.error) reject(new Error(reply.error));
        else resolve(reply as T);
      });
    } catch (error) { clearTimeout(timer); reject(error); }
  });
}

export function readCompanionWindows(reply: CompanionReply): CompanionWindow[] {
  if (!reply.capabilities?.explicitStrayerTab || !Array.isArray(reply.windows) || !reply.bindingToken) {
    throw new Error("Update the Chrome companion to version 1.2.0 or later, then refresh windows.");
  }
  return reply.windows;
}

export const isStrayerQueueTab = (tab: CompanionTab) => tab.origin === "https://fac.strayer.edu" && tab.key === "https://fac.strayer.edu/grading/needs-grading";
export const isCanvasDashboardTab = (tab: CompanionTab, origin: string | null | undefined) =>
  tab.origin === origin && tab.canvasDashboard === true;

export const queueCompanionUpdateMessage = "Update or reload the Chrome companion with automatic FAC course selection, then refresh Chrome windows before starting or resuming a queue monitor.";
export const backlogCompanionUpdateMessage = "Use Download companion above, extract the updated files into the unpacked extension folder, and reload the companion in chrome://extensions. Then refresh Chrome windows to enable grading existing submissions and watching for new ones.";
export const canvasDeliveryUnavailableMessage = "Canvas submission is unavailable in this companion. Choose unposted drafts in this workflow's Canvas delivery settings, or connect a companion that explicitly supports verified rubric and comment delivery.";

export function readCompanionRunCapabilities(reply: CompanionReply) {
  const capabilities = reply.capabilities;
  const queueAvailable = capabilities?.explicitStrayerTab === true && capabilities.automaticMonitoring === true &&
    capabilities.pauseAtSafeBoundary === true && capabilities.queueDiscovery === true && capabilities.facCourseSelection === true;
  return {
    canvasReviewQueueAvailable: capabilities?.canvasReviewQueue === true && capabilities.automaticMonitoring === true && capabilities.pauseAtSafeBoundary === true,
    watchAvailable: capabilities?.watchOpenStrayerAttempts === true,
    queueAvailable,
    backlogAvailable: queueAvailable && capabilities?.queueBacklog === true,
    recordedQueueConfigurationAvailable: queueAvailable && capabilities?.recordedQueueConfiguration === true,
    generalAssignmentAssessmentAvailable: queueAvailable && capabilities?.recordedQueueConfiguration === true && capabilities?.generalAssignmentAssessment === true,
    selectedFacSectionsAvailable: queueAvailable && capabilities?.recordedQueueConfiguration === true && capabilities?.selectedFacSections === true,
    canvasAssessmentCommentDeliveryAvailable: capabilities?.explicitStrayerTab === true && capabilities?.canvasAssessmentCommentDelivery === true,
    queueRecoveryAvailable: queueAvailable && capabilities?.queueRecovery === true,
  };
}

export function instanceRunRequest(ownerId: string, workflow: ManagedWorkflow, instance: ManagedInstance,
  institution: ManagedInstitution | undefined, windows: CompanionWindow[], selectedTab: CompanionTab | undefined, bindingToken: string, mode: NonNullable<WorkerSnapshot["mode"]> = "once") {
  if (!ownerId.trim()) throw new Error("Sign in before running a workflow.");
  if (instance.archivedQueueRun) throw new Error("This previous queue run is read-only.");
  if (!institution?.origin) throw new Error("Set a verified LMS URL for this institution before running.");
  if (!workflow.assignmentInstitutionIds.includes(instance.institutionId)) throw new Error("Assign this workflow to the institution before running.");
  if (workflow.id !== instance.workflowId || institution.id !== instance.institutionId) throw new Error("The workflow or institution binding changed. Refresh the library.");
  const origin = new URL(institution.origin).origin;
  if (origin !== institution.origin || !origin.startsWith("https://")) throw new Error("The institution needs an exact HTTPS LMS origin before running.");
  const target = windows.find(item => item.id === instance.windowId)?.tabs.find(tab => tab.id === selectedTab?.id && tab.key === selectedTab.key);
  if (!target) throw new Error("Refresh Chrome windows and select the current attempt within this instance's window.");
  if (mode === "queue") {
    if (origin !== "https://canvas.strayer.edu" || !instance.dedicatedWindowSession || !isStrayerQueueTab(target) || !supportsQueueMonitor(workflow)) throw new Error("Queue monitoring requires the Strayer Faculty Assistant Center Needs Grading page in the assigned dedicated window and a report-backed quiz workflow.");
  } else if (target.origin !== origin) throw new Error("The selected tab does not match this institution's LMS origin.");
  if ((mode === "canvas-review-queue") !== Boolean(instance.canvasReviewQueue) ||
      mode === "canvas-review-queue" && (!supportsCanvasReviewQueue(workflow, origin) || !isCanvasDashboardTab(target, origin))) {
    throw new Error("Select the bound Canvas dashboard for this Rize or MPCC review workflow.");
  }
  if (!bindingToken) throw new Error("Refresh Chrome windows before running.");
  const recipe = workflowExecutionRecipe(workflow);
  if (workflow.canvasDelivery && (origin !== "https://canvas.strayer.edu" || mode !== "queue" || !recipe.queue || !supportsQueueMonitor(workflow))) throw new Error("Canvas submission requires this saved Strayer queue workflow. Other runs support unposted drafts only.");
  if (origin !== "https://canvas.strayer.edu" && recipe.steps.some(step => step.kind === "rubricFromReport" || step.kind === "generateFeedback")) throw new Error("Report-backed grading is currently available only for verified Strayer attempts.");
  return { action: "workerStart", ownerId, instanceId: instance.id, workflowId: workflow.id, workflowVersion: workflow.version,
    institutionId: institution.id, institutionOrigin: origin, windowId: instance.windowId, tabId: target.id, key: target.key,
    bindingToken, recipe, ...(workflow.canvasDelivery ? { canvasDelivery: workflow.canvasDelivery } : {}), ...(mode === "queue" ? { dedicatedWindowSession: instance.dedicatedWindowSession, institutionRevision: instance.institutionRevision ?? 0 } : {}) };
}

export const activeWorker = (worker?: WorkerSnapshot) => !!worker && ["running", "watching", "idle", "pausing", "stopping"].includes(worker.state);

export const supportsOpenAttemptWatch = (workflow: ManagedWorkflow) => workflow.recipe.steps.length > 0 && workflow.recipe.steps.length <= 2 &&
  workflow.recipe.steps[0].kind === "rubricFromReport" && workflow.recipe.steps.every(step => ["rubricFromReport", "generateFeedback"].includes(step.kind));

export const supportsQueueMonitor = (workflow: ManagedWorkflow) => workflow.recipe.steps.length === 2 &&
  workflow.recipe.steps[0].kind === "rubricFromReport" && workflow.recipe.steps[1].kind === "generateFeedback";

export function selectedAttemptScope(tab?: CompanionTab, worker?: WorkerSnapshot): string | null {
  try {
    const fields: unknown = JSON.parse(worker?.approvedScope || tab?.key || "null");
    if (!Array.isArray(fields)) return null;
    const offset = worker?.approvedScope ? 1 : 0;
    const path = fields[offset], assignment = fields[offset + 1];
    const course = typeof path === "string" ? path.match(/^\/courses\/(\d+)\/gradebook\/speed_grader\/?$/)?.[1] : undefined;
    return course && typeof assignment === "string" && /^\d+$/.test(assignment) ? `Course ${course}, assignment ${assignment}` : null;
  } catch { return null; }
}
