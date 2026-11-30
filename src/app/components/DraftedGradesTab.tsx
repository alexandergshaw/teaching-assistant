"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import { Fragment, useEffect, useState } from "react";
import { Button, TextField, MenuItem } from "@mui/material";
import TabHeader from "./TabHeader";
import { useSupabase } from "@/context/SupabaseProvider";
import { listPendingGradingDrafts, deleteGradingDraft, type GradingDraft, type GradingDraftPayload } from "@/lib/grading-drafts";
import type { GradingRunEntry, GradeResult } from "@/lib/grade";
// A31-R8 (docs/a31-scope.md 8.2, Ruling 3): the second editable comment
// field's render path. Value-imported from @/lib/grade/types, never the
// @/lib/grade barrel (this file's own comment below on
// repoGradeScoreDisplay explains the barrel's client-bundle risk) - and this
// keeps DraftedGradesTab outside grading-results/'s CLIENT_FILES consumer
// set entirely (gradingResultsHelpersWiring.test.ts), so no guard file
// changes for this correction.
import { isUngraded, UNGRADED_NOT_ATTEMPTED_MESSAGES } from "@/lib/grade/types";
import { useDraftedGradesInbox } from "./DraftedGradesInbox";
import { updateGradingDraftPayloadAction, postGradingDraftAction, pullSubmissionAction } from "../actions";
import { parseCanvasCourseId } from "@/lib/canvas-url";
import type { CanvasSubmissionDetail } from "@/lib/canvas";
import { looksLikeGithubUrl } from "@/lib/submission-repo";
import TabShell from "./TabShell";
import CommentEditModal from "./drafted-grades/CommentEditModal";
import SubmissionCodePanel from "./drafted-grades/SubmissionCodePanel";
import AssignmentChecklistPanel from "./drafted-grades/AssignmentChecklistPanel";
import RepoGradingLogPanel from "./drafted-grades/RepoGradingLogPanel";
import ClassTrendsPanel from "./drafted-grades/ClassTrendsPanel";
import { hasTrendableResults } from "./grading-results/classTrendsEntry";
import { buildAssignmentChecklistSections, applyDerivedChecklist } from "@/lib/grading-draft-checklist";
import {
  buildDraftSections,
  collectCourseNames,
  draftCourseNames,
  resolveEffectiveCourseFilter,
  summarizeSections,
  hasActiveFilter,
  formatDraftTimestamp,
  parseCollapsedDraftIds,
  parseStoredSortOrder,
  type DraftSortOrder,
} from "@/lib/grading-draft-view";
import styles from "../page.module.css";
import local from "./DraftedGradesTab.module.css";
// docs/rubric-criteria-breakdown-acceptance-criteria.md B1/B2: the SAME
// tested helpers Repo Grades and GradingResults.tsx use to show a
// per-criterion percentage beside a raw "8/10"-shaped score. Cross-folder
// import, deliberately not a relocation - this module is pure (no React, no
// I/O, no server-only dependency), so it carries none of the client-bundle
// risk a value import of @/lib/grade would; src/lib/repo-grade-postability.ts
// already imports a sibling repo-grades helper the same way.
import { formatScorePercent, scorePercentValue } from "./repo-grades/repoGradeScoreDisplay";
// B2 (ux-audit-grading.md): the two-click "Post" arm used to key on a bare
// `draft.id`, so it stayed armed through a search/filter/sort change - a
// collapse-then-post path could send a whole draft, spanning several
// assignments and courses, from a screen with zero rows visible. Now armed
// against a SIGNATURE of the draft, its grade count, and the toolbar state -
// any change to any of those disarms by construction. See that module's own
// header comment for why the signature is an ordered JSON.stringify tuple,
// not confirmArming.ts's sorting selectionSignature.
import { draftPostArmSignature, isConfirmArmed } from "./drafted-grades/draftPostArming";
import { timeGradingAction } from "./grading/gradingActionSeam";
import { Table as MuiTable, TableHead as MuiTableHead, TableRow as MuiTableRow, TableCell as MuiTableCell, TableBody as MuiTableBody } from "@mui/material";
import { LoadingSpinner, LoadingStatus } from "@/app/components/ui/AppLoading";

type CommentEditState = {
  draftId: string;
  runIdx: number;
  resultIdx: number;
  areaName: string;
} | null;

const COLLAPSED_DRAFTS_KEY = "ta-drafts-collapsed";

