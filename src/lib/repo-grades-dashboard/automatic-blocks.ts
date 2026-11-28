import type { AutomaticRepoGradeTargetState } from "./automatic-status";
import { automaticReasonLabel } from "./automatic-reason-label";

export const AUTOMATIC_GRADE_DETAIL_STATES: readonly AutomaticRepoGradeTargetState[] =
  ["blocked", "embedded-profile-required", "partial", "no-submission", "failed", "unknown"];

export type AutomaticRepoGradeBlock = {
  repo: string;
  folder: string;
  sourceRef: string;
  explanation: string;
  partial?: true;
  outcome?: "failed" | "unknown";
  noSubmission?: true;
  sourceSha?: string;
  noSubmissionStale?: true;
  noSubmissionExplicit?: true;
  observedSourceSha?: string;
  observedSourceRef?: string;
  priorAttempt?: true;
  observedState?: string;
  observedRunStartedAt?: string;
  runStartedAt?: string;
};

export function automaticTargetProblemLabel(block: Pick<AutomaticRepoGradeBlock, "outcome" | "partial">): string {
  if (block.outcome === "failed") return "Automatic grading failed";
  if (block.outcome === "unknown") return "Automatic grading outcome unknown";
  return block.partial ? "Automatic grading incomplete" : "Automatic grading blocked";
}

/** The legacy `failed` reason describes rubric preparation in that surface,
 * but cannot establish that cause for an individual grading target. */
export function automaticTargetReasonLabel(state: string, reason: string | null): string {
  return (state === "failed" || state === "unknown") && reason === "failed"
    ? "The recorded grading attempt failed. Check grading history before retrying."
    : automaticReasonLabel(state === "embedded-profile-required" ? state : reason);
}

export type AutomaticRepoGradeBlocks = {
  status: "loaded";
  run: { id: string; startedAt: string; discoveryExplanation: string | null } | null;
  targets: AutomaticRepoGradeBlock[];
}
  | { status: "unavailable" };
