"use client";
import { Box, Button, FormLabel, Link, List, ListItem, MenuItem, TextField, Typography } from "@mui/material";

import { startTransition, useEffect, useRef, useState, type ChangeEvent, type RefObject } from "react";
import {
  fetchCanvasMetaAction,
  type GradeActionState,
  type TestGeminiState,
} from "../actions";
import type { PreviewFile } from "./FilePreviewModal";
import type { CanvasQueueItem } from "@/lib/canvas";
import GeneratedRubricCard from "./grading-results/GeneratedRubricCard";
import { useLlmProvider } from "@/lib/llm-provider";
import { useInstitutionCounts } from "./InstitutionCounts";
import { detectCanvasUrlKind } from "@/lib/canvas-url";
import { STUDENT_SUBMISSIONS_ACCEPT } from "./grading/studentSubmissionsAccept";
import { submitOnEnter } from "./ui/submitOnEnter";
import { preflightUploadFile } from "@/lib/grade/zip-upload-preflight";
import LiveFeedPanel from "./LiveFeedPanel";
import GradingResults from "./GradingResults";
import GithubGradingPanel from "./GithubGradingPanel";
import CartridgeDropPanel from "./CartridgeDropPanel";
import RubricProvenance from "./grading-results/RubricProvenance";
import { loadRubricMemory, saveRubricMemory, describeRubricOrigin } from "@/lib/grade/rubric-memory";
import { isCanvasCredentialRequiredError, CANVAS_CREDENTIAL_CTA_HREF, CANVAS_CREDENTIAL_CTA_LABEL } from "@/lib/canvas-credential-cta";
// A39 wave 4c (docs/a39-waves.md 8.4.3): every DECISION lives in this .ts
// hook; this file only wires startReview/submitWholeRun (step S5).
import { useIncrementalGradingRun } from "./grading/useIncrementalGradingRun";
// A39 incremental-fill W5 (docs/a39-fill-waves.md): the pure precedence,
// identity and copy leaf behind "one machine, one mount, one door" -
// GradingTab only wires these, every DECISION lives in incrementalRunPlan.ts.
import { selectDisplayRun, selectRunKey, isTerminal } from "./grading/incrementalRunPlan";
import { describeRunProgress, shouldShowEmptyState } from "./grading/runProgressCopy";
import { runResetKey } from "./grading-results/gradingResultsHelpers";
import GradingPictureField from "./grading/GradingPictureField";
import { useWholeRunDiagnostic } from "./grading/useWholeRunDiagnostic";
import ReplySectionInsertField from "./grading/ReplySectionInsertField";
import { useOneUploadRun } from "./grading/useOneUploadRun";
import OneUploadToggle from "./grading/OneUploadToggle";
import GradingCoursePicker from "./GradingCoursePicker";
import { describeCanvasRetrieval } from "./grading/canvasRetrieveMessage";
import styles from "../page.module.css";
import { AppInput } from "@/app/components/ui/AppFormField";

type GradingMode = "zip" | "canvas" | "livefeed" | "github";

// A39 wave 2: path A's own ta- key for rubric-memory.ts, scoped per
// uploaded file name ("upload:<name>") - never a single global slot. DECISION
// 9 (docs/owner-decisions-2026-09-23.md): ships with no exact-set canary;
// write one when a sixth ta- key lands in this directory, covering all of them.
const RUBRIC_MEMORY_STORAGE_KEY = "ta-grading-rubric-memory";
const ONE_UPLOAD_STORAGE_KEY = "ta-grading-one-upload";

