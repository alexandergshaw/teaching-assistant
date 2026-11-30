"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import {
  listGradingQueueAction,
  listGradingDismissalsAction,
  setAssignmentSeenAction,
  setCourseWatchedAction,
  type GradeActionState,
} from "../actions";
import type { CanvasQueueItem } from "@/lib/canvas";
import type { LlmProvider } from "@/lib/llm";
import type { PreviewFile } from "./FilePreviewModal";
import { formatRelative } from "../utils/time";
import { useInstitutionSelection, readActiveInstitution } from "@/lib/institutions";
import { useInstitutionCounts } from "./InstitutionCounts";
import GradingResults, { type GradingResultsHandle } from "./GradingResults";
import RubricProvenance from "./grading-results/RubricProvenance";
import { isCanvasCredentialRequiredError, CANVAS_CREDENTIAL_CTA_HREF, CANVAS_CREDENTIAL_CTA_LABEL } from "@/lib/canvas-credential-cta";
import styles from "../page.module.css";
import AppDisclosure from "@/app/components/ui/AppDisclosure";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

const AUTO_REFRESH_KEY = "ta-livefeed-autorefresh";
const AUTO_REFRESH_MS = 5 * 60 * 1000;
const DUE_SOON_MS = 3 * 24 * 60 * 60 * 1000;

type QueueSort = "due" | "count" | "course";
type KindFilter = "all" | "assignment" | "discussion";
type UrgencyFilter = "all" | "overdue" | "soon";
type Urgency = "overdue" | "soon" | "later" | "none";

const rowKeyOf = (row: CanvasQueueItem) => `${row.kind}-${row.id}`;

function urgencyOf(dueAt: string | null): Urgency {
  if (!dueAt) return "none";
  const t = Date.parse(dueAt);
  if (Number.isNaN(t)) return "none";
  const delta = t - Date.now();
  if (delta < 0) return "overdue";
  if (delta <= DUE_SOON_MS) return "soon";
  return "later";
}

function urgencyBadge(u: Urgency): { label: string; cls: string } | null {
  if (u === "overdue") return { label: "Overdue", cls: styles.lfBadgeOverdue };
  if (u === "soon") return { label: "Due soon", cls: styles.lfBadgeSoon };
  return null;
}

function Dot() {
  return <Box component="span" className={styles.lfDot} aria-hidden="true" />;
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      onClick={onClick}
      className={`${styles.lfChip}${active ? ` ${styles.lfChipActive}` : ""}`}
    >
      {children}
    </Button>
  );
}

function EmptyQueueIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M9 4h6a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v0a2 2 0 0 1 2-2Z" />
      <path d="M7 6H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-2" />
      <path d="M8 13l2.5 2.5L16 10" />
    </svg>
  );
}

