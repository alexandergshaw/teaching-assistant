import { validModule14Omissions, buildUnverifiedExecutionDraft } from "./review-draft";
import "server-only";

import { validateGithubOwnerRepo } from "@/lib/github-ref-name";
import { asGithubHttpError, GithubGradeSourceRateLimitError } from "@/lib/github-http-error";
import { classifyGithubFailure } from "@/lib/github-rate-limit";
import { isGithubCommitSha } from "@/lib/github.repos";
import { evaluateRepoGrade, type RepoGradePartialReason, type RepoGradeResponse } from "@/lib/repo-grade-evaluator";
import { createGradeCallSink } from "@/lib/grade/grade-item-diagnostic";
import type { LlmExecutionPolicy } from "@/lib/llm";
import { parseEarnedPossibleScore } from "@/lib/grade/parsing";
import { matchesFrozenRubricScore } from "./frozen-rubric-score";
import { isUngraded } from "@/lib/grade/types";
import { validModule12Evidence } from "@/lib/grade/module12-evidence";
import { isModule14SourceOnlyAssignment } from "@/lib/grade/module14-optional-artifact";
import { validGeneralExecutionEvidence, generalEvidenceScorable, validGeneralSourceReview } from "@/lib/grade/general-execution-evidence";
import { requireAppOwner } from "@/lib/supabase/auth";
import { table } from "@/lib/supabase/courses.row";
import type {
  RepoGradeClaimStatus, RepoGradeCourseConfig, RepoGradeFeedbackField, RepoGradeResultRecord,
} from "@/lib/supabase/types.repo-grades-dashboard";
import { discoverRepoGradeSources, type RepoGradeDiscovery } from "./discovery";
import { automaticRepoGradeSnapshotBasis, type AutomaticRepoGradeSnapshot } from "./automatic-snapshot";
import { repoGradeDiscoveryEnabled } from "./discovery-mode";
import { repoGradeAdmissionMode, runWithRepoGradeAdmission } from "./admission";
import { isEmbeddedRepoGradeStartupProfile, restoreRepoGradeProfile, restoreRepoGradeRubric, type RepoGradeProfile } from "./profile";
import { readCurrentRepoGradeProfilesForOwner } from "./profile-store";
import type { PreparedRepoGradeReadme, RepoGradePreparationFailure } from "./preparation-runtime";
import type { RepoGradeCourseKindBasis } from "./preparation-ledger";
import type { RepoGradeStartupTarget } from "./scheduler";
import {
  unretainedRepoGradeFeedbackField, validRepoGradeCohortId,
  type RepoGradeAutomaticSettlement, type RepoGradeClaim, type RepoGradePreparedProvenance,
} from "./state";

const COURSE_COLUMNS = "github_org, repos, rubric_name, rubric_data, repo_module_pairing, student_repos, name, course_kind";

type CoursePlan = {
  accountId: string;
  courseId: string;
  courseConfig: RepoGradeCourseConfig;
  discovery: RepoGradeDiscovery;
  folderSources: ReadonlyMap<string, string | null>;
  courseKindBasis?: RepoGradeCourseKindBasis;
  snapshotBasis?: string;
};

/** The saved organization is the existing Repo Grades scope. Course codebases
 * and student mappings serve other callers and do not filter this inventory. */
export async function planRepoGradeCourse(
  accountId: string, courseId: string, snapshot?: AutomaticRepoGradeSnapshot,
): Promise<CoursePlan | null> {
  const { data, error }: { data: (RepoGradeCourseConfig & { name: string | null; course_kind: string | null }) | null; error: unknown } = await table().select(COURSE_COLUMNS)
    .eq("user_id", accountId).eq("id", courseId).maybeSingle();
  if (error) throw new Error("Repository grading course storage is unavailable");
  if (!data) return null;
  const { name, course_kind, ...courseConfig } = data;
  const courseKindBasis: RepoGradeCourseKindBasis | undefined = (name === null || typeof name === "string")
    && (course_kind === null || typeof course_kind === "string") ? [name, course_kind] : undefined;
  const organization = courseConfig.github_org?.trim();
  if (!organization || !repoGradeDiscoveryEnabled()) {
    if (snapshot) return null;
    const discovery: RepoGradeDiscovery = organization
      ? { status: "blocked", reason: "branch-aware-discovery-disabled" }
      : { status: "not-configured" };
    return { accountId, courseId, courseConfig, discovery, folderSources: new Map(), courseKindBasis };
  }
  const folderSources = await readCurrentRepoGradeProfilesForOwner(accountId, courseId);
  const snapshotBasis = automaticRepoGradeSnapshotBasis(accountId, courseId, courseConfig, courseKindBasis, folderSources);
  if (snapshot) return snapshot.basis === snapshotBasis
    ? { accountId, courseId, courseConfig, discovery: snapshot.discovery, folderSources, courseKindBasis, snapshotBasis }
    : null;
  const discovery = await discoverRepoGradeSources({ accountId, organization, folderSources });
  return { accountId, courseId, courseConfig, discovery, folderSources, courseKindBasis, snapshotBasis };
}