type GradingTabProps = {
  formAction: (payload: FormData) => void;
  pending: boolean;
  state: GradeActionState;
  testState: TestGeminiState;
  copiedKey: string | null;
  onCopy: (key: string, value: string) => Promise<void>;
  /** `trigger` is the clicked opener element, forwarded to page.tsx
   * (this file has no call site of its own - see GradingResults.tsx). */
  onOpenPreview: (student: string, file: PreviewFile, trigger: HTMLElement) => void;
  /** Focus restoration (docs/modal-focus-restoration-acceptance-criteria.md,
   * wave R3 bug report finding 3): page.tsx's own fallback for
   * FilePreviewModal, nearer than `previewFallbackRef` (the whole-app tab
   * container) because it names GradingResults.tsx's `<section>` instead -
   * a container the Preview button's row can unmount out of, several
   * screens closer to where the click actually happened. Threaded through
   * the EXISTING `resultsRef`/`sectionRef` channel below (merged, not a
   * second ref pipeline) rather than inventing one: `resultsRef` already
   * reaches that section for the scroll-into-view effect, so this prop only
   * adds a second writer to the same callback ref. */
  resultsSectionFallbackRef?: RefObject<HTMLElement | null>;
};

export default function GradingTab({
  formAction,
  pending,
  state,
  testState,
  copiedKey,
  onCopy,
  onOpenPreview,
  resultsSectionFallbackRef,
}: GradingTabProps) {
  const [selectedProvider] = useLlmProvider();
  const { refresh: refreshCounts, totalNeedsGrading } = useInstitutionCounts();
  // Grade-in-context: which Live Feed row is being graded, a signal to refetch
  // the queue after posting, and a ref to scroll the results into view.
  const [gradingTarget, setGradingTarget] = useState<{
    title: string;
    courseName: string;
    key: string;
  } | null>(null);
  const [queueRefreshSignal, setQueueRefreshSignal] = useState(0);
  const resultsRef = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState<GradingMode>(() => {
    if (typeof window === "undefined") return "zip";
    const saved = localStorage.getItem("ta-grading-source");
    return saved === "canvas" || saved === "livefeed" || saved === "github" ? saved : "zip";
  });
  const [canvasUrl, setCanvasUrl] = useState("");
  const [canvasRetrieved, setCanvasRetrieved] = useState(false);
  const [assignmentInstructions, setAssignmentInstructions] = useState("");
  const [rubric, setRubric] = useState("");
  // A39 wave 2: the visible origin label for path A's rubric-memory restore
  // (docs/a39-architecture.md 6.3, "the field IS the receipt").
  const [rubricOrigin, setRubricOrigin] = useState<string | null>(null);
  // What THIS component last restored into the two fields, so a later
  // restore can tell "edited since" apart from "still what we put there"
  // (architecture 6.2.1).
  const lastRestoredRef = useRef<{ instructions: string; rubric: string } | null>(null);
  // The chosen upload's name - the save side of the "upload:<name>" scope
  // key the restore handler below uses.
  const [uploadFileName, setUploadFileName] = useState("");
  const [uploadRejection, setUploadRejection] = useState<string | null>(null);
  const oneUpload = useOneUploadRun({ provider: selectedProvider, modeStorageKey: ONE_UPLOAD_STORAGE_KEY, onReject: setUploadRejection });
  const oneUploadActive = source === "zip" && oneUpload.mode;

  const [canvasMeta, setCanvasMeta] = useState<{ status: "idle" | "loading" | "done" | "error"; message: string }>({ status: "idle", message: "" });

  const selectSource = (next: GradingMode) => {
    setSource(next);
    if (typeof window !== "undefined") localStorage.setItem("ta-grading-source", next);
  };

  const canvasUrlKind = detectCanvasUrlKind(canvasUrl);
  const graderLabel =
    selectedProvider === "other"
      ? "deterministic grader (against your CSV/JSON rubric)"
      : selectedProvider === "embedded"
        ? "embedded deterministic engine (rule-based checks, no AI; the rubric is used if present, otherwise generated from the instructions)"
        : "AI grader";

  // Retrieve the assignment/discussion description + rubric from Canvas and show
  // them as read-only fields. Triggered by the button below the URL.
  const handleRetrieveCanvas = async () => {
    const url = canvasUrl.trim();
    if (!url || !detectCanvasUrlKind(url)) {
      setCanvasMeta({ status: "error", message: "Enter a valid Canvas discussion or assignment URL first." });
      return;
    }
    setCanvasMeta({ status: "loading", message: "Retrieving details from Canvas…" });

    const result = await fetchCanvasMetaAction(url);
    if ("error" in result) {
      setCanvasMeta({ status: "error", message: result.error });
      return;
    }

    setAssignmentInstructions(result.description);
    setRubric(result.rubricText);
    setCanvasRetrieved(true);

    setCanvasMeta({ status: "done", message: describeCanvasRetrieval(result, selectedProvider) });
  };

  const run = state.run;

  // Session Diagnostic Log: times the whole-run grade (dispatch -> pending clears).
  const markWholeRunStart = useWholeRunDiagnostic(pending, state);
  // A39 wave 4c, step S5 (RULING 40); A39 incremental-fill W5 (architecture
  // 5.4): every whole-run dispatch now goes through beginWholeRun (the hook's
  // ONE door) before reaching here, so this is the file's only remaining
  // direct formAction( call site - A5's count is now exactly one.
  const submitWholeRun = (fd: FormData) => {
    startTransition(() => { markWholeRunStart(); formAction(fd); });
  };
  const {
    startReview,
    cancel: cancelIncrementalRun,
    beginWholeRun,
    phase,
    incrementalRunning,
    incrementalRun,
    runId,
    incrementalDone,
    incrementalTotal,
    incrementalError,
  } = useIncrementalGradingRun({ provider: selectedProvider, submitWholeRun });

  // A39 incremental-fill W5 (architecture 5.3): the ONE object the merged
  // mount renders, and the identity that distinguishes "a new run" from "the
  // same run, one row longer" (RULING 131).
  const oneUploadRun = oneUploadActive ? oneUpload.run : null;
  const displayRun = oneUploadRun ?? selectDisplayRun(phase, incrementalRun, run);
  const runKey = oneUploadRun ? oneUpload.runKey : selectRunKey(phase, runId);
  const progressLine = describeRunProgress(phase, incrementalDone, incrementalTotal);
  const terminalLine = isTerminal(phase) ? describeRunProgress(phase, incrementalDone, incrementalTotal) : null;

  // Live Feed "Auto Grade": grade a queue row through the very same pipeline as
  // the Single Assignment form. Set canvasUrl so a later "Post grades" targets
  // this assignment, then dispatch the grade action with the row's context.
  const handleAutoGrade = (row: CanvasQueueItem) => {
    setCanvasUrl(row.canvasUrl);
    const fd = new FormData();
    fd.set("canvasUrl", row.canvasUrl);
    fd.set("assignmentInstructions", row.description || row.title);
    fd.set("rubric", row.rubricText);
    fd.set("provider", selectedProvider);
    fd.set("institution", row.institution);
    startTransition(() => {
      setGradingTarget({ title: row.title, courseName: row.courseName, key: `${row.kind}-${row.id}` });
      // A39 incremental-fill W5 (architecture 5.4): the ONE door - every
      // whole-run dispatch goes through it, so a whole-run object can never
      // travel with a stale incremental runKey.
      beginWholeRun(fd);
    });
  };

  // Scroll the results into view when a new grading run arrives (so Auto Grade
  // from the tall queue lands you on the results instead of leaving you scrolled up).
  // A39 incremental-fill W5 (architecture 10, M6): the dependency is the run
  // IDENTITY, not the run reference - reusing RULING 131's own construction -
  // so this fires at most once per run rather than once per arrival.
  useEffect(() => {
    if (displayRun && resultsRef.current) {
      resultsRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    // The dependency is the run IDENTITY (F25), deliberately not `displayRun`
    // itself: that object changes on every arrival, and firing on each one
    // would scroll-jack the reader (architecture 10, M6).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runResetKey(runKey, displayRun), incrementalDone > 0]);

  const handleAssignmentInstructionsChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => setAssignmentInstructions(e.target.value);

  // A39 wave 2, path A (docs/a39-architecture.md 6.2.1): nothing is
  // restored until a file is chosen, scoped to that file's own name; an
  // edited field is left alone rather than overwritten.
  const handleUploadFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    // FIX-1 size pre-flight (CURRENT-transport guard: the file rides the Server
    // Action body). The bulk-zip Storage path will make this input
    // transport-aware: relax or branch on this one call, nothing depends on it.
    if (oneUploadActive) return oneUpload.pick(e.target, { assignmentInstructions, rubric });
    const chosen = e.target.files?.[0];
    if (chosen) {
      const preflight = preflightUploadFile(chosen, "The student submissions file");
      if (!preflight.ok) {
        e.target.value = "";
        setUploadFileName("");
        setUploadRejection(preflight.message);
        return;
      }
    }
    setUploadRejection(null);
    const name = e.target.files?.[0]?.name ?? "";
    setUploadFileName(name);
    if (!name) return;
    const loaded = loadRubricMemory(RUBRIC_MEMORY_STORAGE_KEY, `upload:${name}`);
    if (!loaded) return;
    const last = lastRestoredRef.current;
    const iOk = assignmentInstructions === "" || assignmentInstructions === last?.instructions;
    const rOk = rubric === "" || rubric === last?.rubric;
    const nextI = iOk ? loaded.entry.instructions ?? "" : assignmentInstructions;
    const nextR = rOk ? loaded.entry.rubric : rubric;
    if (iOk) setAssignmentInstructions(nextI);
    if (rOk) setRubric(nextR);
    if (iOk || rOk) {
      lastRestoredRef.current = { instructions: nextI, rubric: nextR };
      setRubricOrigin(describeRubricOrigin(loaded, `upload:${name}`));
    }
  };

  const showContextFields = source === "zip" || canvasRetrieved;

  return (
    <Box className={styles.form}>
      <Box className={styles.field}>
        <FormLabel htmlFor="grade-source">Grade from</FormLabel>
        <TextField
          select
          size="small"
          id="grade-source"
          value={source}
          onChange={(e) => selectSource(e.target.value as GradingMode)}
          sx={{ minWidth: 160 }}
        >
          <MenuItem value="zip">Upload ZIP</MenuItem>
          <MenuItem value="canvas">Single Assignment</MenuItem>
          <MenuItem value="livefeed">Live Feed{totalNeedsGrading > 0 ? ` (${totalNeedsGrading})` : ""}</MenuItem>
          <MenuItem value="github">GitHub Repo</MenuItem>
        </TextField>
      </Box>

      {source !== "livefeed" && pending && (
        <Box className={styles.loadingState} role="status" aria-live="polite">
          <Box component="span" className={styles.spinner} aria-hidden="true" />
          <Box>
            <Typography component="p" variant="inherit" className={styles.loadingTitle}>Grading In Progress</Typography>
            <Typography component="p" variant="inherit" className={styles.loadingText}>
              {selectedProvider === "gemini"
                ? "Reviewing submissions now. This can take a moment for larger archives."
                : "Running the grading checks now. This usually only takes a moment."}
            </Typography>
          </Box>
        </Box>
      )}

      {(uploadRejection || state.error || incrementalError) && (
        <Typography component="p" variant="inherit" role="alert" className={styles.error}>
          {uploadRejection || state.error || incrementalError}
        </Typography>
      )}

      {isCanvasCredentialRequiredError(state.error) && (
        <Typography component="p" variant="inherit" className={styles.fieldHint}>
          <Link href={CANVAS_CREDENTIAL_CTA_HREF} className={styles.lfLink}>
            {CANVAS_CREDENTIAL_CTA_LABEL}
          </Link>
        </Typography>
      )}

      {source === "github" ? (
        <GithubGradingPanel />
      ) : source === "livefeed" ? (
        <LiveFeedPanel
          provider={selectedProvider}
          pending={pending}
          run={run}
          gradingRowKey={gradingTarget?.key ?? null}
          refreshSignal={queueRefreshSignal}
          canvasUrl={canvasUrl}
          copiedKey={copiedKey}
          onCopy={onCopy}
          onOpenPreview={onOpenPreview}
          onAutoGrade={handleAutoGrade}
          onPosted={() => {
            refreshCounts();
            setQueueRefreshSignal((n) => n + 1);
          }}
        />
      ) : (
      <Box component="form"
        className={styles.form}
        onSubmit={(event) => {
          // A39 wave 4c, step S5: action={formAction} deleted (W4-9b);
          // startReview decides whole-run vs incremental itself.
          event.preventDefault();
          if (oneUploadActive) return; // N15a: graded per pick, no whole run
          // A39 wave 2: save under the same scope the restore handler reads.
          if (source === "zip" && uploadFileName) {
            saveRubricMemory(RUBRIC_MEMORY_STORAGE_KEY, `upload:${uploadFileName}`, {
              rubric,
              instructions: assignmentInstructions,
            });
          }
          void startReview(new FormData(event.currentTarget));
        }}
      >
        <input type="hidden" name="provider" value={selectedProvider} />
        {source === "zip" ? (
          <Box className={styles.field}>
            <FormLabel htmlFor="student-submissions">Student Submissions</FormLabel>
            <Box className={styles.fileField}>
              <AppInput
                id="student-submissions"
                name="studentSubmissions"
                type="file"
                accept={STUDENT_SUBMISSIONS_ACCEPT}
                onChange={handleUploadFileChange}
              />
              <Typography component="p" variant="inherit">Upload a zip archive of student submissions, or a single student&apos;s file (a document, text file, or image) to grade it on its own.</Typography>
              <OneUploadToggle checked={oneUpload.mode} onToggle={oneUpload.setMode} statusText={oneUpload.statusLine} active={oneUploadActive} label={oneUpload.label} onLabelChange={oneUpload.setLabel} />
              <GradingCoursePicker />
            </Box>
          </Box>
        ) : (
          <Box className={styles.field}>
            <FormLabel htmlFor="canvas-url">Canvas URL</FormLabel>
            <TextField
              size="small"
              fullWidth
              id="canvas-url"
              name="canvasUrl"
              type="url"
              required
              placeholder="Paste a discussion or assignment link (…/discussion_topics/… or …/assignments/…)"
              value={canvasUrl}
              onChange={(e) => {
                setCanvasUrl(e.target.value);
                setCanvasRetrieved(false);
                setCanvasMeta({ status: "idle", message: "" });
              }}
              onKeyDown={submitOnEnter(handleRetrieveCanvas)}
            />
            <Button
              variant="outlined"
              size="small"
              onClick={handleRetrieveCanvas}
              disabled={canvasMeta.status === "loading" || !canvasUrlKind}
              sx={{ alignSelf: "flex-start" }}
            >
              {canvasMeta.status === "loading" ? "Retrieving…" : "Retrieve from Canvas"}
            </Button>
            <Typography component="p" variant="inherit" className={styles.fieldHint}>
              {canvasUrlKind === "discussion"
                ? `Detected: discussion board. Each student's posts and replies are pulled via the Canvas API and graded with the ${graderLabel}.`
                : canvasUrlKind === "assignment"
                  ? `Detected: assignment. Each student's submission text and uploaded files are pulled via the Canvas API and graded with the ${graderLabel}.`
                  : canvasUrl.trim()
                    ? "Unrecognized Canvas URL. Expecting a link like …/courses/123/discussion_topics/456 or …/courses/123/assignments/456."
                    : `Paste a Canvas discussion or assignment link, then retrieve it. The type is detected automatically and graded with the ${graderLabel}.`}
            </Typography>
            {canvasMeta.status !== "idle" && (
              <Typography component="p" variant="inherit"
                className={styles.fieldHint}
                style={{ color: canvasMeta.status === "error" ? "var(--danger)" : undefined }}
              >
                {canvasMeta.message}
              </Typography>
            )}
          </Box>
        )}

        {showContextFields && (
          <>
            <Box className={styles.field}>
              <FormLabel htmlFor="assignment-instructions">Assignment Instructions</FormLabel>
              <TextField
                multiline
                minRows={10}
                maxRows={20}
                fullWidth
                id="assignment-instructions"
                name="assignmentInstructions"
                slotProps={{ input: { readOnly: source === "canvas" } }}
                value={assignmentInstructions}
                onChange={handleAssignmentInstructionsChange}
                placeholder="Paste the assignment brief, requirements, and any special directions."
              />
              {source === "zip" && (<GradingPictureField kind="assignment description" provider={selectedProvider} onExtracted={setAssignmentInstructions} />)}
            </Box>

            {(source === "zip" || rubric.trim()) && (
              <Box className={styles.field}>
                <FormLabel htmlFor="rubric">Rubric</FormLabel>
                <TextField
                  multiline
                  minRows={10}
                  maxRows={20}
                  fullWidth
                  id="rubric"
                  name="rubric"
                  slotProps={{ input: { readOnly: source === "canvas" } }}
                  value={rubric}
                  onChange={(e) => setRubric(e.target.value)}
                  placeholder="Paste the grading rubric, expectations, and scoring guidance."
                />
                <ReplySectionInsertField rubric={rubric} onChange={setRubric} />
                {source === "zip" && (<GradingPictureField kind="rubric" provider={selectedProvider} onExtracted={setRubric} />)}
                {rubricOrigin && source === "zip" && (
                  <Typography component="p" variant="inherit" className={styles.fieldHint}>{rubricOrigin}</Typography>
                )}
              </Box>
            )}
          </>
        )}

        {selectedProvider === "other" && (
          <Box className={styles.field}>
            <FormLabel htmlFor="rubric-file">Rubric file (CSV/JSON)</FormLabel>
            <AppInput
              id="rubric-file"
              name="rubricFile"
              type="file"
              accept=".csv,.json,application/json,text/csv"
            />
            <Typography component="p" variant="inherit">
              Upload a check-based rubric for the deterministic grader (for example the
              rubric.csv produced by Course materials), or paste one in the Rubric box above.
            </Typography>
          </Box>
        )}

        <Button
          variant="contained"
          size="small"
          type="submit"
          disabled={pending || incrementalRunning || oneUploadActive || (source === "canvas" && !canvasRetrieved)}
        >
          {pending || incrementalRunning ? (
            <>
              <Box component="span" className={styles.btnSpinner} aria-hidden="true" />
              Grading…
            </>
          ) : (
            "Start Review"
          )}
        </Button>
      </Box>
      )}

      {/* W4-8: before the results table; a sibling of the `pending &&` span
          above (A6 requires no `||` there). */}
      {source !== "livefeed" && incrementalRunning && (
        <Box className={styles.loadingState} role="status" aria-live="polite">
          <Box component="span" className={styles.spinner} aria-hidden="true" />
          <Typography component="p" variant="inherit" className={styles.loadingTitle}>{progressLine}</Typography>
          <Button variant="outlined" size="small" onClick={cancelIncrementalRun} disabled={phase === "stopping"}>Stop grading</Button>
        </Box>
      )}

      {/* A39 incremental-fill W5 (architecture 7.2, F13): the terminal
          "stopped" sentence's OWN region, a sibling of the region above -
          gated on the SENTENCE EXISTING, never on a row existing, so it
          survives after the pool ends even when zero rows ever arrived. */}
      {source !== "livefeed" && terminalLine && (
        <Typography component="p" variant="inherit" className={styles.emptyState} role="status" aria-live="polite">{terminalLine}</Typography>
      )}

      {testState.result && (
        <Typography component="p" variant="inherit" style={{ marginTop: "var(--space-2)", color: "var(--success-ink)" }}>Gemini responded: {testState.result}</Typography>
      )}
      {testState.error && (
        <Typography component="p" variant="inherit" style={{ marginTop: "var(--space-2)", color: "var(--danger)" }}>Gemini error: {testState.error}</Typography>
      )}

      {/* F12 (docs/a39-fill-waves.md W5): total over all six phases - false
          while a run is in progress or just stopped (that state has its own
          sentence above), true only for idle/complete with a zero-result
          non-null run. */}
      {source !== "livefeed" && shouldShowEmptyState(phase, displayRun) && (
        <Typography component="p" variant="inherit" className={styles.emptyState}>
          {source === "zip"
            ? "No supported submission files were found in the zip archive."
            : "Nothing left to grade here. Every submission has already been graded, or no one has submitted yet."}
        </Typography>
      )}

      {/* A39 incremental-fill W5 (architecture 10): extracted to
          GeneratedRubricCard.tsx - see that file's own header for why. */}
      {state.generatedRubric && <GeneratedRubricCard generatedRubric={state.generatedRubric} />}

      {state.warnings && state.warnings.length > 0 && (
        <Box component="section" className={styles.checklistCard}>
          <Typography component="h2" variant="h5">Grading Notes</Typography>
          <List component="ul" disablePadding sx={{ listStyle: "revert" }}>
            {state.warnings.map((item, index) => (
              <ListItem disablePadding sx={{ display: "list-item" }} key={`grading-warning-${index + 1}`}>{item}</ListItem>
            ))}
          </List>
        </Box>
      )}

      {/* A39 incremental-fill W5 (owner-walk item 6): RubricProvenance is NOT
          wired to the incremental route by this fill - that remains an
          owner-walk claim (docs/a39-incremental-fill-architecture.md section
          12, item 6). Gated on `phase === "idle"` so its behaviour for the
          whole-run path is unchanged. */}
      {source !== "livefeed" && phase === "idle" && run && run.results.length > 0 && (
        <RubricProvenance run={run} />
      )}

      {/* A39 incremental-fill W5 (architecture 2, 5.2, 5.5): ONE mount for
          BOTH routes - the merged run and its identity key (RULING 131),
          selected by selectDisplayRun/selectRunKey. Two tables inside one
          GradingTab are unrepresentable by construction; F6b's guard text
          below must stay conjunctive with `source !== "livefeed"` and carry
          no `||` and no `<` comparison. */}
      {source !== "livefeed" && displayRun && displayRun.results.length > 0 && (
        <GradingResults
          run={displayRun}
          runKey={runKey}
          canvasUrl={canvasUrl}
          // A36: this mount and LiveFeedPanel.tsx's own GradingResults mount
          // intentionally share GradingTab's `canvasUrl` state and are
          // mutually exclusive in the UI (`source !== "livefeed"` above), so
          // they share one edits-storage surface ("canvas") - distinct from
          // GithubGradingPanel.tsx's "github", which otherwise collided with
          // this one whenever canvasUrl was empty (see gradingResultsEditsKey
          // in gradingResultsHelpers.ts).
          editsSurface="canvas"
          // A16-1 (docs/a16-scope.md section 4.3): no assignment name source
          // of truth exists on this classic zip/canvas path - GradingTabProps
          // carries none, and gradingTarget is livefeed-only (gated out by
          // `source !== "livefeed"` above). One named hole, not a blanket
          // default: the trends panel's per-assignment copy degrades to
          // "this assignment" (class-trends-draft.ts) rather than reading a
          // wrong name.
          assignmentName=""
          copiedKey={copiedKey}
          onCopy={onCopy}
          onOpenPreview={onOpenPreview}
          onPosted={() => {
            refreshCounts();
            setQueueRefreshSignal((n) => n + 1);
          }}
          // Merged ref (REGRESSION.md entry 287 check 6's pattern): this
          // section already backs the scroll-into-view effect above via
          // resultsRef, and now also backs page.tsx's FilePreviewModal
          // fallback via resultsSectionFallbackRef - one DOM node, two
          // independent readers, no second ref pipeline.
          sectionRef={(el) => {
            resultsRef.current = el;
            if (resultsSectionFallbackRef) resultsSectionFallbackRef.current = el;
          }}
          banner={
            gradingTarget ? (
              <Box className={styles.gradingBanner}>
                Grading <strong>{gradingTarget.title}</strong>
                {gradingTarget.courseName ? ` — ${gradingTarget.courseName}` : ""}
              </Box>
            ) : undefined
          }
        />
      )}

      <CartridgeDropPanel />
    </Box>
  );
}
