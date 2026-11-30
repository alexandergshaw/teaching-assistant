"use client";

import Box from "@mui/material/Box";
import type { ReactNode, Ref } from "react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import Button from "@mui/material/Button";
import Alert from "@mui/material/Alert";
import { Table, TableHead, TableBody, TableRow, TableCell } from "@mui/material";
import TextField from "@mui/material/TextField";
import { postCanvasGradesAction, runSubmissionCodeAction } from "../actions";
import type { PreviewFile } from "./FilePreviewModal";
import type { CodeRunResult } from "@/lib/code-runner";
import { codeRunDisplay } from "@/lib/code-run-display";
import Typography from "@mui/material/Typography";
import { ModalShell } from "./ui/ModalShell";
import { RowFeedbackBoxes } from "./grading-results/RowFeedbackBoxes";
import { instructorHoldReason } from "./grading-results/instructorHoldReason";
import SubmittedFilesPanel from "./grading-results/SubmittedFilesPanel";
import { FilesCell } from "./grading-results/FilesCell";
import { RegradeButton } from "./grading-results/RegradeButton";
import { RegradeCandidate } from "./grading-results/RegradeCandidate";
import { useResultsSort } from "./grading-results/useResultsSort";
import { ResultsTableHeaderRow } from "./grading-results/ResultsTableHeaderRow";
import { FeedbackExpandModal } from "./grading-results/FeedbackExpandModal";
import { GradingResultsContext } from "./grading-results/GradingResultsContext";
import layout from "./grading-results/results-layout.module.css";
import styles from "../page.module.css";
import controls from "./recording/RecordingControls.module.css";
import { filterGradeRowsForTable } from "./grading-results/gradeRowFilter";
import {
  applyFeedbackFieldEdit,
  blankRowEdit,
  buildCsvContent,
  buildDownloadFilename,
  defaultRowEdit,
  fanOutGradingPostResult,
  loadGradingResultsEdits,
  persistGradingResultsEdits,
  parseEarnedPoints,
  recomputeTotal,
  runResetKey,
  speedGraderHref,
  type AreaEdit,
  type FeedbackField,
  type GradeRow,
  type GradingRun,
  type RowEdit,
} from "./grading-results/gradingResultsHelpers";
// docs/rubric-criteria-breakdown-acceptance-criteria.md B1/B2: the SAME
// tested helpers Repo Grades already uses to show a per-criterion percentage
// beside a raw "8/10"-shaped score (RepoGradeCellControl.tsx follows the same
// "show a percent only when it parses" idiom below). Cross-folder import,
// deliberately not a relocation - this module is pure (no React, no I/O, no
// server-only dependency), so it carries none of the client-bundle risk
// gradingResultsHelpers.ts's own header comment warns about for @/lib/grade;
// src/lib/repo-grade-postability.ts and useLmsAssignmentPull.ts already
// import other repo-grades helpers the same way.
import { formatScorePercent, scorePercentValue } from "./repo-grades/repoGradeScoreDisplay";
// A13: the live-defect guard that stops an untouched, unreviewed grading
// result (blank score, comment identical to the grader's own output) from
// posting to a student as though it were a real grade. Plain leaf, no
// server-only or model-calling imports - see that file's own header comment.
// Relative path, not the "@/lib/grade" alias - this file's own
// gradingResultsHelpers.test.ts bans that alias prefix outright (even for a
// safe submodule) to keep this client bundle away from @/lib/grade's
// server-only barrel.
import { checkRowPostability } from "../../lib/grade/postable";
import { evidencePostRefusal } from "../../lib/grade/evidence-review";
import { IncompleteEvidenceReview } from "./grading-results/IncompleteEvidenceReview";
import { decidePostOneClick, isPostOneArmed, postOneRowSignature, type PostOneArm } from "./grading-results/postOneArming";
import { buildRowPostPayload } from "./grading-results/rowPostPayload";
// A12/A13 (docs/a12-a13-scope.md): classifyRow gives a count-bound/deadline-
// stopped or rescued row a distinct, correct disclosure. A31 (docs/a31-
// scope.md) removed the engine's own retired "Re-run to grade the rest"
// sentence, so this comment no longer describes a sentence any current run
// can emit; correctUngradedSeeds is the wiring that reaches the live
// `edits` map at both places it is (re)seeded from a run, below - now
// correcting any of the retired strings a persisted edit may still carry.
import { classifyRow, correctUngradedSeeds, describeSkippedStatus } from "./grading-results/ungradedDisclosure";
// RES-5 (docs/a12-a13-scope.md, Ruling U1): the `data-ungraded-state`
// attribute above is machine-readable only. This gives a non-postable row a
// rendered, visible label, so a colour-blind reader (and every other reader)
// can see it without relying on styling alone.
import { describeUngradedRowLabel } from "./grading-results/ungradedRowLabel";
import { StudentNameCell } from "./grading-results/StudentNameCell";
import { timePostGrades } from "./grading/gradingActionSeam";
import { RepositoryProposalReview } from "./grading-results/RepositoryProposalReview";
import type { RepositoryWorkflowAdapter } from "./grading-chat/chatRepositoryWorkflow";
import type { VersionedResultRow } from "./grading-chat/versionedResultProjection";
import { VersionedResultDetails } from "./grading-results/VersionedResultDetails";

// B1 (ux-audit-grading.md): "skipped" is a genuine third outcome, distinct
// from "posted" and "error" - postCanvasGradesAction's own `skipped` array
// (src/lib/canvas/grades.ts) names a student who had no grade or comment to
// send, so Canvas was never called for them. Treating that as "posted" (the
// pre-fix behaviour: absent from `failures` read as success) is the defect
// this type change exists to make impossible - there is no "idle default
// counts as success" branch left to fall into.
type PostState = { status: "idle" | "posting" | "posted" | "error" | "skipped"; message?: string };