export default function LiveFeedPanel({
  provider,
  pending,
  run,
  gradingRowKey,
  refreshSignal,
  canvasUrl,
  copiedKey,
  onCopy,
  onOpenPreview,
  onAutoGrade,
  onPosted,
}: {
  provider: LlmProvider;
  pending: boolean;
  run: GradeActionState["run"];
  gradingRowKey: string | null;
  refreshSignal: number;
  canvasUrl: string;
  copiedKey: string | null;
  onCopy: (key: string, value: string) => Promise<void>;
  /** `trigger` is the clicked opener element, forwarded to page.tsx unchanged
   * (this file has no call site of its own - see GradingResults.tsx). */
  onOpenPreview: (student: string, file: PreviewFile, trigger: HTMLElement) => void;
  onAutoGrade: (row: CanvasQueueItem) => void;
  onPosted: () => void;
}) {
  const { active } = useInstitutionSelection();
  const { refresh: refreshCounts } = useInstitutionCounts();
  const [rows, setRows] = useState<CanvasQueueItem[]>([]);
  const [queueErrors, setQueueErrors] = useState<Array<{ acronym: string; error: string }>>([]);
  const [queueState, setQueueState] = useState<{ status: "idle" | "loading" | "error"; message: string }>(
    () => ({ status: readActiveInstitution() ? "loading" : "idle", message: "" })
  );
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [urgencyFilter, setUrgencyFilter] = useState<UrgencyFilter>("all");
  const [sort, setSort] = useState<QueueSort>("due");
  const [autoRefresh, setAutoRefresh] = useState(
    () => typeof window !== "undefined" && localStorage.getItem(AUTO_REFRESH_KEY) === "1"
  );

  // Triage/grading focus: the open item, an optional bulk "grade in sequence"
  // walk, and a multi-select set for batch actions.
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [sequence, setSequence] = useState<string[] | null>(null);
  const [bulk, setBulk] = useState<Set<string>>(new Set());

  // Seen assignments + unwatched courses for the active institution (Supabase).
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [unwatched, setUnwatched] = useState<Set<string>>(new Set());
  const [showHidden, setShowHidden] = useState(false);

  const resultsHandle = useRef<GradingResultsHandle>(null);

  const loadDismissals = useCallback(async (code: string) => {
    const result = await listGradingDismissalsAction();
    if ("error" in result) return;
    setSeen(new Set(result.assignments.filter((d) => d.institution === code).map((d) => d.refId)));
    setUnwatched(new Set(result.courses.filter((d) => d.institution === code).map((d) => d.refId)));
  }, []);

  // Await-first so the effect performs no synchronous setState.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    (async () => {
      const result = await listGradingDismissalsAction();
      if (cancelled || "error" in result) return;
      setSeen(new Set(result.assignments.filter((d) => d.institution === active).map((d) => d.refId)));
      setUnwatched(new Set(result.courses.filter((d) => d.institution === active).map((d) => d.refId)));
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  const markSeen = async (row: CanvasQueueItem, value: boolean) => {
    setSeen((prev) => {
      const next = new Set(prev);
      if (value) next.add(row.assignmentId);
      else next.delete(row.assignmentId);
      return next;
    });
    const result = await setAssignmentSeenAction(active, row.assignmentId, value);
    if ("error" in result) {
      void loadDismissals(active);
      return;
    }
    refreshCounts();
  };

  const setWatched = async (courseId: string, value: boolean) => {
    setUnwatched((prev) => {
      const next = new Set(prev);
      if (value) next.delete(courseId);
      else next.add(courseId);
      return next;
    });
    const result = await setCourseWatchedAction(active, courseId, value);
    if ("error" in result) {
      void loadDismissals(active);
      return;
    }
    refreshCounts();
  };

  // Clear the queue + focus the instant the institution changes (adjust state
  // during render, not an effect).
  const [prevActive, setPrevActive] = useState(active);
  if (active !== prevActive) {
    setPrevActive(active);
    setRows([]);
    setQueueErrors([]);
    setQueueState({ status: active ? "loading" : "idle", message: "" });
    setSelectedKey(null);
    setSequence(null);
    setBulk(new Set());
  }

  const loadQueue = useCallback(async (code: string) => {
    setQueueState({ status: "loading", message: "" });
    const result = await listGradingQueueAction([code]);
    if ("error" in result) {
      setQueueState({ status: "error", message: result.error });
      return;
    }
    setRows(result.rows);
    setQueueErrors(result.errors);
    setQueueState({ status: "idle", message: "" });
    setUpdatedAt(new Date().toISOString());
  }, []);

  // Load on mount, on institution change, and when the parent bumps refreshSignal
  // (after posting). Await-first so the effect performs no synchronous setState.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    (async () => {
      const result = await listGradingQueueAction([active]);
      if (cancelled) return;
      if ("error" in result) {
        setQueueState({ status: "error", message: result.error });
        return;
      }
      setRows(result.rows);
      setQueueErrors(result.errors);
      setQueueState({ status: "idle", message: "" });
      setUpdatedAt(new Date().toISOString());
    })();
    return () => {
      cancelled = true;
    };
  }, [active, refreshSignal]);

  useEffect(() => {
    if (!autoRefresh || !active) return;
    const timer = setInterval(() => void loadQueue(active), AUTO_REFRESH_MS);
    return () => clearInterval(timer);
  }, [autoRefresh, active, loadQueue]);

  const toggleAutoRefresh = () => {
    setAutoRefresh((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") localStorage.setItem(AUTO_REFRESH_KEY, next ? "1" : "0");
      return next;
    });
  };

  const graderLabel = provider === "other" ? "deterministic grader" : "AI grader";

  const viewRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    let filtered = rows.filter((r) => {
      if (kindFilter !== "all" && r.kind !== kindFilter) return false;
      if (urgencyFilter !== "all" && urgencyOf(r.dueAt) !== urgencyFilter) return false;
      if (!showHidden && (unwatched.has(r.courseId) || seen.has(r.assignmentId))) return false;
      return true;
    });
    if (term) {
      filtered = filtered.filter(
        (r) => r.title.toLowerCase().includes(term) || r.courseName.toLowerCase().includes(term)
      );
    }
    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sort === "count") return b.needsGradingCount - a.needsGradingCount;
      if (sort === "course") {
        return a.courseName.localeCompare(b.courseName) || a.title.localeCompare(b.title);
      }
      // "due": soonest (and overdue) first; items with no due date sort last.
      const at = a.dueAt ? Date.parse(a.dueAt) : Number.POSITIVE_INFINITY;
      const bt = b.dueAt ? Date.parse(b.dueAt) : Number.POSITIVE_INFINITY;
      return at - bt;
    });
    return sorted;
  }, [rows, search, kindFilter, urgencyFilter, sort, showHidden, seen, unwatched]);

  const hiddenCount = useMemo(
    () => rows.filter((r) => unwatched.has(r.courseId) || seen.has(r.assignmentId)).length,
    [rows, seen, unwatched]
  );

  const summary = useMemo(() => {
    const total = viewRows.reduce((s, r) => s + r.needsGradingCount, 0);
    const overdue = viewRows.filter((r) => urgencyOf(r.dueAt) === "overdue").length;
    const courses = new Set(viewRows.map((r) => r.courseId)).size;
    return { total, overdue, courses };
  }, [viewRows]);

  const selectedRow = selectedKey ? rows.find((r) => rowKeyOf(r) === selectedKey) ?? null : null;

  const selectRow = (key: string) => {
    setSelectedKey(key);
    setSequence(null); // manual navigation exits any active sequence
  };

  // Advance to the next item in the active order (a bulk sequence, else the
  // visible list). Optionally auto-grade it (used while walking a sequence).
  const advance = (autoGradeNext: boolean) => {
    const order = sequence ?? viewRows.map(rowKeyOf);
    const idx = selectedKey ? order.indexOf(selectedKey) : -1;
    const nextKey = idx >= 0 && idx + 1 < order.length ? order[idx + 1] : null;
    setSelectedKey(nextKey);
    if (nextKey === null && sequence) setSequence(null);
    if (autoGradeNext && nextKey) {
      const nextRow = rows.find((r) => rowKeyOf(r) === nextKey);
      if (nextRow) onAutoGrade(nextRow);
    }
  };

  const inSequence = sequence !== null;

  // B3 (ux-audit-grading.md): this used to call postAll(false) - skipping
  // the confirm entirely for a whole-run write, the only caller of postAll
  // that ever did - and then advance() UNCONDITIONALLY, which changes `run`
  // and trips GradingResults.tsx's own reset effect, wiping postStatus/
  // postSummary before the instructor could read them. If 4 of 25 failed,
  // nobody ever saw it. Two independent fixes: (a) confirm like every other
  // bulk post (postAll's default is already `confirm = true` - there is no
  // other caller of postAll that needs `false`, so the parameter is simply
  // no longer passed here); (b) only advance when the outcome was clean -
  // nothing failed and nothing was silently skipped - so a failure keeps
  // GradingResults mounted on THIS row with its status still on screen
  // instead of being scrolled past invisibly.
  const handlePostAndNext = async () => {
    const outcome = await resultsHandle.current?.postAll();
    if (!outcome) return; // nothing attempted, or the confirm was declined
    if (outcome.failed > 0 || outcome.skipped > 0) return; // stay put - the result is still on screen
    advance(inSequence);
  };

  const toggleBulk = (key: string) => {
    setBulk((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const bulkMarkSeen = async () => {
    const targets = viewRows.filter((r) => bulk.has(rowKeyOf(r)));
    setBulk(new Set());
    for (const row of targets) await markSeen(row, true);
  };

  const startSequence = () => {
    const keys = viewRows.filter((r) => bulk.has(rowKeyOf(r))).map(rowKeyOf);
    if (keys.length === 0) return;
    setSequence(keys);
    setBulk(new Set());
    setSelectedKey(keys[0]);
    const firstRow = rows.find((r) => rowKeyOf(r) === keys[0]);
    if (firstRow) onAutoGrade(firstRow);
  };

  // Whether the current grading run belongs to the open item.
  const activeRun = gradingRowKey && gradingRowKey === selectedKey && !pending ? run : null;
  const isGradingSelected = pending && gradingRowKey === selectedKey;

  const renderDetail = (row: CanvasQueueItem) => {
    const badge = urgencyBadge(urgencyOf(row.dueAt));
    const isUnwatched = unwatched.has(row.courseId);
    return (
      <Box style={{ display: "grid", alignContent: "start", gridAutoFlow: "row", gap: "var(--space-4)" }}>
        <Box className={styles.lfDetailHead}>
          <Box className={styles.lfDetailTitleRow}>
            <Typography component="h2" variant="h5" className={styles.lfDetailTitle}>{row.title}</Typography>
            {badge && <Box component="span" className={`${styles.lfBadge} ${badge.cls}`}>{badge.label}</Box>}
            <Box component="span" className={`${styles.lfBadge} ${styles.lfBadgeKind}`}>{row.kind}</Box>
          </Box>
          <Typography component="p" variant="inherit" className={styles.lfDetailMeta}>
            {row.courseName} <Dot /> {row.dueAt ? `Due ${formatRelative(row.dueAt)}` : "No due date"} <Dot />{" "}
            {row.needsGradingCount} needs grading
          </Typography>
          <Box className={styles.lfDetailLinks}>
            <Link href={row.htmlUrl} target="_blank" rel="noopener noreferrer" className={styles.lfLink}>
              Open in Canvas
            </Link>
            <Link href={row.speedGraderUrl} target="_blank" rel="noopener noreferrer" className={styles.lfLink}>
              SpeedGrader
            </Link>
            <Button
              variant="text"
              size="small"
              onClick={() => markSeen(row, !seen.has(row.assignmentId))}
              sx={{ textTransform: "none", color: "inherit" }}
            >
              {seen.has(row.assignmentId) ? "Unmark seen" : "Mark seen"}
            </Button>
            <Button
              variant="text"
              size="small"
              onClick={() => setWatched(row.courseId, isUnwatched)}
              sx={{ textTransform: "none", color: "inherit" }}
            >
              {isUnwatched ? "Resume watching course" : "Stop watching course"}
            </Button>
          </Box>
        </Box>

        <AppDisclosure className={styles.generatedRubricCard} summary={<>Description &amp; rubric</>}>

          <Typography component="p" variant="inherit" className={styles.fileMetaLabel}>Description</Typography>
          <Box component="pre" className={styles.previewContent}>{row.description || "No description in Canvas."}</Box>
          <Typography component="p" variant="inherit" className={styles.fileMetaLabel} style={{ marginTop: "var(--space-3)" }}>
            Rubric
          </Typography>
          <Box component="pre" className={styles.previewContent}>{row.rubricText || "No rubric in Canvas."}</Box>
        </AppDisclosure>

        {isGradingSelected ? (
          <Box className={styles.loadingState} role="status" aria-live="polite">
            <LoadingSpinner />
            <Box>
              <Typography component="p" variant="inherit" className={styles.loadingTitle}>Grading {row.title}…</Typography>
              <Typography component="p" variant="inherit" className={styles.loadingText}>Using the {graderLabel}.</Typography>
            </Box>
          </Box>
        ) : activeRun && activeRun.results.length > 0 ? (
          <>
            <RubricProvenance run={activeRun} />
            <GradingResults
              ref={resultsHandle}
              run={activeRun}
              canvasUrl={canvasUrl}
              // A36: shares GradingTab.tsx's classic-flow "canvas" edits
              // surface - see that call site's own comment. This panel and
              // that one are mutually exclusive in the UI and intentionally
              // share GradingTab's canvasUrl state, so sharing the edits
              // surface too is not a new collision.
              editsSurface="canvas"
              // A16-1 (docs/a16-scope.md section 4.3): row.title is already
              // in scope at this mount and is rendered as the assignment
              // name elsewhere on this same detail pane (":376"/":424").
              assignmentName={row.title}
              copiedKey={copiedKey}
              onCopy={onCopy}
              onOpenPreview={onOpenPreview}
              onPosted={onPosted}
            />
            <Box className={styles.lfFooter}>
              <Button variant="contained" size="small" onClick={handlePostAndNext} sx={{ textTransform: "none" }}>
                Post &amp; next
              </Button>
              <Button variant="outlined" size="small" onClick={() => advance(inSequence)} sx={{ textTransform: "none" }}>
                {inSequence ? "Skip to next" : "Next item"}
              </Button>
              {inSequence && (
                <Box component="span" className={styles.lfSeq}>
                  Sequence: {(sequence?.indexOf(selectedKey ?? "") ?? 0) + 1} of {sequence?.length}
                </Box>
              )}
            </Box>
          </>
        ) : activeRun && activeRun.results.length === 0 ? (
          <Box style={{ display: "grid", alignContent: "start", gridAutoFlow: "row", gap: "var(--space-3)", alignItems: "flex-start" }}>
            <Typography component="p" variant="inherit" className={styles.emptyState} style={{ margin: 0 }}>
              No submissions were found to grade for this item.
            </Typography>
            <Button variant="outlined" size="small" onClick={() => advance(inSequence)} sx={{ textTransform: "none" }}>
              {inSequence ? "Skip to next" : "Next item"}
            </Button>
          </Box>
        ) : (
          <Box style={{ display: "grid", alignContent: "start", gridAutoFlow: "row", gap: "var(--space-2)", alignItems: "flex-start" }}>
            <Button variant="contained" size="small" onClick={() => onAutoGrade(row)} disabled={pending} sx={{ textTransform: "none" }}>
              {isGradingSelected ? "Grading…" : "Auto Grade"}
            </Button>
            <Typography component="p" variant="inherit" className={styles.fieldHint} style={{ margin: 0 }}>
              Runs the {graderLabel} on every submission, then shows the editable results here to post back
              to Canvas.
            </Typography>
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Box className={styles.form}>
      {active && (
        <Box className={styles.lfLayout}>
          {/* Queue rail */}
          <Box className={styles.lfRail}>
            <Box className={styles.lfRailHeader}>
              <Typography component="h2" variant="h5">Needs grading</Typography>
              <Box className={styles.lfRailHeaderActions}>
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={autoRefresh}
                      onChange={toggleAutoRefresh}
                    />
                  }
                  label="Auto-refresh"
                />
                <Button
                  variant="outlined"
                  size="small"
                  onClick={() => {
                    void loadQueue(active);
                    refreshCounts();
                  }}
                  loading={queueState.status === "loading"}
                  loadingPosition="start"
                  disabled={queueState.status === "loading"}
                  sx={{ textTransform: "none" }}
                >
                  {queueState.status === "loading" ? "Refreshing…" : "Refresh"}
                </Button>
              </Box>
            </Box>

            {queueState.status === "idle" && rows.length > 0 && (
              <Typography component="p" variant="inherit" className={styles.lfSummary}>
                <Box component="span">
                  <b>{summary.total}</b> to grade
                </Box>
                <Dot />
                <Box component="span">
                  <b>{summary.courses}</b> course{summary.courses === 1 ? "" : "s"}
                </Box>
                {summary.overdue > 0 && (
                  <>
                    <Dot />
                    <Box component="span" className={styles.lfSummaryOverdue}>{summary.overdue} overdue</Box>
                  </>
                )}
                {updatedAt && (
                  <>
                    <Dot />
                    <Box component="span">updated {formatRelative(updatedAt)}</Box>
                  </>
                )}
              </Typography>
            )}

            {rows.length > 0 && (
              <>
                <TextField
                  size="small"
                  placeholder="Search assignment or course"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  fullWidth
                  sx={{ mb: 1.5 }}
                />
                <Box className={styles.lfChips}>
                  <Chip
                    active={urgencyFilter === "all" && kindFilter === "all"}
                    onClick={() => {
                      setUrgencyFilter("all");
                      setKindFilter("all");
                    }}
                  >
                    All
                  </Chip>
                  <Chip active={urgencyFilter === "overdue"} onClick={() => setUrgencyFilter(urgencyFilter === "overdue" ? "all" : "overdue")}>
                    Overdue
                  </Chip>
                  <Chip active={urgencyFilter === "soon"} onClick={() => setUrgencyFilter(urgencyFilter === "soon" ? "all" : "soon")}>
                    Due soon
                  </Chip>
                  <Chip active={kindFilter === "assignment"} onClick={() => setKindFilter(kindFilter === "assignment" ? "all" : "assignment")}>
                    Assignments
                  </Chip>
                  <Chip active={kindFilter === "discussion"} onClick={() => setKindFilter(kindFilter === "discussion" ? "all" : "discussion")}>
                    Discussions
                  </Chip>
                  <TextField
                    select
                    size="small"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as QueueSort)}
                    aria-label="Sort"
                    sx={{ minWidth: 160 }}
                  >
                    <MenuItem value="due">Sort: due soonest</MenuItem>
                    <MenuItem value="count">Sort: most needing grading</MenuItem>
                    <MenuItem value="course">Sort: course</MenuItem>
                  </TextField>
                  {hiddenCount > 0 && (
                    <Chip active={showHidden} onClick={() => setShowHidden((v) => !v)}>
                      Hidden ({hiddenCount})
                    </Chip>
                  )}
                </Box>
              </>
            )}

            {bulk.size > 0 && (
              <Box className={styles.lfBulkBar}>
                <Box component="span" className={styles.lfBulkCount}>{bulk.size} selected</Box>
                <Button variant="contained" size="small" onClick={startSequence} disabled={pending} sx={{ textTransform: "none" }}>
                  Grade in sequence
                </Button>
                <Button variant="outlined" size="small" onClick={() => void bulkMarkSeen()} sx={{ textTransform: "none" }}>
                  Mark seen
                </Button>
                <Button variant="outlined" size="small" onClick={() => setBulk(new Set())} sx={{ textTransform: "none" }}>
                  Clear
                </Button>
              </Box>
            )}

            {queueState.status === "loading" && (
              <Box className={styles.lfRailLoading} role="status" aria-live="polite">
                <LoadingSpinner />
                <Box component="span">Loading {active}…</Box>
              </Box>
            )}
            {queueState.status === "error" && <Typography component="p" variant="inherit" className={styles.lfRailError}>{queueState.message}</Typography>}
            {queueErrors.map((e) => (
              <Box key={e.acronym}>
                <Typography component="p" variant="inherit" className={styles.lfRailError}>
                  {e.acronym}: {e.error}
                </Typography>
                {isCanvasCredentialRequiredError(e.error) && (
                  <Typography component="p" variant="inherit" className={styles.lfRailError}>
                    <Link href={CANVAS_CREDENTIAL_CTA_HREF} className={styles.lfLink}>
                      {CANVAS_CREDENTIAL_CTA_LABEL}
                    </Link>
                  </Typography>
                )}
              </Box>
            ))}
            {queueState.status === "idle" && rows.length === 0 && (
              <Typography component="p" variant="inherit" className={styles.lfRailEmpty}>Nothing is waiting to be graded right now.</Typography>
            )}
            {queueState.status === "idle" && rows.length > 0 && viewRows.length === 0 && (
              <Typography component="p" variant="inherit" className={styles.lfRailEmpty}>No items match your search or filters.</Typography>
            )}

            {viewRows.length > 0 && (
              <Box className={styles.lfCardList}>
                {viewRows.map((row) => {
                  const key = rowKeyOf(row);
                  const badge = urgencyBadge(urgencyOf(row.dueAt));
                  const selected = key === selectedKey;
                  const isRowGrading = pending && gradingRowKey === key;
                  return (
                    <Box
                      key={key}
                      role="button"
                      tabIndex={0}
                      onClick={() => selectRow(key)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          selectRow(key);
                        }
                      }}
                      className={`${styles.lfCard}${selected ? ` ${styles.lfCardSelected}` : ""}`}
                    >
                      <Checkbox
                        size="small"
                        checked={bulk.has(key)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleBulk(key)}
                        aria-label={`Select ${row.title}`}
                      />
                      <Box className={styles.lfCardBody}>
                        <Box className={styles.lfCardTitleRow}>
                          <Box component="span" className={styles.lfCardTitle}>{row.title}</Box>
                          {badge && <Box component="span" className={`${styles.lfBadge} ${badge.cls}`}>{badge.label}</Box>}
                        </Box>
                        <Box className={styles.lfCardMeta}>
                          <Box component="span">{row.courseName}</Box>
                          <Dot />
                          <Box component="span">{row.kind}</Box>
                          <Dot />
                          <Box component="span">{row.dueAt ? formatRelative(row.dueAt) : "no due date"}</Box>
                          <Dot />
                          <Box component="span">{row.needsGradingCount} to grade</Box>
                        </Box>
                      </Box>
                      <Button
                        variant="contained"
                        size="small"
                        onClick={(e) => {
                          e.stopPropagation();
                          selectRow(key);
                          onAutoGrade(row);
                        }}
                        disabled={pending}
                        sx={{ textTransform: "none" }}
                      >
                        {isRowGrading ? "Grading…" : "Grade"}
                      </Button>
                    </Box>
                  );
                })}
              </Box>
            )}
          </Box>

          {/* Detail / grading pane */}
          <Box>
            {selectedRow ? (
              <Box className={styles.lfDetail}>{renderDetail(selectedRow)}</Box>
            ) : selectedKey ? (
              <Box className={styles.lfDetail}>
                <Typography component="p" variant="inherit" className={styles.emptyState} style={{ margin: 0 }}>
                  This item is no longer in the queue. Pick another from the list.
                </Typography>
              </Box>
            ) : (
              <Box className={styles.lfDetailEmpty}>
                <EmptyQueueIcon />
                <Typography component="p" variant="inherit" style={{ margin: 0, fontWeight: 700, color: "var(--on-navy)" }}>Select an item to grade</Typography>
                <Typography component="p" variant="inherit" style={{ margin: 0, maxWidth: 320 }}>
                  Pick an assignment or discussion from the queue to review and grade it here.
                </Typography>
              </Box>
            )}
          </Box>
        </Box>
      )}
    </Box>
  );
}