type PinnedInput = {
  repo: string; folder: string; sourceCommit: string; profile: RepoGradeProfile; rubric: string; runCode: boolean; targetedModule12?: boolean; targetedGeneric?: boolean;
  executionDeadlineMs?: number;
  preparedReadme?: PreparedRepoGradeReadme;
  beforeDispatch?: LlmExecutionPolicy["beforeDispatch"];
  artifactExecutionContext?: { claim: RepoGradeClaim; run: { runId: string; lease: string }; recovery: boolean };
};
type PinnedEvaluation = RepoGradeResponse | { knownFailure: true };

type AutomaticRuntime = {
  deadlineMs?: number;
  startupBatchId?: string;
  targetedRun?: { runId: string; lease: string };
  changedRefreshRun?: { runId: string; lease: string };
  recoveryRun?: { runId: string; lease: string; capability?: "text-extension-v1" | "artifact-continuation-v1" };
  fencedRun?: { runId: string; lease: string };
  deferSourceThrottle?: boolean;
  loadPreparedProfile(scope: {
    accountId: string; courseId: string; folder: string;
  }): Promise<{
    profile: RepoGradeProfile;
    cohortId: string;
    receipt: unknown;
    preparedReadme?: PreparedRepoGradeReadme;
    preparation?: RepoGradePreparedProvenance;
  } | RepoGradePreparationFailure | { status: "embedded-profile-required" } | null>;
  evaluatePinned?: (input: PinnedInput) => Promise<PinnedEvaluation>;
};

const PINNED_EVALUATION_BUDGET_MS = 45_000;
const MODULE12_EVALUATION_BUDGET_MS = 245_000;
const MODULE12_MINIMUM_BUDGET_MS = 230_000;
const GENERIC_EVALUATION_BUDGET_MS = 245_000;
const GENERIC_MINIMUM_BUDGET_MS = 230_000;

/** Only the admitted runner invokes the real evaluator. The injected loader
 * must supply a previously prepared cohort, including its exact receipt. */