/** B3 (ux-audit-grading.md): what one postAll/handlePostGrades call actually
 * did - returned so a caller (LiveFeedPanel's "Post & next") can decide
 * whether to advance, rather than always advancing and losing the outcome
 * the instant the row changes. `null` means nothing was attempted (no
 * gradable rows, or the confirm was declined). */
export interface GradingPostOutcome {
  posted: number;
  failed: number;
  skipped: number;
}

// ── Component ──────────────────────────────────────────────────────────────

export type GradingResultsProps = {
  prioritySourceIndices?: ReadonlySet<number>;
  getVersionedResult?: (result: GradeRow) => VersionedResultRow | undefined;
  repositoryProposals?: RepositoryWorkflowAdapter;
  /** The grading run to display (non-null; callers gate on results.length). */
  run: GradingRun;
  /** Canvas assignment/discussion URL grades post back to. */
  canvasUrl: string;
  /** RULING 131 (docs/a39-incremental-fill-architecture.md 5.7): the value
   * that decides "a new run arrived" in place of a reference comparison
   * against `run`, needed because the incremental fill hands this component a
   * NEW object per row landed - a reference check would reset the seven
   * pieces of local state below on every arrival, not just on a new run.
   * Optional: a caller that produces one whole object per run (this file's
   * three existing render sites) passes nothing and keeps today's reference
   * comparison, byte-identical (runResetKey(undefined, run) === run). */
  runKey?: string;
  /** A36: which mount is rendering this (e.g. "canvas" for the classic
   * zip/canvas flow and LiveFeedPanel.tsx, which intentionally share
   * GradingTab's own canvasUrl state and are mutually exclusive in the UI;
   * "github" for GithubGradingPanel.tsx). Used only to scope the persisted
   * edits key (gradingResultsEditsKey in gradingResultsHelpers.ts) for the
   * case where canvasUrl is empty - without it, two different surfaces with
   * an empty canvasUrl produced the exact same storage key, so one surface's
   * stored edit could be returned to the other for a same-named student.
   * Required (not optional) so tsc forces every call site to answer
   * explicitly, matching assignmentName's own posture above. */
  editsSurface: string;
  /** A16-1 (docs/a16-scope.md section 4.3): the name shown in the trends
   * panel's per-assignment copy (e.g. "A note on {assignmentName}..."). No
   * source-of-truth name exists for the classic zip/canvas flow (verified:
   * GradingTabProps carries none, and gradingTarget is livefeed-only) - that
   * caller passes "", one named hole rather than a blanket default. Required
   * (not optional) so tsc forces every call site to answer explicitly. */
  assignmentName: string;
  copiedKey: string | null;
  onCopy: (key: string, value: string) => Promise<void>;
  /** `trigger` is the clicked IconButton itself (`event.currentTarget`,
   * captured synchronously in the onClick below) - the caller needs it to
   * set a real `restoreFocusRef` on `FilePreviewModal` instead of guessing
   * at one (decision 9, docs/modal-focus-restoration-acceptance-criteria.md).
   * That caller is page.tsx, two hops up on the non-livefeed path
   * (page.tsx -> GradingTab.tsx -> GradingResults.tsx); three hops via
   * LiveFeedPanel.tsx (page.tsx -> GradingTab.tsx -> LiveFeedPanel.tsx ->
   * GradingResults.tsx). */
  onOpenPreview: (student: string, file: PreviewFile, trigger: HTMLElement) => void;
  /** F4 (docs/grading-results-file-viewer-acceptance-criteria.md): true (the
   * default) for every fresh run, where an empty `submittedFiles` genuinely
   * means the submission had no files. A caller that can show a RESTORED run
   * (GithubGradingPanel.tsx, via its own `runIsRestored`) passes `false` so
   * the Files column can tell "nothing submitted" apart from "not retained"
   * - see filesColumnEmptyLabel in gradingResultsHelpers.ts. */
  filesRetained?: boolean;
  /** Called after any successful post (e.g. to refresh badges and the queue). */
  onPosted?: () => void;
  /** Optional context banner rendered above the results header. */
  banner?: ReactNode;
  /** Ref to the results section: backs the classic flow's scroll-into-view
   * effect, and (wave R3 bug report finding 3) doubles as a focus-restoration
   * fallback for page.tsx's FilePreviewModal - see GradingTab.tsx's merged
   * callback ref at its GradingResults render site. Needs `tabIndex={-1}`
   * below for `.focus()` on it to do anything (useModalDismiss.ts); the
   * LiveFeedPanel.tsx render site below does not pass this, so that branch
   * simply has no candidate here and falls through to page.tsx's own
   * whole-app fallback - confirmed, not assumed. */
  sectionRef?: Ref<HTMLDivElement>;
  /** Opt-in, default off: renders a search bar above the table that filters
   * only the DISPLAYED rows (posting, CSV and trends still read run.results).
   * Only the chat grading mount passes it. */
  searchable?: boolean;
  /** Chat-only collapsed checklist, sample answer and class trends. */
  compactContext?: boolean;
  /** Placeholder for the search bar; only read when `searchable`. */
  filterPlaceholder?: string;
  /** Opt-in, default off: when provided, each row renders a Regrade button that
   * re-runs that row's grading in place. Only the chat grading mount passes it.
   * Receives the row's student (the driver's bijective key). */
  onRegrade?: (student: string) => void;
  regradeCandidates?: ReadonlyMap<string, GradeRow>;
  regradeFailures?: ReadonlySet<string>;
  onAcceptRegrade?: (student: string, candidate: GradeRow) => boolean;
  onDiscardRegrade?: (student: string) => void;
  /** Students whose grading is queued or in flight; their Regrade button shows busy. */
  regradingStudents?: ReadonlySet<string>;
  /** Opt-in, default off: students whose name was not found and who carry no
   * label; each such row shows the unresolved-name flag. Chat mount only. */
  unresolvedStudents?: ReadonlySet<string>;
};

