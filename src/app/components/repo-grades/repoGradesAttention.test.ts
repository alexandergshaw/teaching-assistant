import { describe, expect, it } from "vitest";
import type { OrgRepoTreesResult } from "@/lib/repo-grade-tree-scan";
import { defaultRepoGradeCellEdit } from "./repoGradesCellEdits";
import { buildRepoGradeMatrix, buildRepoGradesDashboard, visibleRepoGradebookRows, type RepoGradeSavedAttempt, type RepoGradeSavedResult } from "./repoGradesDashboardModel";
import { filterRepoGradesAttention, repoGradesAttentionReasons } from "./repoGradesAttention";
import { ALL_FOLDERS } from "./repoGradesFolderSelection";
import { buildRepoGradeGridModel, DEFAULT_REPO_GRADE_SORT } from "./repoGradesRows";
import type { TargetRequest } from "./useRepoGradeTargetRequests";
import type { AutomaticRepoGradeBlock } from "@/lib/repo-grades-dashboard/automatic-blocks";

function attempt(status: RepoGradeSavedAttempt["status"], extra: Partial<RepoGradeSavedAttempt> = {}): RepoGradeSavedAttempt {
  return { generation: 1, repo: "org/a", folder: "lab", status, score: null, sourceRef: "main", commit: "a".repeat(40),
    profileFingerprint: "b".repeat(64), claimedAt: "2026-11-06T12:00:00Z", settledAt: null, feedback: null,
    feedback_sections: null, unexamined_artifacts: null, execution_receipts: null, module12_evidence: null,
    general_execution_evidence: null, general_review_feedback: null, review_reason: null, feedback_retention: null, rubric: null, ...extra };
}

function matrixFor(latest?: RepoGradeSavedAttempt) {
  const results = new Map<string, RepoGradeSavedResult>();
  if (latest) results.set("key", { latest, scored: latest.score === null ? null : latest });
  return buildRepoGradeMatrix([], {}, results, [{ folder: "lab", assignmentId: "5" }], [{ id: "5", name: "Assignment Five" }], [], []);
}

