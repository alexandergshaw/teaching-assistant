import type { ManagedWorkflow } from "@/lib/recorded-workflow-manager";
import type { WorkerSnapshot } from "./companion-client";

const reasonLabels: Record<string, string> = {
  "submission-complete": "Assessment and feedback submitted",
  "prior-feedback-review": "Existing feedback needs attempt review; preserved",
  "draft-ready": "Draft ready; nothing posted",
  "existing-work": "Existing work preserved",
  "no-longer-listed": "Attempt no longer listed in the verified queue",
  "generation-review": "Feedback generation needs review",
  "identity-review": "Attempt identity needs review",
  "rubric-review": "Native rubric needs review",
  "submission-review": "Submitted artifact needs review",
  "target-review": "Browser target needs review",
  "assessment-review": "Assessment evidence needs review",
  "manual-review": "Instructor review needed",
};
const authorizationLabels: Record<string, string> = {
  verified: "Account assignment verified",
  "temporary-unavailable": "Account check temporarily unavailable",
  "sign-in-required": "Sign in to the original account",
  "assignment-changed": "Saved account assignment needs verification",
};

/** Only canonical section labels, allowlisted explanations and aggregate counts reach this view. */
export function workerQueueEvidence(worker: WorkerSnapshot | undefined, workflow: ManagedWorkflow, ownerId: string) {
  if (!ownerId || !worker || worker.ownerId !== ownerId || worker.workflowId !== workflow.id || worker.workflowVersion !== workflow.version || worker.mode !== "queue") return null;
  const evidence = worker.queueDiagnostics;
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) return null;
  const config = workflow.recipe.queue;
  const course = config?.courseCode ?? "CIS376";
  if (!/^[A-Z]{2,8}[0-9]{2,4}$/.test(course)) return null;
  const sections = Array.isArray(evidence.verifiedSections) ? [...new Set(evidence.verifiedSections.filter(label => {
    if (typeof label !== "string" || label.length > 40) return false;
    const match = /^([A-Z]{2,8}[0-9]{2,4})-([0-9]{3})-([0-9]{1,12})$/.exec(label);
    return !!match && match[1] === course && match[2] !== "000" && (!config || config.sections === "all" || config.sections.includes(match[2]));
  }))].sort() : [];
  const reasons: { code: string; label: string; count: number }[] = [];
  const seen = new Set<string>();
  if (Array.isArray(evidence.reasons)) for (const value of evidence.reasons) {
    if (!value || typeof value.code !== "string" || !Object.hasOwn(reasonLabels, value.code) || seen.has(value.code) || !Number.isSafeInteger(value.count) || value.count <= 0) continue;
    seen.add(value.code);
    reasons.push({ code: value.code, label: reasonLabels[value.code], count: value.count });
  }
  const code = evidence.authorization?.code;
  const authorization = typeof code === "string" && Object.hasOwn(authorizationLabels, code) ? authorizationLabels[code] : undefined;
  const awaitingEvidence = Array.isArray(evidence.verifiedSections) && !evidence.verifiedSections.length && Array.isArray(evidence.reasons) && !evidence.reasons.length && !evidence.authorization;
  return sections.length || reasons.length || authorization || awaitingEvidence ? { sections, reasons, authorization } : null;
}