async function evaluatePinnedRepoGrade(input: PinnedInput): Promise<PinnedEvaluation> {
  const { repo, folder, sourceCommit, profile, rubric, runCode, beforeDispatch, preparedReadme } = input;
  const [owner, name, extra] = repo.split("/");
  // The sandbox has its own timeout and result contract. A persisted opt-in
  // requires a coordinated execution policy before automatic dispatch.
  if ((runCode && !input.targetedModule12 && !input.targetedGeneric) || !owner || !name || extra !== undefined || repo.trim() !== repo
    || !validateGithubOwnerRepo(owner, name) || !isGithubCommitSha(sourceCommit)) return { knownFailure: true };

  const callSink = createGradeCallSink();
  const budgetMs = runCode && (input.targetedModule12 || input.targetedGeneric)
    ? Math.min(input.targetedGeneric ? GENERIC_EVALUATION_BUDGET_MS : MODULE12_EVALUATION_BUDGET_MS, (input.executionDeadlineMs ?? 0) - Date.now())
    : PINNED_EVALUATION_BUDGET_MS;
  if (budgetMs < (runCode ? (input.targetedGeneric ? GENERIC_MINIMUM_BUDGET_MS : MODULE12_MINIMUM_BUDGET_MS) : 1)) return { knownFailure: true };
  const deadlineMs = Date.now() + budgetMs;
  const signal = AbortSignal.timeout(budgetMs);
  let dispatched = false;
  try {
    const response = await evaluateRepoGrade(
      { owner, repo: name }, profile.instructions, rubric, profile.provider, undefined, folder,
      profile.useReadmeInstructions, runCode, profile.applyNamingDeduction, sourceCommit,
      {
        automaticGrader: profile,
        targetedModule12: input.targetedModule12,
        targetedGeneric: input.targetedGeneric,
        artifactExecutionContext: input.artifactExecutionContext,
        preparedReadme,
        modelExecution: {
          deadlineMs, signal, beforeDispatch: beforeDispatch && (async (dispatchSignal) => {
            await beforeDispatch(dispatchSignal);
            // Sandbox and model dispatch both make later transport failures
            // uncertain; do not classify them as a known pre-dispatch failure.
            dispatched = true;
          }),
          ...(profile.provider === "gemini" && {
            pinnedGemini: { model: profile.model, onDispatch: () => { dispatched = true; } },
          }),
        },
        callSink,
        markKnownFailure: () => undefined,
      },
    );
    if ("error" in response && !response.partial && !dispatched) return { knownFailure: true };
    if ("run" in response && profile.provider === "gemini") {
      if (!dispatched || (response.run.results.some(isUngraded) && callSink.failure && callSink.failure !== "unclassified")) {
        return { knownFailure: true };
      }
    }
    return response;
  } catch (error) {
    if (!dispatched) {
      const http = asGithubHttpError(error);
      if (error instanceof GithubGradeSourceRateLimitError
        || (http && classifyGithubFailure(http.status, http.headers, Date.now()).kind === "rate-limited")) {
        return { error: "GitHub rate-limited repository source reads.", partial: true, sourceCommit, reason: "grading-source-rate-limited" };
      }
      return { knownFailure: true };
    }
    throw error;
  }
}

type RunOutcome = RepoGradeAutomaticSettlement["outcome"] | RepoGradeClaimStatus
  | RepoGradePreparationFailure["status"]
  | "ungraded" | "runtime-unavailable" | "deferred-budget" | "unsupported-target-branch" | "embedded-profile-required";

type UnsettledEvaluation = { feedbackRetention?: RepoGradeFeedbackField; unretainedResult: RepoGradeResultRecord };
type RunResult =
  | { status: "deferred-source-throttle"; claim: RepoGradeClaim & { mode: "automatic" | "retry" } }
  | {
      status: Exclude<RunOutcome, "partial">;
      feedbackRetention?: never;
      unretainedResult?: never;
      preparationRetry?: RepoGradePreparationFailure["preparationRetry"];
    }
  | { status: "partial"; reason?: RepoGradePartialReason; feedbackRetention?: never; unretainedResult?: never }
  | { status: "partial"; reason?: never; feedbackRetention: RepoGradeFeedbackField; unretainedResult: RepoGradeResultRecord }
  | ({ status: "unknown" } & UnsettledEvaluation);

