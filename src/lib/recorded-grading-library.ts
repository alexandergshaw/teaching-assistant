import type { LmsType } from "./institution-directory";
import type { RecordingRecipe } from "./recording-workflow";

type GradingLms = Extract<LmsType, "canvas" | "blackboard" | "brightspace">;

interface Institution {
  id: string;
  ownerId: string;
  lmsType: string;
}

export interface SavedGradingWorkflowVersion {
  ownerId: string;
  workflowId: string;
  version: number;
  lmsFamily: GradingLms;
  assignmentType: string;
  variant: string | null;
  reviewStatus: "draft" | "reviewed" | "retired";
  recipe: RecordingRecipe;
}

function gradingLms(value: string): GradingLms | null {
  const family = value.trim().toLowerCase();
  return family === "canvas" || family === "blackboard" || family === "brightspace" ? family : null;
}

function sameWorkflowContent(a: SavedGradingWorkflowVersion, b: SavedGradingWorkflowVersion) {
  return a.lmsFamily === b.lmsFamily && a.assignmentType === b.assignmentType && a.variant === b.variant &&
    a.recipe.title === b.recipe.title && a.recipe.steps.length === b.recipe.steps.length &&
    a.recipe.steps.every((step, index) => {
      const other = b.recipe.steps[index];
      return step.kind === other.kind && step.target === other.target && step.timeSec === other.timeSec;
    });
}

/** Resolve availability from the current owner directory without starting a worker. */
export function deriveRecordedGradingLibrary<T extends SavedGradingWorkflowVersion>({
  ownerId, institutions, workflows,
}: {
  ownerId: string;
  institutions: readonly Institution[];
  workflows: readonly T[];
}) {
  if (!ownerId.trim()) return [];
  const reviewed = new Map<string, { version: T; conflict: boolean }>();
  for (const version of workflows) {
    if (version.ownerId !== ownerId || version.reviewStatus !== "reviewed") continue;
    if (!version.workflowId.trim() || !Number.isSafeInteger(version.version) || version.version < 1) continue;
    if (!version.assignmentType?.trim() || (version.variant !== null && !version.variant?.trim())) continue;
    const previous = reviewed.get(version.workflowId);
    if (!previous || previous.version.version < version.version) {
      reviewed.set(version.workflowId, { version, conflict: false });
    } else if (previous.version.version === version.version && !sameWorkflowContent(previous.version, version)) {
      previous.conflict = true;
    }
  }
  const byFamily = new Map<GradingLms, T[]>();
  for (const { version, conflict } of reviewed.values()) {
    if (conflict) continue;
    const versions = byFamily.get(version.lmsFamily);
    if (versions) versions.push(version);
    else byFamily.set(version.lmsFamily, [version]);
  }
  return institutions.filter(institution => institution.ownerId === ownerId).map(institution => {
    const lmsFamily = gradingLms(institution.lmsType);
    return { institutionId: institution.id, lmsFamily, workflows: lmsFamily ? [...(byFamily.get(lmsFamily) ?? [])] : [] };
  });
}
