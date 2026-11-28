import { ALL_FOLDERS } from "./repoGradesFolderSelection";
import { hasUnresolvedStaleNoSubmission, newerVerifiedNoSubmission, noSubmissionMatchesScan, repoGradePriorAttemptResolved, type RepoGradeMatrix } from "./repoGradesDashboardModel";
import { automaticReasonLabel } from "@/lib/repo-grades-dashboard/automatic-reason-label";
import { automaticTargetProblemLabel } from "@/lib/repo-grades-dashboard/automatic-blocks";
import type { TargetRequest } from "./useRepoGradeTargetRequests";

/** Repository evidence only: request totals and loading failures cannot identify
 * which repository needs action. Historical drafts superseded by success do not
 * reopen review. Labels keep multi-assignment rows actionable. */
export function repoGradesAttentionReasons(matrix: RepoGradeMatrix, selectedFolder: string, requests: readonly TargetRequest[] = []): ReadonlyMap<string, readonly string[]> {
  const labels = new Map(matrix.columns.map(({ folder, label }) => [folder, label]));
  const reasons = new Map<string, readonly string[]>();
  const exactRequests = new Map<string, Map<string, TargetRequest>>();
  for (const request of requests) {
    if (request.bulk || !request.repo || (selectedFolder !== ALL_FOLDERS && selectedFolder !== request.folder)) continue;
    const repo = request.repo.toLowerCase();
    const folders = exactRequests.get(repo) ?? new Map<string, TargetRequest>();
    const previous = folders.get(request.folder);
    if (!previous || request.id > previous.id) folders.set(request.folder, request);
    exactRequests.set(repo, folders);
  }
  for (const student of matrix.rows) for (const repo of student.repos) {
    const messages = new Set<string>();
    if (repo.emptyDiscovery === "Repository tree scan failed") {
      messages.add("Repository scan failed. Check GitHub access and the scan branch, then refresh the gradebook.");
    }
    if (repo.scanIncomplete) messages.add("Repository scan is incomplete. Submodules or unsupported entries were not scanned; review the repository before relying on folder discovery.");
    for (const [folder, cell] of repo.cells) {
      if (selectedFolder !== ALL_FOLDERS && folder !== selectedFolder) continue;
      const add = (message: string) => messages.add(`${labels.get(folder) ?? (folder || "Repository root")}: ${message}`);
      const empty = cell.automaticBlocks?.find((block) => block.noSubmission && !block.noSubmissionStale);
      const provenNoSubmission = newerVerifiedNoSubmission(cell.saved, cell.automaticBlocks)
        && noSubmissionMatchesScan(empty?.sourceRef, empty?.sourceSha, cell.browser);
      const latest = provenNoSubmission ? undefined : cell.saved?.latest;
      if (latest?.review_reason) {
        const omitted = latest.unexamined_artifacts?.map(({ path }) => path) ?? [];
        add(`Instructor review required: execution evidence is unverified.${omitted.length ? ` Unexamined files: ${omitted.join(", ")}.` : " Execution evidence or test coverage could not be verified."}`);
      } else if (latest?.status === "failed") {
        add("Grading failed. Check the saved evaluation details and retry when the cause is resolved.");
      } else if (latest?.status === "unknown") {
        add("Grading outcome is unknown. Reconcile the previous attempt before retrying.");
      } else if (latest?.status === "partial") {
        add("Grading is incomplete. Review the saved evaluation and execution observations.");
      }
      if (!latest?.review_reason && latest?.unexamined_artifacts?.length) {
        add(`Some files were not assessed: ${latest.unexamined_artifacts.map(({ path }) => path).join(", ")}. Review them before relying on the grade.`);
      }
      if (cell.local?.gradeError) add(`Grading failed: ${cell.local.gradeError}`);
      if (cell.local?.postStatus === "error") add(`Posting to Canvas failed: ${cell.local.postMessage || "Check the Canvas assignment and access, then retry posting."}`);
      if (cell.local?.submissionTruncated) add("The submission was truncated; review the omitted source before relying on the grade.");
      for (const block of cell.automaticBlocks ?? []) {
        if (block.noSubmission || block.noSubmissionStale || repoGradePriorAttemptResolved(cell.saved, block)) continue;
        add(`${automaticTargetProblemLabel(block)}: ${block.explanation}`);
      }
      if (hasUnresolvedStaleNoSubmission(cell.saved, cell.automaticBlocks)) {
        add("A later check used a different repository revision. Confirm its grading outcome; the earlier no-submission check is stale.");
      }
    }
    for (const [folder, request] of exactRequests.get(repo.name.toLowerCase()) ?? []) {
      // Requests carry no settlement timestamp to compare with saved receipts.
      // Let the saved attempt speak when present instead of reviving old errors.
      if (request.state === "incomplete" && !repo.cells.get(folder)?.saved) {
        messages.add(`${labels.get(folder) ?? (folder || "Repository root")}: Grading request is incomplete. ${request.reason ? automaticReasonLabel(request.reason) : "No conclusive saved outcome is available; check grading progress."}`);
      }
    }
    if (messages.size) reasons.set(repo.name.toLowerCase(), [...messages]);
  }
  return reasons;
}

export function filterRepoGradesAttention<T extends { repos: { name: string }[] }>(rows: readonly T[], reasons: ReadonlyMap<string, readonly string[]>) {
  return rows.flatMap((row) => {
    const repos = row.repos.filter(({ name }) => reasons.has(name.toLowerCase()));
    return repos.length ? [{ ...row, repos }] : [];
  });
}