describe("repository attention evidence", () => {
  it("scopes a partial repository scan to unresolved folders at the exact ref and commit", () => {
    const matrix = matrixFor(attempt("succeeded", { score: 90 }));
    const repo = matrix.rows[0].repos[0];
    repo.scanIncomplete = true;
    const cell = repo.cells.get("lab")!;
    cell.browser = { repo: repo.name, folder: "lab", score: null, result: "No score shown",
      discovery: "Folder not seen in scan", scanRef: "main", scanCommit: "a".repeat(40) };
    expect(repoGradesAttentionReasons(matrix, "lab").size).toBe(0);
    expect(repoGradesAttentionReasons(matrix, ALL_FOLDERS).size).toBe(1);
    cell.browser.scanCommit = "b".repeat(40);
    expect(repoGradesAttentionReasons(matrix, "lab").size).toBe(1);
  });

  it("names the held language and file in persisted partial execution evidence", () => {
    const matrix = matrixFor(attempt("partial", { general_execution_evidence: { coverage: { status: "unverified" },
      held: [{ language: "java", reason: "ambiguous" }], runs: [],
      artifacts: [{ path: "lab/result.bin", kind: "binary", status: "unsupported", runtime: null, executionExit: null, executionState: "unavailable" }] } }));
    const reasons = repoGradesAttentionReasons(matrix, "lab").get("org/a")?.join(" ");
    expect(reasons).toContain("java: multiple possible entry points");
    expect(reasons).toContain("lab/result.bin: unsupported");
  });
  it("only resolves a prior-attempt warning after a later exact-source saved success", () => {
    const block: AutomaticRepoGradeBlock = { repo: "org/a", folder: "lab", sourceRef: "main", sourceSha: "a".repeat(40),
      explanation: "A previous attempt needs review.", priorAttempt: true, partial: true, runStartedAt: "2026-11-06T15:00:00Z" };
    const latest = attempt("succeeded", { score: 90, settledAt: "2026-11-06T16:00:00Z" });
    const reasons = (change: Partial<RepoGradeSavedAttempt> = {}, blockChange: Partial<AutomaticRepoGradeBlock> = {}) => {
      const matrix = matrixFor({ ...latest, ...change });
      matrix.rows[0].repos[0].cells.get("lab")!.automaticBlocks = [{ ...block, ...blockChange }];
      return repoGradesAttentionReasons(matrix, "lab");
    };
    expect(reasons().size).toBe(0);
    for (const change of [{ sourceRef: "other" }, { commit: "b".repeat(40) }, { settledAt: null },
      { settledAt: "invalid" }, { settledAt: "2026-11-06T15:00:00Z" }, { settledAt: "2026-11-06T14:00:00Z" }]) {
      expect(reasons(change).get("org/a")?.some((reason) => reason.includes("previous attempt needs review"))).toBe(true);
    }
    for (const status of ["unknown", "failed", "claimed", "partial"] as const) expect(reasons({ status }).size).toBe(1);
    for (const change of [{ sourceSha: undefined }, { sourceSha: "bad" }, { runStartedAt: undefined }, { runStartedAt: "invalid" }, { priorAttempt: undefined }]) {
      expect(reasons({}, change).get("org/a")?.some((reason) => reason.includes("previous attempt needs review"))).toBe(true);
    }
  });

  it.each([
    ["failed", "Automatic grading failed"], ["unknown", "Automatic grading outcome unknown"],
  ] as const)("labels exact automatic %s evidence independently", (outcome, label) => {
    const matrix = buildRepoGradeMatrix([], {}, new Map(), [], [], [], [], [{
      repo: "org/a", folder: "lab", sourceRef: "main", outcome, explanation: "Check grading history.",
    }]);
    expect(repoGradesAttentionReasons(matrix, "lab").get("org/a")).toEqual([`lab: ${label}: Check grading history.`]);
  });
  it("gives assignment-labelled reasons for review drafts and names unexamined files", () => {
    const latest = attempt("partial", { review_reason: "execution-unverified", unexamined_artifacts: [{ path: "lab/a.class", reason: "optional-binary-unexamined" }] });
    expect(repoGradesAttentionReasons(matrixFor(latest), ALL_FOLDERS).get("org/a")).toEqual([
      "Assignment Five: Instructor review required: execution evidence is unverified. Unexamined files: lab/a.class.",
    ]);
    const noFiles = attempt("partial", { review_reason: "execution-unverified", unexamined_artifacts: [] });
    expect(repoGradesAttentionReasons(matrixFor(noFiles), "lab").get("org/a")?.[0]).toContain("could not be verified");
    expect(repoGradesAttentionReasons(matrixFor(latest), "other").size).toBe(0);
  });

  it("distinguishes failures, incomplete and unknown outcomes from normal independent states", () => {
    for (const status of ["failed", "partial", "unknown"] as const) {
      expect(repoGradesAttentionReasons(matrixFor(attempt(status)), "lab").get("org/a")?.length).toBe(1);
    }
    for (const status of ["claimed", "no-submission", "succeeded"] as const) {
      expect(repoGradesAttentionReasons(matrixFor(attempt(status)), "lab").size).toBe(0);
    }
    const matrix = matrixFor(attempt("succeeded", { score: 92 }));
    matrix.rows[0].repos[0].cells.get("lab")!.saved!.draft = attempt("partial", { review_reason: "execution-unverified" });
    expect(repoGradesAttentionReasons(matrix, "lab").size).toBe(0);
  });

  it("retains a local grading failure even when no score or feedback was produced", () => {
    const edits = { "org/a": { lab: { ...defaultRepoGradeCellEdit(), gradeError: "Rubric could not be parsed" } } };
    const matrix = buildRepoGradeMatrix(buildRepoGradesDashboard(edits, null), edits, new Map(), [], [], [], []);
    expect(repoGradesAttentionReasons(matrix, "lab").get("org/a")).toEqual(["lab: Grading failed: Rubric could not be parsed"]);
  });

  it("retains failed posts and their recorded reason without treating idle or skipped posts as problems", () => {
    const edits = { "org/a": { lab: { ...defaultRepoGradeCellEdit(), postStatus: "error" as const, postMessage: "Canvas assignment is locked" } } };
    const matrix = buildRepoGradeMatrix(buildRepoGradesDashboard(edits, null), edits, new Map(), [], [], [], []);
    expect(repoGradesAttentionReasons(matrix, "lab").get("org/a")).toEqual(["lab: Posting to Canvas failed: Canvas assignment is locked"]);
    for (const postStatus of ["idle", "skipped", "posted"] as const) {
      matrix.rows[0].repos[0].cells.get("lab")!.local = { ...edits["org/a"].lab, postStatus };
      expect(repoGradesAttentionReasons(matrix, "lab").size).toBe(0);
    }
  });

  it("includes current successful grades with explicitly unexamined files without reviving superseded artifacts", () => {
    const latest = attempt("succeeded", { score: 85, unexamined_artifacts: [{ path: "lab/a.class", reason: "optional-binary-unexamined" }] });
    expect(repoGradesAttentionReasons(matrixFor(latest), "lab").get("org/a")?.[0]).toContain("Some files were not assessed: lab/a.class");
    const matrix = matrixFor(attempt("succeeded", { generation: 2, score: 95 }));
    matrix.rows[0].repos[0].cells.get("lab")!.saved!.scored = latest;
    expect(repoGradesAttentionReasons(matrix, "lab").size).toBe(0);
  });

  it("attributes blocked and stale revision evidence without treating no submission as an issue", () => {
    const block = { repo: "org/a", folder: "lab", sourceRef: "main", explanation: "The rubric is missing." };
    const matrix = buildRepoGradeMatrix([], {}, new Map(), [], [], [], [], [block]);
    expect(repoGradesAttentionReasons(matrix, "lab").get("org/a")?.[0]).toContain("The rubric is missing.");
    matrix.rows[0].repos[0].cells.get("lab")!.automaticBlocks = [{ ...block, noSubmission: true }];
    expect(repoGradesAttentionReasons(matrix, "lab").size).toBe(0);
    matrix.rows[0].repos[0].cells.get("lab")!.automaticBlocks = [{ ...block, noSubmission: true, noSubmissionStale: true }];
    expect(repoGradesAttentionReasons(matrix, "lab").get("org/a")?.[0]).toContain("revision");
  });

  it("lets a newer scan-verified empty result supersede an older saved failure, retaining uncertain evidence", () => {
    const latest = attempt("failed", { settledAt: "2026-11-06T14:00:00Z" });
    const matrix = matrixFor(latest);
    const cell = matrix.rows[0].repos[0].cells.get("lab")!;
    cell.browser = { repo: "org/a", folder: "lab", score: null, result: "No score shown", discovery: "Folder not seen in scan",
      scanRef: "main", scanCommit: "b".repeat(40) };
    const empty: AutomaticRepoGradeBlock = { repo: "org/a", folder: "lab", sourceRef: "main", sourceSha: "b".repeat(40),
      runStartedAt: "2026-11-06T15:00:00Z", explanation: "No submission.", noSubmission: true };
    cell.automaticBlocks = [empty];
    expect(repoGradesAttentionReasons(matrix, "lab").size).toBe(0);
    for (const change of [{ noSubmissionStale: true as const }, { sourceSha: "c".repeat(40) }, { runStartedAt: undefined }]) {
      cell.automaticBlocks = [{ ...empty, ...change }];
      expect(repoGradesAttentionReasons(matrix, "lab").get("org/a")?.some((reason) => reason.includes("Grading failed"))).toBe(true);
    }
  });

  it("does not fan a request-level failure out to every repository or use stale request errors over saved success", () => {
    const request: TargetRequest = { id: 1, courseId: "c", folder: "lab", repo: null, state: "incomplete", runId: null,
      inFlight: false, bulk: false, folders: null, repos: null, reason: "github-unavailable" };
    const matrix = matrixFor(attempt("succeeded", { score: 90 }));
    expect(repoGradesAttentionReasons(matrix, "lab", [request, { ...request, repo: "org/a" }]).size).toBe(0);
    matrix.rows[0].repos[0].cells.get("lab")!.saved = undefined;
    expect(repoGradesAttentionReasons(matrix, "lab", [request]).size).toBe(0);
    expect(repoGradesAttentionReasons(matrix, "lab", [{ ...request, repo: "ORG/A" }]).get("org/a")?.[0]).toContain("request is incomplete");
    expect(repoGradesAttentionReasons(matrix, "lab", [{ ...request, repo: "org/a", state: "queued" }]).size).toBe(0);
    expect(repoGradesAttentionReasons(matrix, "lab", [{ ...request, repo: "org/a", bulk: true }]).size).toBe(0);
  });
});