// A31-R8 (docs/a31-scope.md 8.2, Ruling 3): a not-attempted row's overall
// comment is corrected at RENDER, from the row's own `stoppedBy`
// discriminator - never by rewriting a stored draft's `overallComment`.
// Correcting from the discriminator (rather than comparing the stored text
// against a list of retired strings, as ungradedDisclosure.ts's
// correctUngradedFeedbackSeed does for the review table's edit state) is
// what lets this same function correct a draft persisted before this change:
// `r.ungraded.stoppedBy` was set by the engine at grading time and never
// changes, even though the message text it used to carry has. Explicitly
// NOT IN REMIT: migrating the `overallComment` already stored in a
// `grading_drafts` row - that would rewrite text an instructor may have
// edited by hand, a bigger and more dangerous change than this row is
// chartered for.
function displayOverallComment(result: GradeResult): string {
  if (isUngraded(result) && result.ungraded.kind === "not-attempted") {
    return UNGRADED_NOT_ATTEMPTED_MESSAGES[result.ungraded.stoppedBy];
  }
  return result.overallComment;
}

export default function DraftedGradesTab({ onOpenWorkflow }: { onOpenWorkflow?: (id: string) => void }) {
  const { supabase, user } = useSupabase();
  const { refresh: refreshDraftsBadge } = useDraftedGradesInbox();

  // Data state
  const [drafts, setDrafts] = useState<GradingDraft[] | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, { totalScore: string; overallComment: string }>>({});
  // B2: holds the SIGNATURE (draftPostArmSignature) the "Post" arm was set
  // for, not a bare draft id - isConfirmArmed compares it against the
  // CURRENT signature, so any change to the grade count, search, course
  // filter, or sort disarms by construction. See draftPostArming.ts.
  const [confirmPost, setConfirmPost] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState<Set<string>>(new Set());
  const [submissions, setSubmissions] = useState<
    Record<string, { status: "loading" | "ready" | "error"; data?: CanvasSubmissionDetail; error?: string }>
  >({});
  const [commentEditState, setCommentEditState] = useState<CommentEditState>(null);

  // Toolbar state (persisted)
  const [search, setSearch] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return localStorage.getItem("ta-drafts-search") ?? "";
  });
  const [sort, setSort] = useState<DraftSortOrder>(() => {
    if (typeof window === "undefined") return "newest";
    return parseStoredSortOrder(localStorage.getItem("ta-drafts-sort"));
  });
  const [courseFilter, setCourseFilter] = useState<string>(() => {
    if (typeof window === "undefined") return "all";
    return localStorage.getItem("ta-drafts-course") ?? "all";
  });

  // Which draft sections are collapsed to just their header - a density
  // control, persisted like every other ta- control so a reload doesn't
  // silently re-expand (or re-collapse) everything the instructor already
  // triaged. A corrupt/unknown stored value degrades to "nothing collapsed"
  // via parseCollapsedDraftIds, never to hiding every draft.
  const [collapsedDrafts, setCollapsedDrafts] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    return new Set(parseCollapsedDraftIds(localStorage.getItem(COLLAPSED_DRAFTS_KEY)));
  });

  // Load drafts on mount and when user changes
  useEffect(() => {
    if (!user) {
      return;
    }

    let cancelled = false;

    (async () => {
      setStatus("loading");
      setError(null);
      try {
        const loaded = await listPendingGradingDrafts(supabase, user.id);
        if (!cancelled) {
          setDrafts(loaded);
          setStatus("ready");
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load drafted grades");
          setStatus("error");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, supabase]);

  const reload = async () => {
    if (!user) return;
    setStatus("loading");
    try {
      const loaded = await listPendingGradingDrafts(supabase, user.id);
      setDrafts(loaded);
      setStatus("ready");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reload failed");
      setStatus("error");
    }
  };

  const handleDelete = async (draft: GradingDraft) => {
    if (confirmDelete !== draft.id) {
      setConfirmDelete(draft.id);
      return;
    }

    setConfirmDelete(null);
    setDrafts((prev) => (prev ? prev.filter((d) => d.id !== draft.id) : null));
    refreshDraftsBadge();

    try {
      await deleteGradingDraft(supabase, user!.id, draft.id);
      setNote({ kind: "success", text: "Drafted grade deleted." });
    } catch (err) {
      setNote({
        kind: "error",
        text: err instanceof Error ? err.message : "Delete failed",
      });
      void reload();
    }
  };

  const setDraftCollapsed = (draftId: string, collapsed: boolean) => {
    setCollapsedDrafts((prev) => {
      const next = new Set(prev);
      if (collapsed) next.add(draftId);
      else next.delete(draftId);
      return next;
    });
  };

  const startEdit = (draft: GradingDraft) => {
    const seed: Record<string, { totalScore: string; overallComment: string }> = {};
    draft.payload.runs.forEach((entry, runIdx) => {
      entry.run.results.forEach((r, resultIdx) => {
        seed[`${draft.id}:${runIdx}:${resultIdx}`] = {
          totalScore: r.totalScore,
          overallComment: displayOverallComment(r),
        };
      });
    });
    setEdits(seed);
    setEditingDraftId(draft.id);
    setConfirmPost(null);
    // Editing needs the rows visible - uncollapse so the inputs aren't hidden.
    setDraftCollapsed(draft.id, false);
  };

  const cancelEdit = () => {
    setEditingDraftId(null);
    setEdits({});
  };

  const saveEdit = async (draft: GradingDraft) => {
    const newPayload: GradingDraftPayload = {
      runs: draft.payload.runs.map((entry, runIdx) => ({
        ...entry,
        run: {
          ...entry.run,
          results: entry.run.results.map((r, resultIdx) => {
            const e = edits[`${draft.id}:${runIdx}:${resultIdx}`];
            return e ? { ...r, totalScore: e.totalScore, overallComment: e.overallComment } : r;
          }),
        },
      })),
    };
    setBusy(draft.id);
    try {
      const res = await updateGradingDraftPayloadAction(draft.id, newPayload);
      if ("error" in res) throw new Error(res.error);
      setDrafts((prev) => (prev ? prev.map((d) => (d.id === draft.id ? { ...d, payload: newPayload } : d)) : null));
      setNote({ kind: "success", text: "Draft updated." });
      cancelEdit();
    } catch (err) {
      setNote({ kind: "error", text: err instanceof Error ? err.message : "Could not save." });
    } finally {
      setBusy(null);
    }
  };

  // Cache a freshly derived per-assignment checklist onto the draft so
  // reopening this page never re-derives (and re-bills) it. Optimistic: the
  // local draft state updates immediately so the panel can collapse the
  // "derive" control right away, and the save happens in the background -
  // matching saveEdit/CommentEditModal's existing pattern for editing a
  // draft's payload.
  const handleChecklistDerived = async (draft: GradingDraft, runIdx: number, items: string[]) => {
    const newPayload = applyDerivedChecklist(draft.payload, runIdx, items);
    setDrafts((prev) => (prev ? prev.map((d) => (d.id === draft.id ? { ...d, payload: newPayload } : d)) : null));
    try {
      const res = await updateGradingDraftPayloadAction(draft.id, newPayload);
      if ("error" in res) {
        setNote({ kind: "error", text: `Checklist derived, but could not be saved: ${res.error}` });
      }
    } catch (err) {
      setNote({
        kind: "error",
        text: `Checklist derived, but could not be saved: ${err instanceof Error ? err.message : "unknown error"}`,
      });
    }
  };

  // B2: `gradeCount` is the SAME value the section header already computes
  // for display (see the sections.map render below) - passed in here rather
  // than re-derived, so the arming signature can never disagree with the
  // count shown above the button the instructor is looking at. (The course
  // names themselves are read into the confirm LABEL at the JSX call site,
  // not needed inside this handler.)
  const handlePost = async (draft: GradingDraft, gradeCount: number) => {
    const armSignature = draftPostArmSignature({
      draftId: draft.id,
      gradeCount,
      sort,
      search,
      courseFilter: effectiveCourseFilter,
    });
    if (!isConfirmArmed(confirmPost, armSignature)) {
      setConfirmPost(armSignature);
      // (c) The second click must never be blind: force this section open so
      // the rows a confirmed click would post are on screen for the arming
      // click, exactly as startEdit already does above.
      setDraftCollapsed(draft.id, false);
      return;
    }
    setConfirmPost(null);
    setBusy(draft.id);
    try {
      const res = await timeGradingAction("post_draft", () => postGradingDraftAction(draft.id));
      if ("error" in res) throw new Error(res.error);
      // B1: a draft is only genuinely fully posted when NOTHING was failed
      // AND nothing was silently skipped (a blank grade/comment that never
      // reached Canvas at all) - `res.failed === 0` alone used to delete the
      // draft even when some students were dropped without a network call.
      const clean = res.failed === 0 && res.skipped === 0;
      if (clean) {
        setDrafts((prev) => (prev ? prev.filter((d) => d.id !== draft.id) : null));
      } else {
        void reload();
      }
      refreshDraftsBadge();
      const parts = [
        res.failed > 0 ? `${res.failed} failed` : "",
        res.skipped > 0 ? `${res.skipped} skipped (no grade or comment to send)` : "",
      ].filter(Boolean);
      setNote({
        kind: clean ? "success" : "error",
        text: `Posted ${res.posted} of ${res.attempted} attempted grade${res.attempted === 1 ? "" : "s"}${parts.length ? `, ${parts.join(", ")}` : ""}${clean ? "" : " - draft kept for retry"}.`,
      });
    } catch (err) {
      setNote({ kind: "error", text: err instanceof Error ? err.message : "Could not post grades." });
    } finally {
      setBusy(null);
    }
  };

  // Persist search to localStorage
  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem("ta-drafts-search", search);
  }, [search]);

  // Persist sort to localStorage
  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem("ta-drafts-sort", sort);
  }, [sort]);

  // Persist courseFilter to localStorage
  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem("ta-drafts-course", courseFilter);
  }, [courseFilter]);

  // Persist which draft sections are collapsed
  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(COLLAPSED_DRAFTS_KEY, JSON.stringify(Array.from(collapsedDrafts)));
  }, [collapsedDrafts]);

  // Get list of distinct courses for filter
  const courseNames = collectCourseNames(drafts || []);

  // If the persisted course filter is no longer present among the loaded drafts
  // (e.g. that draft was reviewed and left the pending list), fall back to "all"
  // for display and filtering so the tab never silently hides everything. The raw
  // persisted value is kept, so the filter re-activates if that course reappears.
  const effectiveCourseFilter = resolveEffectiveCourseFilter(courseFilter, courseNames);

  const activeFilter = hasActiveFilter(search, effectiveCourseFilter);

  // Build the rendered sections: grouped, filtered, and sorted.
  const sections = buildDraftSections(drafts || [], { search, courseFilter: effectiveCourseFilter, sort });
  const { totalGrades, totalDrafts } = summarizeSections(sections);

  const toggleExpand = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const submissionTarget = (entry: GradingRunEntry, result: GradeResult) => {
    if (typeof result.userId !== "number") return null;
    const courseId = parseCanvasCourseId(entry.canvasUrl);
    const assignmentId = entry.canvasUrl.match(/\/assignments\/(\d+)/)?.[1] ?? null;
    const code = (entry.institution ?? "").trim();
    if (!courseId || !assignmentId || !code) return null;
    return { code, courseId, assignmentId, userId: result.userId };
  };

  const togglePreview = (key: string, entry: GradingRunEntry, result: GradeResult) => {
    setPreviewOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) { next.delete(key); return next; }
      next.add(key);
      return next;
    });
    // Lazy-load once.
    if (previewOpen.has(key) || submissions[key]) return;
    const t = submissionTarget(entry, result);
    if (!t) return;
    setSubmissions((prev) => ({ ...prev, [key]: { status: "loading" } }));
    void (async () => {
      const res = await pullSubmissionAction(t.code, t.courseId, t.assignmentId, t.userId);
      setSubmissions((prev) => ({
        ...prev,
        [key]: "error" in res
          ? { status: "error", error: res.error }
          : { status: "ready", data: res.submission },
      }));
    })();
  };

  return (
    <TabShell>
      <TabHeader
        eyebrow="Grades"
        title="Drafted grades"
        subtitle="AI-drafted grades from the Grade submissions to a draft workflow live here until you review and post them. Posting writes directly to your LMS and cannot be undone."
      />

      {note && (
        <Box className={note.kind === "error" ? styles.error : styles.fieldHint}>
          {note.text}
        </Box>
      )}

      {status === "loading" && (
        <Box className={styles.loadingState} role="status" aria-live="polite">
          <LoadingSpinner />
          <Box className={styles.loadingTitle}>Loading drafted grades…</Box>
        </Box>
      )}

      {status === "error" && (
        <Box className={styles.error}>{error || "Failed to load drafted grades"}</Box>
      )}

      {status === "ready" && drafts !== null && (
        <>
          <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", marginBottom: "var(--space-4)", alignContent: "start" }}>
            <Button
              variant="outlined"
              size="small"
              onClick={() => void reload()}
            >
              Refresh
            </Button>
            {sections.length > 0 && (
              <Button
                variant="text"
                size="small"
                onClick={() =>
                  setCollapsedDrafts((prev) => {
                    const allCollapsed = sections.every((s) => prev.has(s.draft.id));
                    return allCollapsed ? new Set() : new Set(sections.map((s) => s.draft.id));
                  })
                }
              >
                {sections.every((s) => collapsedDrafts.has(s.draft.id)) ? "Expand all" : "Collapse all"}
              </Button>
            )}
            <Box style={{ marginLeft: "auto", display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", alignContent: "start" }}>
              <TextField
                size="small"
                type="search"
                placeholder="Search by student, assignment, or course…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                sx={{ flex: "1 1 200px", maxWidth: 300 }}
              />
              <TextField
                select
                size="small"
                value={effectiveCourseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                sx={{ minWidth: 140 }}
              >
                <MenuItem value="all">All courses</MenuItem>
                {courseNames.map((courseName) => (
                  <MenuItem key={courseName} value={courseName}>
                    {courseName}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                value={sort}
                onChange={(e) => setSort(e.target.value as DraftSortOrder)}
                sx={{ minWidth: 120 }}
              >
                <MenuItem value="newest">Newest</MenuItem>
                <MenuItem value="oldest">Oldest</MenuItem>
              </TextField>
            </Box>
          </Box>

          <Box className={styles.fieldHint} style={{ margin: 0 }}>
            {totalGrades} drafted grade{totalGrades === 1 ? "" : "s"} across {totalDrafts} draft{totalDrafts === 1 ? "" : "s"}
          </Box>

          {drafts.length === 0 ? (
            <Box className={styles.emptyState}>No drafted grades yet. Run the Grade submissions to a draft workflow (attended or scheduled) and its results will appear here for you to review and post.</Box>
          ) : sections.length === 0 ? (
            <Box className={styles.emptyState}>
              {activeFilter
                ? "No drafted grades match your search."
                : "These drafts contain no gradable results yet."}
            </Box>
          ) : (
            <Box className={styles.draftList}>
              {sections.map(({ draft, groups }) => {
                const checklistSections = buildAssignmentChecklistSections(draft.payload);
                const isCollapsed = collapsedDrafts.has(draft.id);
                const gradeCount = groups.reduce((total, g) => total + g.results.length, 0);
                const courses = draftCourseNames(draft);
                return (
                <Box key={draft.id} className={styles.draftSection}>
                  <Box className={styles.draftSectionHead}>
                    <Box style={{ minWidth: 0 }}>
                      <Box style={{ display: "grid", gridAutoFlow: "row", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 9rem), 1fr))", gap: "var(--space-2)", alignItems: "center", alignContent: "start" }}>
                        <Button
                          type="button"
                          className={styles.linkButton}
                          onClick={() => setDraftCollapsed(draft.id, !isCollapsed)}
                          aria-expanded={!isCollapsed}
                          style={{ fontWeight: 700 }}
                        >
                          {isCollapsed ? "▸" : "▾"}
                        </Button>
                        <Box className={styles.draftSectionTitle}>{draft.summary || "Grading draft"}</Box>
                        {draft.source && (
                          <Box component="span" className={`${styles.ghBadge} ${styles.ghBadgeNeutral}`}>
                            {draft.source === "repos" ? "Repo grade" : draft.source === "lms" ? "LMS grade" : "Submissions zip grade"}
                          </Box>
                        )}
                      </Box>
                      {courses.length > 0 && (
                        <Box className={local.courseChips}>
                          {courses.map((courseName) => (
                            <Box component="span" key={courseName} className={styles.typeChip}>
                              {courseName}
                            </Box>
                          ))}
                        </Box>
                      )}
                      <Box className={styles.draftSectionMeta} style={{ marginTop: "var(--space-1)" }}>
                        {formatDraftTimestamp(draft.createdAt)} · {gradeCount} grade{gradeCount === 1 ? "" : "s"}
                        {draft.workflowId && draft.workflowName && onOpenWorkflow && (
                          <>
                            {" · "}
                            <Button
                              type="button"
                              className={styles.linkButton}
                              onClick={() => onOpenWorkflow(draft.workflowId!)}
                            >
                              From workflow: {draft.workflowName}
                            </Button>
                          </>
                        )}
                      </Box>
                      <RepoGradingLogPanel draft={draft} />
                    </Box>
                    <Box className={styles.draftSectionActions}>
                      {editingDraftId === draft.id ? (
                        <>
                          <Button variant="contained" size="small" loading={busy === draft.id} loadingPosition="start" disabled={busy === draft.id} onClick={() => void saveEdit(draft)}>
                            {busy === draft.id ? "Saving…" : "Save"}
                          </Button>
                          <Button variant="outlined" size="small" disabled={busy === draft.id} onClick={cancelEdit}>
                            Cancel
                          </Button>
                        </>
                      ) : (
                        (() => {
                          // B2: the SAME signature handlePost itself computes -
                          // never a second, hand-rolled copy - so the label
                          // shown here and the arm handlePost checks can never
                          // disagree about what "armed" means.
                          const armSignature = draftPostArmSignature({
                            draftId: draft.id,
                            gradeCount,
                            sort,
                            search,
                            courseFilter: effectiveCourseFilter,
                          });
                          const postArmed = isConfirmArmed(confirmPost, armSignature);
                          return (
                            <>
                              <Button variant="outlined" size="small" onClick={() => startEdit(draft)}>
                                Edit
                              </Button>
                              <Button
                                variant="contained"
                                size="small"
                                loading={busy === draft.id}
                                loadingPosition="start"
                                disabled={busy === draft.id}
                                onClick={() => void handlePost(draft, gradeCount)}
                              >
                                {busy === draft.id
                                  ? "Posting…"
                                  : postArmed
                                    ? `Confirm post ${gradeCount} grade${gradeCount === 1 ? "" : "s"} to ${courses.length > 0 ? courses.join(", ") : "Canvas"} - no undo`
                                    : "Post"}
                              </Button>
                              <Button variant="outlined" size="small" color="error" onClick={() => void handleDelete(draft)}>
                                {confirmDelete === draft.id ? "Confirm delete" : "Delete"}
                              </Button>
                            </>
                          );
                        })()
                      )}
                    </Box>
                  </Box>

                  {!isCollapsed && (
                    <Box className={local.tableWrap}>
                      <MuiTable sx={{ borderCollapse: "separate", borderSpacing: "2px", width: "auto", font: "inherit" }} className={local.table}>
                        <MuiTableHead>
                          <MuiTableRow>
                            <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th" className={local.colStudent}>Student</MuiTableCell>
                            <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th" className={local.colScore}>Score</MuiTableCell>
                            <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th" className={local.colComment}>Comment</MuiTableCell>
                            <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "center", fontWeight: "bold" }} component="th" className={local.colActions}>Actions</MuiTableCell>
                          </MuiTableRow>
                        </MuiTableHead>
                        <MuiTableBody>
                          {groups.map(({ entry, runIdx, results }) => {
                            const checklistSection = checklistSections.find((s) => s.runIndex === runIdx);
                            return (
                              <Fragment key={`${draft.id}:${runIdx}`}>
                                <MuiTableRow className={local.groupRow}>
                                  <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" colSpan={4}>
                                    <Box className={local.groupHeader}>
                                      <Box component="span" className={local.groupTitle}>
                                        {entry.courseName} — {entry.assignmentName}
                                        {entry.pointsPossible != null ? ` (out of ${entry.pointsPossible})` : ""}
                                      </Box>
                                      <Box component="span" className={local.groupCount}>
                                        {results.length} student{results.length === 1 ? "" : "s"}
                                      </Box>
                                      {checklistSection && (
                                        <AssignmentChecklistPanel
                                          section={checklistSection}
                                          entry={entry}
                                          onChecklistDerived={(items) => void handleChecklistDerived(draft, runIdx, items)}
                                        />
                                      )}
                                      {hasTrendableResults(entry) && (
                                        <ClassTrendsPanel entry={entry} />
                                      )}
                                    </Box>
                                  </MuiTableCell>
                                </MuiTableRow>
                                {results.map(({ result, resultIdx }, idx) => {
                                  const expandKey = `${draft.id}:${runIdx}:${resultIdx}`;
                                  const isExpanded = expanded.has(expandKey);
                                  const isPreviewOpen = previewOpen.has(expandKey);
                                  const hasSubmissionTarget = !!submissionTarget(entry, result);
                                  return (
                                    <Fragment key={expandKey}>
                                      <MuiTableRow className={`${local.dataRow} ${idx % 2 === 1 ? local.rowEven : ""}`}>
                                        <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" className={local.colStudent}>
                                          <Box component="span" className={local.studentName}>{result.student}</Box>
                                        </MuiTableCell>
                                        <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" className={local.colScore}>
                                          {editingDraftId === draft.id ? (
                                            <TextField
                                              size="small"
                                              value={edits[expandKey]?.totalScore ?? result.totalScore}
                                              onChange={(e) =>
                                                setEdits((prev) => ({ ...prev, [expandKey]: { ...(prev[expandKey] ?? { totalScore: result.totalScore, overallComment: displayOverallComment(result) }), totalScore: e.target.value } }))
                                              }
                                              sx={{ width: 74 }}
                                              slotProps={{
                                                htmlInput: {
                                                  style: {
                                                    padding: "var(--space-1) var(--space-1)",
                                                    fontVariantNumeric: "tabular-nums",
                                                  },
                                                },
                                              }}
                                            />
                                          ) : (
                                            <Box component="span" className={local.score}>{result.totalScore || "—"}</Box>
                                          )}
                                        </MuiTableCell>
                                        <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" className={local.colComment}>
                                          {editingDraftId === draft.id ? (
                                            <TextField
                                              size="small"
                                              fullWidth
                                              value={edits[expandKey]?.overallComment ?? displayOverallComment(result)}
                                              onChange={(e) =>
                                                setEdits((prev) => ({ ...prev, [expandKey]: { ...(prev[expandKey] ?? { totalScore: result.totalScore, overallComment: displayOverallComment(result) }), overallComment: e.target.value } }))
                                              }
                                              slotProps={{ htmlInput: { style: { padding: "var(--space-1) var(--space-1)" } } }}
                                            />
                                          ) : (
                                            <Box component="span" className={local.comment} title={displayOverallComment(result)}>
                                              {displayOverallComment(result) || ""}
                                            </Box>
                                          )}
                                        </MuiTableCell>
                                        <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" className={local.colActions}>
                                          <Box className={local.actionsCell}>
                                            <Button
                                              size="small"
                                              variant="text"
                                              style={{ minWidth: 0 }}
                                              onClick={() => toggleExpand(expandKey)}
                                            >
                                              {isExpanded ? "Hide" : "Details"}
                                            </Button>
                                            {hasSubmissionTarget && (
                                              <Button
                                                size="small"
                                                variant="text"
                                                style={{ minWidth: 0 }}
                                                onClick={() => togglePreview(expandKey, entry, result)}
                                              >
                                                {isPreviewOpen ? "Hide submission" : "Preview"}
                                              </Button>
                                            )}
                                          </Box>
                                        </MuiTableCell>
                                      </MuiTableRow>
                                      {isExpanded && (
                                        <MuiTableRow>
                                          <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" colSpan={4} className={local.detailCell}>
                                            <Box className={styles.draftExpand}>
                                              {result.gradedRepo && (
                                                <Box className={styles.fieldHint} style={{ margin: "0 0 var(--space-1)" }}>
                                                  Graded from: {result.gradedRepo} @ {(result.gradedRef ?? "").slice(0, 12)}
                                                </Box>
                                              )}
                                              {result.rubricAreas.length > 0 && (
                                                <>
                                                  {result.rubricAreas.map((area, areaIdx) => {
                                                    // JOB B (docs/rubric-criteria-breakdown-acceptance-criteria.md):
                                                    // computed from THIS area's own score string alone (B1 - never
                                                    // from a rubric's declared points) and shown only when it
                                                    // actually parses (never a fabricated NaN% for a blank score).
                                                    const areaPercent =
                                                      scorePercentValue(area.score) !== null ? formatScorePercent(area.score) : null;
                                                    return (
                                                      <Box key={areaIdx} className={styles.draftRubricArea}>
                                                        <Box component="span" className={styles.draftRubricAreaName}>{area.area}</Box>
                                                        <Box component="span" className={styles.draftRubricAreaScore}>{area.score}</Box>
                                                        {areaPercent && (
                                                          <Box component="span" className={styles.draftRubricAreaPercent}>{areaPercent}</Box>
                                                        )}
                                                        <Box style={{ display: "grid", gridAutoFlow: "column", alignContent: "start", alignItems: "flex-start", gap: "var(--space-2)", flex: 1 }}>
                                                          <Box component="span" className={styles.fieldHint} style={{ margin: 0, flex: 1 }}>
                                                            {area.comment}
                                                          </Box>
                                                          <Button
                                                            size="small"
                                                            variant="text"
                                                            onClick={() => setCommentEditState({ draftId: draft.id, runIdx, resultIdx, areaName: area.area })}
                                                            style={{ whiteSpace: "nowrap", flexShrink: 0 }}
                                                          >
                                                            Preview / edit
                                                          </Button>
                                                        </Box>
                                                      </Box>
                                                    );
                                                  })}
                                                </>
                                              )}
                                              {result.overallComment && (
                                                <>
                                                  <Box className={styles.fieldHint} style={{ margin: 0 }}>
                                                    Comment
                                                  </Box>
                                                  <Typography component="p" variant="inherit" className={styles.draftFeedback}>{result.overallComment}</Typography>
                                                </>
                                              )}
                                              {result.feedback && result.feedback !== result.overallComment && (
                                                <>
                                                  <Box className={styles.fieldHint} style={{ margin: 0 }}>
                                                    Feedback
                                                  </Box>
                                                  <Typography component="p" variant="inherit" className={styles.draftFeedback}>{result.feedback}</Typography>
                                                </>
                                              )}
                                              {result.rubricAreas.length === 0 && !result.overallComment && (!result.feedback || result.feedback === result.overallComment) && (
                                                <Box component="span" className={styles.fieldHint}>No additional detail.</Box>
                                              )}
                                            </Box>
                                          </MuiTableCell>
                                        </MuiTableRow>
                                      )}
                                      {isPreviewOpen && (
                                        <MuiTableRow>
                                          <MuiTableCell sx={{ font: "inherit", color: "inherit", padding: 0, borderBottom: 0, textAlign: "inherit" }} component="td" colSpan={4} className={local.detailCell}>
                                            <Box className={styles.draftExpand}>
                                              {(() => {
                                                const sub = submissions[expandKey];
                                                if (!sub || sub.status === "loading") return <LoadingStatus component="span" className={styles.fieldHint}>Loading submission…</LoadingStatus>;
                                                if (sub.status === "error") return <Box className={styles.error}>{sub.error || "Could not load the submission."}</Box>;
                                                const d = sub.data!;
                                                const isGithubSubmission = !!d.url && looksLikeGithubUrl(d.url);
                                                return (
                                                  <>
                                                    <Box className={styles.fieldHint} style={{ margin: 0 }}>
                                                      Submission ({d.workflowState}{d.submittedAt ? `, ${new Date(d.submittedAt).toLocaleString()}` : ""})
                                                    </Box>
                                                    {d.text && <Typography component="p" variant="inherit" className={styles.draftFeedback}>{d.text}</Typography>}
                                                    {d.files.map((f, i) => (
                                                      <Box key={i} className={styles.fieldHint} style={{ margin: 0 }}>File: {f.name}</Box>
                                                    ))}
                                                    {!d.text && d.files.length === 0 && !d.url && (
                                                      <Box component="span" className={styles.fieldHint}>No submission content.</Box>
                                                    )}
                                                    {d.url && isGithubSubmission && (
                                                      <Box style={{ marginTop: "var(--space-1)" }}>
                                                        <Box className={styles.fieldHint} style={{ margin: "0 0 var(--space-1)" }}>
                                                          Submitted link: {d.url}
                                                        </Box>
                                                        <SubmissionCodePanel submissionUrl={d.url} />
                                                      </Box>
                                                    )}
                                                    {d.url && !isGithubSubmission && (
                                                      <Box className={styles.fieldHint} style={{ margin: 0 }}>
                                                        Submitted link:{" "}
                                                        <Link href={d.url} target="_blank" rel="noreferrer" className={styles.linkButton}>
                                                          {d.url}
                                                        </Link>
                                                      </Box>
                                                    )}
                                                    {d.speedGraderUrl && (
                                                      <Link href={d.speedGraderUrl} target="_blank" rel="noreferrer" className={styles.linkButton} style={{ marginTop: "var(--space-1)" }}>
                                                        Open in SpeedGrader
                                                      </Link>
                                                    )}
                                                  </>
                                                );
                                              })()}
                                            </Box>
                                          </MuiTableCell>
                                        </MuiTableRow>
                                      )}
                                    </Fragment>
                                  );
                                })}
                              </Fragment>
                            );
                          })}
                        </MuiTableBody>
                      </MuiTable>
                    </Box>
                  )}
                </Box>
                );
              })}
            </Box>
          )}

          {commentEditState && (() => {
            const draft = drafts.find((d) => d.id === commentEditState.draftId);
            const entry = draft?.payload.runs[commentEditState.runIdx];
            const result = entry?.run.results[commentEditState.resultIdx];
            const area = result?.rubricAreas.find((a) => a.area === commentEditState.areaName);

            if (!draft || !entry || !result || !area) {
              setCommentEditState(null);
              return null;
            }

            return (
              <CommentEditModal
                studentName={result.student}
                areaName={area.area}
                draftSummary={draft.summary}
                initialComment={area.comment}
                payload={draft.payload}
                runIndex={commentEditState.runIdx}
                resultIndex={commentEditState.resultIdx}
                draftId={draft.id}
                onSave={(newPayload) => {
                  setDrafts((prev) =>
                    prev ? prev.map((d) => (d.id === draft.id ? { ...d, payload: newPayload } : d)) : null
                  );
                }}
                onClose={() => setCommentEditState(null)}
              />
            );
          })()}
        </>
      )}
    </TabShell>
  );
}