function classifyEvaluation(
  response: PinnedEvaluation,
  sourceCommit: string,
  repo: string,
  profile: RepoGradeProfile,
  rubric: string,
  preparedReadme?: PreparedRepoGradeReadme,
  expectedGeneric = false,
  expectedModule14SourceOnly = false,
): Exclude<RunResult, { status: "deferred-source-throttle" }> & { settlement: RepoGradeAutomaticSettlement } {
  if ("knownFailure" in response) return { status: "failed", settlement: { outcome: "failed" } };
  if ("error" in response) {
    if (response.partial && response.sourceCommit === sourceCommit && response.generalExecutionEvidence
      && validGeneralExecutionEvidence(response.generalExecutionEvidence) && response.generalExecutionEvidence.repoCommit === sourceCommit) {
      const reviewFeedback = response.generalSourceReview && validGeneralSourceReview(response.generalSourceReview)
        ? response.generalSourceReview
        : { overall: "Review the pinned source and rubric alongside the execution observations. Test coverage, correctness, and artifact equivalence have not been independently verified.", rubric: [] };
      return { status: "partial", reason: "execution-unverified", settlement: { outcome: "partial", generalExecutionEvidence: response.generalExecutionEvidence, reviewFeedback } };
    }
    return response.partial && response.sourceCommit === sourceCommit
      ? { status: "partial", reason: response.reason, settlement: { outcome: "partial" } }
      : { status: "unknown", settlement: { outcome: "unknown" } };
  }
  if (response.sourceCommit !== sourceCommit || response.fullName !== repo) {
    return { status: "unknown", settlement: { outcome: "unknown" } };
  }
  if (response.digestTruncated !== false) {
    return { status: "partial", reason: response.digestTruncated ? "digest-truncated" : undefined, settlement: { outcome: "partial" } };
  }
  if (profile.useReadmeInstructions && !preparedReadme?.template && !response.readmePath && !profile.instructions) {
    return { status: "unknown", settlement: { outcome: "unknown" } };
  }
  if ("noSubmission" in response) {
    return { status: "no-submission", settlement: { outcome: "no-submission", inputsComplete: true } };
  }
  if (response.rubric !== rubric) {
    return { status: "unknown", settlement: { outcome: "unknown" } };
  }
  if (expectedModule14SourceOnly && (response.reviewReason || response.unexaminedArtifacts?.length)
    && (response.reviewReason !== "execution-unverified" || response.module12Evidence || response.generalExecutionEvidence
      || response.sourceExecutionSummary || response.assessmentMode || response.generalAssessmentMode)) {
    return { status: "partial", reason: "unsupported-submission", settlement: { outcome: "partial" } };
  }
  if (response.verifiedModule14SourceAssessment && (!expectedModule14SourceOnly || !validModule14Omissions(response.unexaminedArtifacts ?? [])
    || response.reviewReason !== "execution-unverified")) return { status: "partial", reason: "unsupported-submission", settlement: { outcome: "partial" } };
  const general = response.generalExecutionEvidence;
  if (expectedGeneric && (!general || !validGeneralExecutionEvidence(general) || general.repoCommit !== sourceCommit)) {
    return { status: "partial", reason: "execution-unverified", settlement: { outcome: "partial" } };
  }
  if (general && (!validGeneralExecutionEvidence(general) || general.repoCommit !== sourceCommit)) {
    return { status: "partial", reason: "execution-unverified", settlement: { outcome: "partial" } };
  }
  if (general && (!generalEvidenceScorable(general) || response.generalAssessmentMode !== "heuristic-source-model"
    )) {
    const candidate = response.run.results.length === 1 ? response.run.results[0] : undefined;
    const reviewFeedback = candidate && !isUngraded(candidate) && !candidate.submissionTruncated ? {
      overall: candidate.overallComment,
      rubric: candidate.rubricAreas.map(item => ({ area: item.area, comment: item.comment })),
    } : response.generalSourceReview ?? {
      overall: "Review the pinned source and rubric alongside the execution observations. Test coverage, correctness, and artifact equivalence have not been independently verified.", rubric: [],
    };
    const hasFeedback = validGeneralSourceReview(reviewFeedback);
    return { status: "partial", reason: "execution-unverified", settlement: { outcome: "partial", generalExecutionEvidence: general,
      ...(hasFeedback ? { reviewFeedback } : {}) } };
  }
  const rawEvidence = "module12Evidence" in response ? response.module12Evidence : undefined;
  if (rawEvidence !== undefined && !validModule12Evidence(rawEvidence, sourceCommit)) {
    return { status: "partial", reason: "execution-unverified", settlement: { outcome: "partial" } };
  }
  const observationEligible = !!rawEvidence && response.assessmentMode === "source-model-with-observations"
    && rawEvidence.sourceReceipts.every(item => (!item.compile || (item.compile.exitCode === 0 && !item.compile.signal && !item.compile.timedOut))
      && item.run?.exitCode === 0 && !item.run.signal && !item.run.timedOut)
    && rawEvidence.artifactReceipts.every(item => (item.executionStatus === "unsupported-platform" && item.kind === "pe")
      || (item.executionStatus === "observed" && item.execution?.exitCode === 0 && !item.execution.termination));
  const [grade] = response.run.results;
  if (response.run.results.length !== 1 || !grade) {
    return { status: "unknown", settlement: { outcome: "unknown" } };
  }
  if (grade.submissionTruncated) {
    return { status: "partial", reason: "grading-input-truncated", settlement: { outcome: "partial" } };
  }
  if (isUngraded(grade)) {
    return grade.ungraded.kind === "not-attempted"
      ? { status: "ungraded", settlement: { outcome: "failed" } }
      : { status: "unknown", settlement: { outcome: "unknown" } };
  }
  const fraction = parseEarnedPossibleScore(grade.totalScore);
  if (!fraction || fraction.earned < 0 || fraction.earned > fraction.possible || grade.determination) {
    return { status: "ungraded", settlement: { outcome: "failed" } };
  }
  if (general && (!/^\s*\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?\s*$/.test(grade.totalScore)
    || !matchesFrozenRubricScore(rubric, grade.rubricAreas, fraction))) {
    const reviewFeedback = {
      overall: grade.overallComment,
      rubric: grade.rubricAreas.map(item => ({ area: item.area, comment: item.comment })),
    };
    return { status: "partial", reason: "execution-unverified", settlement: { outcome: "partial", generalExecutionEvidence: general,
      ...(validGeneralSourceReview(reviewFeedback) && { reviewFeedback }) } };
  }
  const allowedAreas = [
    ["Function Implementation", "Test Coverage Quantity", "Test Case Quality", "Code Organization and Testing Practice"],
    ["Function Implementation", "Test Suite Completeness", "Test Coverage (Normal/Edge/Invalid)", "Code Structure and Style"],
  ];
  const scores = grade.rubricAreas.map(item => /^([0-9]+(?:\.[0-9]+)?)\s*\/\s*25(?:\.0+)?$/.exec(item.score));
  const rubricTotal = scores.reduce((sum, match) => sum + (match ? Number(match[1]) : 0), 0);
  const modelAssessmentEligible = observationEligible && fraction.possible === 100
    && allowedAreas.some(areas => rubric.includes(`${areas[1]} (25%)`) && JSON.stringify(areas) === JSON.stringify(grade.rubricAreas.map(item => item.area)))
    && scores.every(match => match && Number(match[1]) <= 25)
    && Math.abs(rubricTotal - fraction.earned) < 1e-8;
  const sourceOnlyScore = expectedModule14SourceOnly && response.verifiedModule14SourceAssessment && fraction.possible === 100
    && grade.rubricAreas.length === 4 && scores.every(match => match && Number(match[1]) <= 25)
    && Math.abs(rubricTotal - fraction.earned) < 1e-8;
  const sourceDisclosure = sourceOnlyScore
    ? "\n\nSource assessment only. Code was not run. Optional build outputs were not graded or verified against source: " + response.unexaminedArtifacts!.map(item => item.path).join(", ") + "."
    : "";
  const normalizedRubric = general ? grade.rubricAreas.map(item => {
    // The frozen-rubric check above already validated these fractions. Use a
    // canonical form so database validation cannot disagree about whitespace
    // or surrounding model text.
    const parsed = parseEarnedPossibleScore(item.score)!;
    return { ...item, score: `${parsed.earned}/${parsed.possible}` };
  }) : grade.rubricAreas;
  const result: RepoGradeResultRecord = {
    score: (fraction.earned / fraction.possible) * 100,
    feedback: grade.overallComment + sourceDisclosure,
    ...(general && { generalExecutionEvidence: general }),
    ...(response.sourceExecutionSummary ? { sourceExecutionSummary: response.sourceExecutionSummary } : {}),
    ...(rawEvidence ? { unexaminedArtifacts: response.unexaminedArtifacts ?? [], module12Evidence: rawEvidence,
      ...(!modelAssessmentEligible && { reviewReason: "execution-unverified" as const }) }
      : response.reviewReason && !sourceOnlyScore ? { unexaminedArtifacts: response.unexaminedArtifacts ?? [], reviewReason: response.reviewReason } : {}),
    sections: {
      strengths: grade.strengths, improvements: grade.improvements,
      resubmitNotice: grade.resubmitNotice, rawScore: grade.totalScore,
    },
    rubric: normalizedRubric,
  };
  if (expectedModule14SourceOnly && result.reviewReason === "execution-unverified") {
    const draft = buildUnverifiedExecutionDraft(result, rubric);
    if (!draft || unretainedRepoGradeFeedbackField(draft.feedback, draft.sections, draft.rubric)) {
      return { status: "partial", reason: "unsupported-submission", settlement: { outcome: "partial" } };
    }
    return { status: "partial", reason: "execution-unverified", settlement: { outcome: "partial", inputsComplete: true, result: draft } };
  }
  const feedbackRetention = unretainedRepoGradeFeedbackField(result.feedback, result.sections, result.rubric);
  if (feedbackRetention) {
    return {
      status: "partial", feedbackRetention, unretainedResult: result,
      settlement: { outcome: "partial", feedbackRetention },
    };
  }
  if (result.reviewReason === "execution-unverified" && Array.isArray(result.unexaminedArtifacts)) {
    const draft = buildUnverifiedExecutionDraft(result);
    if (!draft) return { status: "partial", reason: "unsupported-submission", settlement: { outcome: "partial" } };
    return { status: "partial", reason: "execution-unverified", settlement: { outcome: "partial", inputsComplete: true, result: { ...draft, ...(rawEvidence && { module12Evidence: rawEvidence }) } } };
  }
  return {
    status: "succeeded",
    settlement: {
      outcome: "succeeded",
      inputsComplete: true,
      result,
    },
  };
}