describe("attention view scope", () => {
  const scan: OrgRepoTreesResult = { repos: [
    { repo: "org/a", folders: ["lab"], error: null, defaultBranch: "main", htmlUrl: "" },
    { repo: "org/b", folders: null, error: "Unavailable", defaultBranch: "main", htmlUrl: "" },
    { repo: "org/c", folders: [], error: null, defaultBranch: "main", htmlUrl: "", partial: true },
  ], truncated: false, rateLimit: null };

  it("recovers failed and partial scan rows hidden only by folder, preserving the grade plan rows and search", () => {
    const { rows, columns } = buildRepoGradeGridModel(scan.repos, [], [], "");
    const edits = { "org/b": { lab: { ...defaultRepoGradeCellEdit(), score: "85" } } };
    const matrix = buildRepoGradeMatrix(buildRepoGradesDashboard(edits, scan), edits, new Map(), columns, [], [], []);
    const reasons = repoGradesAttentionReasons(matrix, "lab");
    expect(reasons.get("org/b")?.[0]).toContain("scan failed");
    expect(reasons.get("org/c")?.[0]).toContain("scan is incomplete");
    const body = rows.filter((row) => row.cells.lab?.status === "ungraded");
    const visible = visibleRepoGradebookRows(matrix, rows, body, "lab", "", false, DEFAULT_REPO_GRADE_SORT, { reasons });
    expect(filterRepoGradesAttention(visible, reasons).flatMap(({ repos }) => repos.map(({ name }) => name))).toEqual(["org/b", "org/c"]);
    expect(body.map(({ repo }) => repo)).toEqual(["org/a"]);
    const searched = visibleRepoGradebookRows(matrix, rows, [], "lab", "org/b", false, DEFAULT_REPO_GRADE_SORT, { reasons });
    expect(filterRepoGradesAttention(searched, reasons).flatMap(({ repos }) => repos.map(({ name }) => name))).toEqual(["org/b"]);
    const selected = visibleRepoGradebookRows(matrix, rows, [], "lab", "", true, DEFAULT_REPO_GRADE_SORT,
      { reasons, selectedRepos: new Set(["ORG/B"]) });
    expect(filterRepoGradesAttention(selected, reasons).flatMap(({ repos }) => repos.map(({ name }) => name))).toEqual(["org/b"]);
  });
});