/** Imperative handle so a parent (the Live Feed pane) can drive "Post & Next". */
export interface GradingResultsHandle {
  /** Post every gradable student. Pass false to skip the confirm prompt.
   * B3: returns the outcome (or null if nothing was attempted) so the
   * caller can decide whether it is safe to navigate away - see
   * GradingPostOutcome's own doc comment. */
  postAll: (confirm?: boolean) => Promise<GradingPostOutcome | null>;
}

/**
 * The grading results matrix: per-criterion scores/comments, an editable total
 * (auto-summed from the criteria), overall feedback, per-student and bulk Post
 * to Canvas, SpeedGrader deep links, and CSV export. Owns its own edit/post
 * state so it can be dropped into either the classic flow or the Live Feed
 * detail pane.
 */
const GradingResults = forwardRef<GradingResultsHandle, GradingResultsProps>(function GradingResults({
  run,
  runKey,
  canvasUrl,
  editsSurface,
  assignmentName,
  copiedKey,
  onCopy,
  onOpenPreview,
  filesRetained = true,
  onPosted,
  banner,
  sectionRef,
  searchable,
  compactContext,
  filterPlaceholder = "Search by student name or feedback",
  onRegrade,
  regradeCandidates,
  regradeFailures,
  onAcceptRegrade,
  onDiscardRegrade,
  regradingStudents,
  unresolvedStudents,
  repositoryProposals,
  getVersionedResult,
  prioritySourceIndices,
}: GradingResultsProps, ref) {
  // A3 (docs/grading-results-feedback-boxes-acceptance-criteria.md):
  // edits persist under an assignment-scoped key - `edits` is keyed by bare
  // student name, so an unscoped key would leak one assignment's feedback
  // onto a different assignment's identically-named student. Lazy-init reads
  // whatever was last persisted for THIS canvasUrl, validated and merged
  // against the current run by loadGradingResultsEdits (never trusts stored
  // data - see its own doc comment in gradingResultsHelpers.ts).
  const [edits, setEdits] = useState<Record<string, RowEdit>>(() =>
    correctUngradedSeeds(run, loadGradingResultsEdits(canvasUrl, run, editsSurface))
  );
  const identity = runResetKey(runKey, run);
  const [prevIdentity, setPrevIdentity] = useState<unknown>(identity);
  const [editsKeyUrl, setEditsKeyUrl] = useState(canvasUrl);
  const [evidenceReview, setEvidenceReview] = useState<{ run: GradingRun; rows: ReadonlySet<GradeRow> }>(() => ({ run, rows: new Set() }));
  const reviewedEvidence = useMemo(() => evidenceReview.run === run ? evidenceReview.rows : new Set<GradeRow>(), [evidenceReview, run]);
  const [postStatus, setPostStatus] = useState<Record<string, PostState>>({});
  const [postSummary, setPostSummary] = useState("");
  // GR-POST-ONE-CONFIRM: which single row is armed to post (first post only).
  const [armedPostOne, setArmedPostOne] = useState<PostOneArm | null>(null);
  const [posting, setPosting] = useState(false);
  const postingRowsRef = useRef(new Set<string>());
  const acceptingRowsRef = useRef(new Set<string>());
  useEffect(() => { acceptingRowsRef.current.clear(); }, [run]);
  // Which student + which of the three feedback boxes is expanded, or null.
  const [expandedBox, setExpandedBox] = useState<{ student: string; field: FeedbackField } | null>(null);
  const [codeRuns, setCodeRuns] = useState<Record<string, CodeRunResult | null>>({});
  const [codeRunning, setCodeRunning] = useState<Record<string, boolean>>({});
  const [codeOutputStudent, setCodeOutputStudent] = useState<string | null>(null);
  // Task 2: the row whose "Browse all files" panel is open, or null.
  const [browseFilesFor, setBrowseFilesFor] = useState<GradeRow | null>(null);
  // Transient search text; read only when `searchable` (default off).
  const [filterQuery, setFilterQuery] = useState("");

  // Re-load editable rows when a new run arrives (adjust-state-on-prop-change).
  // Loads from storage (not a bare re-seed) so edits already persisted for
  // this canvasUrl survive a run refresh; loadGradingResultsEdits degrades to
  // the seeded map for a student the new run doesn't have.
  if (identity !== prevIdentity) {
    setPrevIdentity(identity);
    setEditsKeyUrl(canvasUrl);
    setEdits(correctUngradedSeeds(run, loadGradingResultsEdits(canvasUrl, run, editsSurface)));
    setPostStatus({});
    setPostSummary("");
    setExpandedBox(null);
    setCodeRuns({});
    setCodeRunning({});
    setCodeOutputStudent(null);
    setBrowseFilesFor(null);
  }

  // Persists on every edits change (grade, per-criterion score, or any of the
  // three feedback boxes) - best-effort, see persistGradingResultsEdits's own
  // doc comment for why a write failure is swallowed rather than thrown.
  // Keyed on editsKeyUrl (re-synced on run change), not the live canvasUrl.
  useEffect(() => {
    persistGradingResultsEdits(editsKeyUrl, edits, editsSurface);
  }, [editsKeyUrl, edits, editsSurface]);

  // docs/rubric-criteria-breakdown-acceptance-criteria.md B5: a row must not
  // keep reading "Posted to Canvas" once the number that was posted has
  // since changed - that badge would misrepresent what is actually live in
  // the gradebook. Called only from edits that can change what posts
  // (updateEdit/updateArea below), never from updateFeedbackField, which
  // never touches a number.
  const clearPostStatus = (student: string) =>
    setPostStatus((prev) => {
      if (!(student in prev)) return prev;
      const next = { ...prev };
      delete next[student];
      return next;
    });

  const handleRegradeRow = (student: string) => {
    onRegrade?.(student);
  };
  const handleAcceptRegrade = (student: string) => {
    const candidate = regradeCandidates?.get(student);
    if (!candidate || postingRowsRef.current.has(student) || !onAcceptRegrade?.(student, candidate)) return;
    acceptingRowsRef.current.add(student);
    setEdits((previous) => { const next = { ...previous }; delete next[student]; return next; });
    clearPostStatus(student);
  };

  // docs/rubric-criteria-breakdown-acceptance-criteria.md B5 item 1: a
  // hand-edited total does NOT touch `areas` here - left this way
  // deliberately, not fixed. There is no single correct reaction: clearing
  // the areas would delete already-graded per-criterion detail the
  // instructor may still want to see or export, and no invented recomputed
  // area value could be more than a guess at intent (the instructor may be
  // overriding the total for a reason that has nothing to do with any one
  // criterion - a late-work penalty, a curve). Each area's own percentage
  // (Job B) is computed from that area's OWN score string regardless, so it
  // never claims to sum to whatever the total field currently reads -
  // baselined instead of guessed at.
  const updateEdit = (student: string, patch: Partial<RowEdit>) => {
    setEdits((prev) => ({
      ...prev,
      [student]: { ...(prev[student] ?? blankRowEdit()), ...patch },
    }));
    if (patch.total !== undefined) clearPostStatus(student);
  };

  const updateArea = (student: string, areaName: string, patch: Partial<AreaEdit>) => {
    setEdits((prev) => {
      const row = prev[student] ?? blankRowEdit();
      const area = row.areas[areaName] ?? { score: "" };
      const areas = { ...row.areas, [areaName]: { ...area, ...patch } };
      // Editing a criterion's points re-totals the student automatically.
      const total =
        patch.score !== undefined ? recomputeTotal(areas, run.rubricAreaNames, row.total) : row.total;
      return { ...prev, [student]: { ...row, areas, total } };
    });
    if (patch.score !== undefined) clearPostStatus(student);
  };

  // The only place that patches one of the three feedback boxes - always
  // routes through applyFeedbackFieldEdit so `overall` (what Canvas posting
  // reads) is recomputed in the same step and can never disagree with the
  // three boxes on screen.
  const updateFeedbackField = (student: string, field: FeedbackField, value: string) =>
    setEdits((prev) => {
      const row = prev[student] ?? blankRowEdit();
      return { ...prev, [student]: applyFeedbackFieldEdit(row, field, value) };
    });

  // N13a: this typeof-userId gate is exactly what keeps an ungraded row
  // (GradeResult.ungraded set) out of this file's two postCanvasGradesAction
  // call sites below - the union type makes `userId` and `ungraded` mutually
  // exclusive, so an ungraded row is filtered out here by construction,
  // never by an explicit isUngraded check in this file.
  const gradableResults = useMemo(
    () => run.results.filter((r) => typeof r.userId === "number"),
    [run]
  );
  // Results carry Canvas user ids only when they came from Canvas (a single
  // assignment or a Live Feed row), which is exactly when posting back applies.
  const canvasGradable = gradableResults.length > 0;

  const handlePostGrades = useCallback(async (confirm = true): Promise<GradingPostOutcome | null> => {
    if (gradableResults.length === 0 || postingRowsRef.current.size || acceptingRowsRef.current.size) return null;
    if (
      confirm &&
      !window.confirm(
        `Post ${gradableResults.length} grade(s) to Canvas? This writes to the live gradebook.`
      )
    ) {
      return null;
    }

    // A13: refuse a row no human has touched (blank producer score/areas,
    // blank submitted score, comment identical to the producer's own
    // overallComment) BEFORE it ever reaches the payload - never post the
    // grader's internal error text or raw model output to a student. Every
    // refusal carries its own reason, never dropped silently.
    const refusals: Record<string, string> = Object.create(null);
    for (const r of gradableResults) {
      const edit = edits[r.student] ?? defaultRowEdit(r);
      const check = checkRowPostability({
        producer: r,
        submittedScore: parseEarnedPoints(edit.total),
        submittedComment: edit.overall,
      });
      const evidenceRefusal = evidencePostRefusal(r, reviewedEvidence);
      if (!check.postable || evidenceRefusal) refusals[r.student] = !check.postable ? check.reason : evidenceRefusal!;
    }
    const postableResults = gradableResults.filter((r) => !refusals[r.student]);

    if (postableResults.length === 0) {
      setPostStatus(() => {
        const next: Record<string, PostState> = Object.create(null);
        for (const r of gradableResults) next[r.student] = { status: "skipped", message: refusals[r.student] };
        return next;
      });
      setPostSummary(`0 of ${gradableResults.length} attempted - every row was refused (unreviewed grading result).`);
      return { posted: 0, failed: 0, skipped: gradableResults.length };
    }

    const payload = postableResults.map((r) =>
      buildRowPostPayload(r, r.userId as number, edits[r.student] ?? defaultRowEdit(r)),
    );

    for (const row of postableResults) postingRowsRef.current.add(row.student);
    setPosting(true);
    setPostSummary("");
    setPostStatus(() => {
      const next: Record<string, PostState> = Object.create(null);
      for (const r of gradableResults) {
        next[r.student] = refusals[r.student] ? { status: "skipped", message: refusals[r.student] } : { status: "posting" };
      }
      return next;
    });

    const result = await timePostGrades(() => postCanvasGradesAction(canvasUrl, payload)).finally(() => {
      for (const row of postableResults) postingRowsRef.current.delete(row.student);
      setPosting(false);
    });

    if ("error" in result) {
      setPostSummary(result.error);
      setPostStatus(() => {
        const next: Record<string, PostState> = Object.create(null);
        for (const r of gradableResults) {
          next[r.student] = refusals[r.student]
            ? { status: "skipped", message: refusals[r.student] }
            : { status: "error", message: result.error };
        }
        return next;
      });
      return { posted: 0, failed: postableResults.length, skipped: gradableResults.length - postableResults.length };
    }

    // B1: the shared, independently-tested decision (gradingResultsHelpers.ts's
    // fanOutGradingPostResult) - a userId in `result.skipped` is "skipped",
    // never folded into "posted" just because it is absent from `failures`.
    const fanout = fanOutGradingPostResult(gradableResults, result);
    setPostStatus(() => {
      const next: Record<string, PostState> = Object.create(null);
      for (const r of gradableResults) {
        next[r.student] = refusals[r.student]
          ? { status: "skipped", message: refusals[r.student] }
          : fanout[r.student] ?? { status: "posted" };
      }
      return next;
    });
    // B1: state the denominator, never a bare count that cannot be told
    // apart from a partial failure - "Posted 28." used to be indistinguishable
    // from a 30-student class where 2 were silently dropped.
    setPostSummary(
      `Posted ${result.posted} of ${postableResults.length} attempted.` +
        (result.failures.length ? ` ${result.failures.length} failed.` : "") +
        (result.skipped.length ? ` ${result.skipped.length} skipped (no grade or comment to send).` : "") +
        (Object.keys(refusals).length
          ? ` ${Object.keys(refusals).length} refused (unreviewed grading result).`
          : "")
    );
    onPosted?.();
    return {
      posted: result.posted,
      failed: result.failures.length,
      skipped: result.skipped.length + Object.keys(refusals).length,
    };
  }, [gradableResults, edits, canvasUrl, onPosted, reviewedEvidence]);

  // Expose post-all so the Live Feed pane's "Post & Next" can drive it.
  useImperativeHandle(ref, () => ({ postAll: (confirm = true) => handlePostGrades(confirm) }), [
    handlePostGrades,
  ]);

  // Post a single student's grade, leaving the rest untouched. Same payload
  // shape as the bulk post, with a one-element array.
  const handlePostOne = async (row: GradeRow) => {
    if (typeof row.userId !== "number" || postingRowsRef.current.size || acceptingRowsRef.current.has(row.student)) return;
    const edit = edits[row.student] ?? defaultRowEdit(row);
    const evidenceRefusal = evidencePostRefusal(row, reviewedEvidence);
    if (evidenceRefusal) { setPostStatus((prev) => ({ ...prev, [row.student]: { status: "skipped", message: evidenceRefusal } })); return; }
    // A13 guard.
    const check = checkRowPostability({ producer: row, submittedScore: parseEarnedPoints(edit.total), submittedComment: edit.overall });
    if (!check.postable) {
      setPostStatus((prev) => ({ ...prev, [row.student]: { status: "skipped", message: check.reason } }));
      return;
    }
    // GR-POST-ONE-CONFIRM: the first post of a row arms; only a second click
    // on the armed row (or a retry/re-post) reaches the gradebook.
    const signature = postOneRowSignature(row, edit);
    const decision = decidePostOneClick({
      status: postStatus[row.student]?.status,
      armed: armedPostOne,
      student: row.student,
      signature,
    });
    if (decision === "arm") {
      setArmedPostOne({ student: row.student, signature });
      return;
    }
    setArmedPostOne(null);
    const payload = [buildRowPostPayload(row, row.userId, edit)];

    postingRowsRef.current.add(row.student);
    setPostStatus((prev) => ({ ...prev, [row.student]: { status: "posting" } }));
    const res = await timePostGrades(() => postCanvasGradesAction(canvasUrl, payload)).finally(() => { postingRowsRef.current.delete(row.student); });
    if ("error" in res) {
      setPostStatus((prev) => ({ ...prev, [row.student]: { status: "error", message: res.error } }));
      return;
    }
    // B1: the SAME fan-out the bulk post uses above (fanOutGradingPostResult),
    // scoped to this one row - a skip is neither "posted" nor "error", and
    // must never fall through to "posted" just because it is absent from
    // `failures`.
    const fanout = fanOutGradingPostResult([row], res);
    setPostStatus((prev) => ({
      ...prev,
      [row.student]: fanout[row.student] ?? { status: "posted" },
    }));
    onPosted?.();
  };

  // Run a single submission's code on demand via the sandbox server action.
  const handleRunCode = async (row: GradeRow) => {
    setCodeRunning((prev) => ({ ...prev, [row.student]: true }));
    try {
      const res = await runSubmissionCodeAction(
        row.submittedFiles.map((f) => ({
          name: f.name,
          extension: f.extension,
          rawBase64: f.rawBase64,
          previewContent: f.previewContent,
        }))
      );
      setCodeRuns((prev) => ({ ...prev, [row.student]: res }));
      setCodeOutputStudent(row.student);
    } catch (err) {
      // Surface a failed run (e.g. an expired session) instead of a stuck spinner.
      setCodeRuns((prev) => ({
        ...prev,
        [row.student]: {
          language: "",
          files: [],
          ran: false,
          exitCode: null,
          stdout: "",
          stderr: "",
          error: err instanceof Error ? err.message : "Run failed.",
        },
      }));
      setCodeOutputStudent(row.student);
    } finally {
      setCodeRunning((prev) => ({ ...prev, [row.student]: false }));
    }
  };

  // The run to show for a row: a fresh manual run wins, else the grading-time run.
  const codeRunFor = (row: GradeRow): CodeRunResult | null =>
    codeRuns[row.student] ?? row.codeExecution ?? null;

  // Sort state, the derived sorted row list, and the handlers that read/write
  // them - see ./grading-results/useResultsSort.ts's own header comment for
  // why this is a pure relocation, not a behaviour change.
  const { sortedResults, sortState, handleSort, sortLabel } = useResultsSort(run, prioritySourceIndices, getVersionedResult ? (row) => getVersionedResult(row)?.sourceIndex : undefined);
  const visibleResults = searchable ? filterGradeRowsForTable(sortedResults, filterQuery) : sortedResults;

  const handleDownloadFile = (
    name: string,
    extension: string,
    rawBase64: string,
    mimeType: string
  ) => {
    const byteChars = atob(rawBase64);
    const byteArray = new Uint8Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i++) byteArray[i] = byteChars.charCodeAt(i);
    const blob = new Blob([byteArray], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = buildDownloadFilename(name, extension);
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const csvContent = buildCsvContent(run, edits);
    if (!csvContent) return;
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "grading-results.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <Box component="section" className={`${styles.results} ${layout.results}`} ref={sectionRef} tabIndex={-1}>
      {banner}
      <Box className={`${styles.resultsHeader} ${layout.header}`}>
        <Typography component="h2" variant="h5">Grading Results</Typography>
        <Box className={layout.actions}>
          {canvasGradable && (
            <Button variant="contained" size="small" onClick={() => handlePostGrades()} loading={posting} loadingPosition="start" disabled={posting}>
              {posting ? "Posting…" : `Post ${gradableResults.length} grade(s) to Canvas`}
            </Button>
          )}
          <Button variant="outlined" size="small" onClick={handleExportCsv}>
            Export CSV
          </Button>
        </Box>
      </Box>

      {canvasGradable && (
        <Typography component="p" variant="inherit" className={styles.fieldHint}>
          Edit grades and comments in the table, then post. Grades write to the
          assignment&apos;s gradebook column and comments are added to each submission. If the Canvas
          assignment has an attached rubric, the per-criterion scores fill the SpeedGrader rubric too
          (matched by name). Use a row&apos;s Post to Canvas button to post just that student, or Open in
          SpeedGrader to jump straight to their submission.
          {postSummary ? ` ${postSummary}` : ""}
        </Typography>
      )}

      <GradingResultsContext run={run} assignmentName={assignmentName} canvasUrl={canvasUrl}
        copiedKey={copiedKey} onCopy={onCopy} compactContext={compactContext} />

      {searchable && (
        <>
          <Box className={styles.adaptRow}>
            <TextField
              type="search"
              size="small"
              label="Search graded rows"
              placeholder={filterPlaceholder}
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              className={controls.fieldMd}
            />
          </Box>
          {filterQuery.trim() !== "" && (
            <Typography component="p" variant="inherit" className={styles.fieldHint}>
              {`Showing ${visibleResults.length} of ${sortedResults.length} row${sortedResults.length === 1 ? "" : "s"}.`}{" "}
              <Button type="button" variant="text" className={styles.linkButton} onClick={() => setFilterQuery("")}>
                Clear
              </Button>
            </Typography>
          )}
        </>
      )}

      <Typography component="p" variant="inherit" className={styles.fieldHint}>Scroll the table sideways for all criteria and actions.</Typography>
      <Box className={`${styles.matrixWrap} ${layout.tableScroll}`} role="region" aria-label="Grading results table" tabIndex={0}>
        <Table className={styles.matrix}>
          <TableHead>
            <ResultsTableHeaderRow
              rubricAreaNames={run.rubricAreaNames}
              sortState={sortState}
              onSort={handleSort}
              sortLabel={sortLabel}
            />
          </TableHead>
          <TableBody>
            {searchable && filterQuery.trim() !== "" && visibleResults.length === 0 && (
              <TableRow>
                <TableCell colSpan={2 + run.rubricAreaNames.length + 2}>
                  {`No rows match "${filterQuery.trim()}". `}
                  <Button type="button" variant="text" className={styles.linkButton} onClick={() => setFilterQuery("")}>
                    Clear
                  </Button>
                </TableCell>
              </TableRow>
            )}
            {visibleResults.map((result) => {
              const versionedResult = getVersionedResult?.(result);
              const areaMap = new Map(result.rubricAreas.map((area) => [area.area, area]));
              const edit = edits[result.student] ?? defaultRowEdit(result);
              const status = postStatus[result.student];
              const sgHref = speedGraderHref(run.speedGraderUrl, result.userId);
              const canPostRow = canvasGradable && typeof result.userId === "number";
              const rowPosting = posting || status?.status === "posting";
              const postOneArmed = isPostOneArmed(armedPostOne, result.student, status?.status, postOneRowSignature(result, edit));
              const ungradedState = classifyRow(result, edit).state;
              const ungradedRowLabel = describeUngradedRowLabel(ungradedState);

              return (
                <TableRow key={`${result.student}-matrix`} data-ungraded-state={ungradedState}>
                  <TableCell>
                    <StudentNameCell
                      student={result.student}
                      ungradedRowLabel={ungradedRowLabel}
                      speedGraderHref={sgHref}
                      unresolved={unresolvedStudents?.has(result.student) ?? false}
                    />
                    {result.ungraded?.kind === "grading-failed" && <Alert severity="warning" sx={{ mt: 1 }}>Instructor review: {instructorHoldReason(result.ungraded.message)}</Alert>}
                    {versionedResult && <VersionedResultDetails row={versionedResult} displayCriteria={JSON.stringify(versionedResult.areas) !== JSON.stringify(result.rubricAreas)} />}
                    <IncompleteEvidenceReview row={result} reviewed={reviewedEvidence.has(result)} onChange={(value) => setEvidenceReview((previous) => { const next = new Set(previous.run === run ? previous.rows : []); if (value) next.add(result); else next.delete(result); return { run, rows: next }; })} />
                    {canPostRow && (
                      <Box style={{ marginTop: "var(--space-1)" }}>
                        <Button
                          variant={postOneArmed ? "contained" : "outlined"}
                          color={postOneArmed ? "warning" : "primary"}
                          size="small"
                          onClick={() => handlePostOne(result)}
                          onBlur={() => setArmedPostOne((a) => (a && a.student === result.student ? null : a))}
                          disabled={rowPosting}
                          title={postOneArmed ? "This writes to the live Canvas gradebook." : undefined}
                        >
                          {status?.status === "posted" ? "Re-post" : postOneArmed ? "Confirm post" : "Post to Canvas"}
                        </Button>
                      </Box>
                    )}
                    {onRegrade && (
                      <Box style={{ marginTop: "var(--space-1)" }}>
                        {!regradeCandidates?.has(result.student) && <RegradeButton busy={regradingStudents?.has(result.student) ?? false} onClick={() => handleRegradeRow(result.student)} />}
                      </Box>
                    )}
                    {regradeFailures?.has(result.student) && <Box role="alert">Regrade failed or the current grade changed. Your current grade and edits are unchanged; you can retry.</Box>}
                    {regradeCandidates?.get(result.student) && <RegradeCandidate candidate={regradeCandidates.get(result.student)!} disabled={rowPosting}
                      onDiscard={() => onDiscardRegrade?.(result.student)}
                      onAccept={() => handleAcceptRegrade(result.student)} />}
                    {repositoryProposals && <RepositoryProposalReview row={result} edit={edit} adapter={repositoryProposals} onAccepted={(next, scoreChanged) => {
                      setEdits((previous) => ({ ...previous, [result.student]: next }));
                      if (scoreChanged) clearPostStatus(result.student);
                    }} />}
                    {status && status.status !== "idle" && (
                      <Box
                        className={styles.fieldHint}
                        style={{
                          color:
                            status.status === "error"
                              ? "var(--danger)"
                              : status.status === "skipped"
                                ? "var(--warning-ink)"
                                : undefined,
                        }}
                      >
                        {status.status === "posted"
                          ? "Posted to Canvas"
                          : status.status === "posting"
                            ? "Posting…"
                            : status.status === "skipped"
                              ? describeSkippedStatus(status.message)
                              : `Failed: ${status.message ?? ""}`}
                      </Box>
                    )}
                    {(() => {
                      const cr = codeRunFor(result);
                      // neededStdin (code-runner.ts): this run failed only because
                      // this sandbox's hardcoded empty stdin starved a required
                      // input read, not because of a defect in the student's code
                      // - scored neutrally (excluded, not zeroed - see
                      // embedded-grader/index.ts). Labeling it the same red
                      // "Code: errors" as a genuine failure would mislead the
                      // instructor into thinking it dragged the score down.
                      const label = codeRunDisplay(cr)?.label;
                      return (
                        <Box style={{ marginTop: "var(--space-1)" }}>
                          {label && (
                            <Typography component="div"
                              className={styles.fieldHint}
                              style={{
                                color:
                                  cr && !cr.error && !cr.neededStdin && !cr.ran
                                    ? "var(--danger)"
                                    : undefined,
                              }}
                            >
                              {label}
                            </Typography>
                          )}
                          <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", gap: "var(--space-1)", marginTop: "var(--space-1)" }}>
                            <Button
                              variant="outlined"
                              size="small"
                              loading={codeRunning[result.student]}
                              loadingPosition="start"
                              disabled={codeRunning[result.student]}
                              onClick={() => handleRunCode(result)}
                            >
                              {codeRunning[result.student] ? "Running…" : "Run code"}
                            </Button>
                            {cr && (
                              <Button
                                variant="outlined"
                                size="small"
                                onClick={() => setCodeOutputStudent(result.student)}
                              >
                                View output
                              </Button>
                            )}
                          </Box>
                        </Box>
                      );
                    })()}
                  </TableCell>
                  <TableCell>
                    <FilesCell
                      result={result}
                      filesRetained={filesRetained}
                      onOpenPreview={onOpenPreview}
                      onDownloadFile={handleDownloadFile}
                      onBrowseAll={setBrowseFilesFor}
                    />
                  </TableCell>
                  {run.rubricAreaNames.map((areaName) => {
                    const area = areaMap.get(areaName);
                    const areaEdit = area
                      ? edit.areas[areaName] ?? { score: area.score }
                      : null;
                    // JOB B (docs/rubric-criteria-breakdown-acceptance-criteria.md):
                    // a percentage beside each criterion's raw "8/10"-shaped
                    // score, computed from THAT area's own score string alone
                    // (B1 - never from a rubric's declared points, which can
                    // be rescaled or absent entirely) and shown only when it
                    // actually parses (B1 item 3 - never a fabricated NaN%
                    // for a blank or unreadable score, e.g. an empty area
                    // engine.ts:212 routinely emits before grading).
                    const areaPercent =
                      areaEdit && scorePercentValue(areaEdit.score) !== null
                        ? formatScorePercent(areaEdit.score)
                        : null;
                    return (
                      <TableCell key={`${result.student}-${areaName}`}>
                        {area && areaEdit ? (
                          <Box className={styles.rubricAreaCell}>
                            <TextField
                              size="small"
                              value={areaEdit.score}
                              onChange={(e) => updateArea(result.student, areaName, { score: e.target.value })}
                              aria-label={`${areaName} score for ${result.student}`}
                              sx={{ width: 84 }}
                              slotProps={{
                                htmlInput: {
                                  style: {
                                    padding: "var(--space-1) var(--space-2)",
                                    fontVariantNumeric: "tabular-nums",
                                  },
                                },
                              }}
                            />
                            {areaPercent && <Box component="span" className={styles.rubricAreaPercent}>{areaPercent}</Box>}
                          </Box>
                        ) : (
                          "-"
                        )}
                      </TableCell>
                    );
                  })}
                  <TableCell>
                    <TextField
                      size="small"
                      value={edit.total}
                      onChange={(e) => updateEdit(result.student, { total: e.target.value })}
                      aria-label={`Grade for ${result.student}`}
                      sx={{ width: 92 }}
                      slotProps={{
                        htmlInput: {
                          style: {
                            padding: "var(--space-1) var(--space-2)",
                            fontVariantNumeric: "tabular-nums",
                          },
                        },
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <RowFeedbackBoxes
                      student={result.student}
                      edit={edit}
                      copiedKey={copiedKey}
                      onCopy={onCopy}
                      onChangeField={(field, value) => updateFeedbackField(result.student, field, value)}
                      onExpand={(field) => setExpandedBox({ student: result.student, field })}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Box>

      {expandedBox && (
        <FeedbackExpandModal
          student={expandedBox.student}
          field={expandedBox.field}
          edit={edits[expandedBox.student] ?? blankRowEdit()}
          onChange={(field, value) => updateFeedbackField(expandedBox.student, field, value)}
          onClose={() => setExpandedBox(null)}
        />
      )}
      {codeOutputStudent && (() => {
        const row = run.results.find((r) => r.student === codeOutputStudent);
        const cr = codeRuns[codeOutputStudent] ?? row?.codeExecution ?? null;
        return (
          <ModalShell
            label={`Code output for ${codeOutputStudent}`}
            onDismiss={() => setCodeOutputStudent(null)}
          >
            <Box className={styles.previewHeader}>
              <Box>
                <Typography component="p" variant="inherit" className={styles.previewMeta}>Student: {codeOutputStudent}</Typography>
                <Typography component="h3" variant="h6">Code execution{cr && !cr.error ? ` (${cr.language})` : ""}</Typography>
              </Box>
              <Button
                type="button"
                className={styles.previewCloseButton}
                onClick={() => setCodeOutputStudent(null)}
              >
                Close
              </Button>
            </Box>
            {!cr ? (
              <Typography component="p" variant="inherit" className={styles.previewNotice}>No code was run for this submission.</Typography>
            ) : cr.error ? (
              <Typography component="p" variant="inherit" className={styles.previewNotice}>The code runner could not execute this submission: {cr.error}</Typography>
            ) : (
              <>
                {/* Same neutral case as the row badge above (see its comment):
                    a run that failed ONLY because this sandbox feeds empty
                    stdin is excluded from scoring, not zeroed, so this modal
                    must not report it as a plain "no" - that reads as the
                    student's code being broken when it is not. Wording is
                    reused verbatim from the badge rather than re-invented, so
                    one vocabulary describes this state everywhere. */}
                <Typography component="p" className={styles.previewMeta}>
                  Ran without errors:{" "}
                  {codeRunDisplay(cr)?.detail}
                </Typography>
                {cr.compileOutput && cr.compileOutput.trim() && (
                  <>
                    <Typography component="p" variant="inherit" className={styles.previewMeta}>Compiler output</Typography>
                    <Box component="pre" className={styles.previewContent}>{cr.compileOutput}</Box>
                  </>
                )}
                <Typography component="p" variant="inherit" className={styles.previewMeta}>Output (stdout)</Typography>
                <Box component="pre" className={styles.previewContent}>{cr.stdout || "(none)"}</Box>
                {cr.stderr && cr.stderr.trim() && (
                  <>
                    <Typography component="p" variant="inherit" className={styles.previewMeta}>Errors (stderr)</Typography>
                    <Box component="pre" className={styles.previewContent}>{cr.stderr}</Box>
                  </>
                )}
              </>
            )}
          </ModalShell>
        );
      })()}
      {browseFilesFor && (
        <SubmittedFilesPanel
          student={browseFilesFor.student}
          files={browseFilesFor.submittedFiles}
          submissionTruncated={browseFilesFor.submissionTruncated}
          onClose={() => setBrowseFilesFor(null)}
        />
      )}
    </Box>
  );
});

export default GradingResults;