/** Server-internal only. The requested target must identify one exact folder
 * and pinned source in the captured inventory. Run at most one evaluation. */
export async function runRepoGradeTarget(
  plan: CoursePlan,
  { repo, folder, sourceRef, sha }: Pick<RepoGradeStartupTarget, "repo" | "folder" | "sourceRef" | "sha">,
  runtime?: AutomaticRuntime,
): Promise<RunResult> {
  const owner = await requireAppOwner();
  if (plan.accountId !== owner.id) return { status: "forbidden" };
  if (plan.discovery.status !== "scanned") return { status: "ungraded" };
  if (!plan.discovery.enumerationComplete) return { status: "partial" };
  const repoSources = plan.discovery.repos.filter((row) => row.repo.toLowerCase() === repo.toLowerCase());
  const sources = repoSources.filter((row) => row.sourceRef === sourceRef);
  if (sources.length > 1) return { status: "partial" };
  const [source] = sources;
  if (!source || source.repo !== repo) return { status: "ungraded" };
  if (source.status !== "ready") return { status: "partial" };
  if (source.sourceCommit !== sha || !source.folders.includes(folder)) return { status: "ungraded" };
  if (repoSources.some((row) => row !== source && row.status === "ready" && row.folders.includes(folder))) {
    return { status: "partial" };
  }
  const plannedRef = plan.folderSources.get(folder) ?? null;
  if (plannedRef !== null && plannedRef !== sourceRef) return { status: "configuration-changed" };
  const mode = repoGradeAdmissionMode();
  if (!runtime || (mode !== "coordinated" && mode !== "embedded-only")) return { status: "runtime-unavailable" };

  let prepared: Awaited<ReturnType<AutomaticRuntime["loadPreparedProfile"]>>;
  try {
    prepared = await runtime.loadPreparedProfile({ accountId: owner.id, courseId: plan.courseId, folder });
  } catch {
    return { status: "profile-unavailable" };
  }
  if (!prepared) return { status: "profile-unavailable" };
  if ("status" in prepared) return prepared;
  const { cohortId } = prepared;
  const profile = restoreRepoGradeProfile(prepared.profile);
  if (!profile || !validRepoGradeCohortId(cohortId) || profile.accountId !== owner.id
    || profile.courseId !== plan.courseId || profile.folder !== folder) {
    return { status: "profile-unavailable" };
  }
  if (mode === "embedded-only" && !isEmbeddedRepoGradeStartupProfile(profile)) return { status: "embedded-profile-required" };
  // The pinned evaluator currently skips the manual merge-target checks.
  if (profile.targetBranch) return { status: "unsupported-target-branch" };
  if (profile.sourceRef !== plannedRef) return { status: "configuration-changed" };
  const receipt = restoreRepoGradeRubric(profile, prepared.receipt);
  if (!receipt) return { status: "profile-unavailable" };
  const scopedSourceOnly = profile.runCode === false && prepared.preparedReadme?.template === true
    && !!prepared.preparedReadme.templateRepo && !!prepared.preparedReadme.templateBlobSha
    && isModule14SourceOnlyAssignment(repo.split("/")[0], folder, prepared.preparedReadme.templateRepo, prepared.preparedReadme.templateBlobSha, receipt.rubric);
  const executionAuthorized = !scopedSourceOnly && (!!runtime.targetedRun || (!!runtime.fencedRun && profile.runCode === true));
  const targetedModule12 = executionAuthorized && folder === "assignments/module_12"
    && source.repo.toLowerCase().startsWith("intro-to-computer-science-fall-2026/") && profile.provider === "gemini";
  const targetedGeneric = executionAuthorized && !targetedModule12 && profile.provider === "gemini";
  // A slow isolated run needs a bounded host deadline and settlement reserve.
  // Refuse before admission rather than start work that the host will kill.
  if ((targetedModule12 || targetedGeneric)
    && (!runtime.deadlineMs || runtime.deadlineMs - Date.now() < (targetedGeneric ? GENERIC_MINIMUM_BUDGET_MS : MODULE12_MINIMUM_BUDGET_MS) + 15_000)) return { status: "deferred-budget" };

  let unsettled: UnsettledEvaluation | undefined;
  const admission = await runWithRepoGradeAdmission({
    mode: runtime.targetedRun || runtime.recoveryRun ? "retry" : "automatic", courseId: plan.courseId, courseConfig: plan.courseConfig,
    repo: source.repo, folder, sourceRef: source.sourceRef, sha: source.sourceCommit,
    cohort: { cohortId, receipt },
    ...(prepared.preparation && { preparation: prepared.preparation }),
    ...(runtime.startupBatchId && { startupBatchId: runtime.startupBatchId }),
    ...(runtime.targetedRun && { targetedRun: runtime.targetedRun }),
    ...(runtime.changedRefreshRun && { changedRefreshRun: runtime.changedRefreshRun }),
    ...(runtime.recoveryRun && { recoveryRun: runtime.recoveryRun }),
    ...(runtime.fencedRun && { fencedRun: runtime.fencedRun }),
  }, async (beforeDispatch, claim) => {
    const evaluatePinned = runtime.evaluatePinned ?? evaluatePinnedRepoGrade;
    const evaluation = classifyEvaluation(await evaluatePinned({
      repo: source.repo, folder, sourceCommit: source.sourceCommit, profile, rubric: receipt.rubric,
      runCode: targetedModule12 || targetedGeneric || profile.runCode === true, beforeDispatch, preparedReadme: prepared.preparedReadme,
      executionDeadlineMs: runtime.deadlineMs,
      targetedModule12,
      targetedGeneric,
      ...(claim && runtime.fencedRun && { artifactExecutionContext: { claim, run: runtime.fencedRun, recovery: runtime.recoveryRun?.capability === "artifact-continuation-v1" && !runtime.targetedRun } }),
    }), source.sourceCommit, source.repo, profile, receipt.rubric, prepared.preparedReadme, targetedGeneric, scopedSourceOnly);
    const { settlement, ...value } = evaluation;
    // Settlement can fail after the evaluator has already returned. Keep the
    // exact payload for this caller even if durability cannot be confirmed.
    if (value.unretainedResult) {
      unsettled = { unretainedResult: value.unretainedResult, feedbackRetention: value.feedbackRetention };
    } else if (settlement.outcome === "succeeded") {
      unsettled = { unretainedResult: settlement.result };
    }
    return { value, settlement };
  }, runtime.deferSourceThrottle ? (value) => value.status === "partial" && value.reason === "grading-source-rate-limited" : undefined);
  if (admission.status === "completed") return admission.value;
  if (admission.status === "recovered-succeeded") return { status: "succeeded" };
  if (admission.status === "recovered-no-submission") return { status: "no-submission" };
  if (admission.status === "recovered-failed") return { status: "failed" };
  if (admission.status === "recovered-partial") return { status: "partial" };
  if (admission.status === "recovered-unknown") return { status: "unknown" };
  if (admission.status === "deferred-pre-dispatch") return { status: "deferred-source-throttle", claim: admission.claim };
  if (admission.status === "manual-paused") return { status: "runtime-unavailable" };
  if (admission.status === "pre-dispatch-failed" || admission.status === "sandbox-refused") return { status: "failed" };
  if (admission.status === "unknown" && unsettled) {
    return { status: "unknown", ...unsettled };
  }
  return { status: admission.status };
}