describe("attention filter interaction matrix", () => {
  const statuses = ["succeeded", "partial", "unknown", "failed", "claimed", "no-submission"] as const;
  const posts = ["posted", "error", "skipped", "idle"] as const;
  const folders = ["lab", "other", ALL_FOLDERS];
  for (const status of statuses) for (const postStatus of posts) for (const scope of folders) {
    it(`${status}, ${postStatus}, scope ${scope}: exact reasons and visible repository identity`, () => {
      for (const incomplete of [false, true]) for (const truncated of [false, true]) for (const gradeError of ["", "fixture rubric unavailable"]) {
        const matrix = matrixFor(attempt(status));
        const repo = matrix.rows[0].repos[0];
        repo.scanIncomplete = incomplete;
        repo.cells.get("lab")!.local = { ...defaultRepoGradeCellEdit(), postStatus, postMessage: "fixture Canvas locked", submissionTruncated: truncated, gradeError };
        const result = repoGradesAttentionReasons(matrix, scope);
        const expected: string[] = [];
        if (incomplete) expected.push("scan is incomplete");
        if (scope !== "other") {
          if (status === "failed") expected.push("Grading failed. Check the saved");
          if (status === "partial") expected.push("Grading is incomplete");
          if (status === "unknown") expected.push("Grading outcome is unknown");
          if (postStatus === "error") expected.push("fixture Canvas locked");
          if (gradeError) expected.push(gradeError);
          if (truncated) expected.push("submission was truncated");
        }
        const observed = result.get("org/a") ?? [];
        expect(observed).toHaveLength(expected.length);
        for (const reason of expected) expect(observed.some(s => s.includes(reason))).toBe(true);
        const kept = filterRepoGradesAttention(matrix.rows, result).flatMap(row => row.repos.map(r => r.name));
        expect(kept).toEqual(expected.length ? ["org/a"] : []);
      }
    });
  }
});
