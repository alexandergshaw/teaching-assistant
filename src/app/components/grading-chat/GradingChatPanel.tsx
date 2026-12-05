"use client";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import FormLabel from "@mui/material/FormLabel";
import type { ReviewedPastedDiscussion } from "@/lib/grade/reviewed-pasted-discussion";

// GRADING-CHAT wave 1 (docs/grading-chat-waves.md section 4a, N4a). The new
// sixth Grading sub-tab: instructions + rubric set once (AC-17), then a
// continuous stream of submissions each independently kicks off a grading
// effort that appends a row to a growing results table (AC-5/AC-6/AC-7).
//
// Layout order (docs/grading-chat-ux.md section 2): Instructions -> Rubric ->
// Results table -> Composer - the composer anchored at the point new turns
// enter, the results table growing above it, never replacing it
// (append-vs-reset is the surface's whole leverage over a plain chat).
//
// Mounted as an always-rendered, display-toggled top-level sibling of
// RecordingTab in page.tsx (P2) - this component itself does not know or care
// about visibility; the wrapper's display:none/undefined toggle is what
// preserves the in-flight run across navigation (architecture section 7).
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { fetchCanvasMetaAction } from "../../actions/grading";
import TextField from "@mui/material/TextField";
import Button from "@mui/material/Button";
import { Alert, Accordion, AccordionSummary, AccordionDetails, Table, TableHead, TableBody, TableRow, TableCell } from "@mui/material";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import GradingResults from "../GradingResults";
import TabHeader from "../TabHeader";
import RubricProvenance from "../grading-results/RubricProvenance";
import GeneratedRubricCard from "../grading-results/GeneratedRubricCard";
import SubmissionClassificationBadge from "../grading/SubmissionClassificationBadge";
import { ChatComposer } from "./ChatComposer";
import { oversizedReviewCandidate, singleStudentOversizedRefusal } from "./oversizedReviewCandidate";
import { createSingleProjectEnvelope } from "./single-project-envelope";
import { createArchiveReviewQueue } from "./archiveReviewQueue";
import { createSingleZipBrowserAuthority } from "@/lib/grade/single-zip-browser-authority";
import { prepareNotebookGrade } from "./prepareNotebookGrade";
import { NotebookRecovery } from "./NotebookRecovery";
import type { PerStudentEvidence } from "./partialEvidence";
import type { ExpectedOwnerSession } from "@/lib/grade/owner-session-binding";
import { boundZipStorage } from "@/lib/grade/bound-zip-storage";
import { LargeZipRecovery } from "./LargeZipRecovery";
import { PartialHandoffNotice, usePartialHandoffRecords } from "./PartialHandoffNotice";
import { createPartialHandoffHandler } from "./partialHandoff";
import { createDirectFileIntake, type DirectFileOutcome } from "./chatDirectFileIntake";
import type { ConfirmedRoleSetup } from "./chatFileRoles";
import { LENGTH_DEDUCTION_THRESHOLD_WORDS_DEFAULT, LENGTH_DEDUCTION_THRESHOLD_WORDS_MAX } from "@/lib/grade/length-deduction-policy";
import { LENGTH_THRESHOLD_ERROR, parseLengthDeductionThreshold, recordLengthDeductionThresholdChange } from "./chatLengthDeduction";
import { RecordingSplitConfirm } from "./RecordingSplitConfirm";
import { useContinuousGradingRun, type ItemDiagnostic, type SubmitOutcome } from "./useContinuousGradingRun";
import { buildLedgerView } from "./ingestLedger";
import { LedgerNotice } from "./LedgerNotice";
import { resetIntake } from "./intakeFence";
import { describeRunStatus, type RunStatus } from "./runStatus";
import SegmentedToggle from "../ui/SegmentedToggle";
import { visuallyHidden } from "../ui/visuallyHidden";
import {
  coerceFeedbackWordTarget,
  FEEDBACK_WORD_TARGET_MAX,
  FEEDBACK_WORD_TARGET_MIN,
  type GradeHarshness,
} from "@/lib/grade/types";
import { resolveSetupFill, type ResolveSetupFillResult } from "./chatSetupFill";
import { applyOverride, computeOverrideOffer, countOverriddenFields, type OverrideDecision } from "./chatOverrideOffer";
import { recordGradingDiagnosticEntry } from "../grading/gradingDiagnosticLog";
import { submitFilesSequentially } from "./chatFileBatch"; import { zipUploadFallback } from "./zipUploadFallback";
import { useZipDuplicateReview } from "./useZipDuplicateReview";
import { pastedSubmissionUrl } from "@/lib/grade/pasted-submission-url";
import { chatEditScope, newChatEditInstance } from "./chatEditScope";
import { ChatEditRecovery } from "./ChatEditRecovery";
import type { CompositePartInput } from "./chatSubmissionIntake";
import { deriveChatScope, describeChatSetupOrigin, loadChatSetupMemory, saveChatSetupMemory } from "./chatSetupMemory";
import type { PreviewFile } from "../FilePreviewModal";
import { chatSeamNowMs, classifyChatSeamFailure, recordChatSeamSettled } from "./chatSeamDiagnostic";
import { preflightUploadFile } from "@/lib/grade/zip-upload-preflight";
import {
  chooseSingleFileTransport,
  chooseZipTransport, GRADING_ZIP_STORAGE_INGEST_ENABLED,
  deleteGradingZipBestEffort,
  isZipFileName,
  uploadGradingZip,
} from "@/lib/grade/grading-zip-transport";
import { submitStoragedFile } from "./singleFileClient";
import { recordIntakeGate, safeIntake } from "./chatIntakeDiagnostic";
import { useSupabase } from "@/context/SupabaseProvider";
import { VIDEO_GRADING_ENABLED } from "@/lib/grade/constants";
import { submitLooseVideo } from "./videoClient";
import styles from "../../page.module.css";
import chatStyles from "./grading-chat.module.css";
import controls from "../recording/RecordingControls.module.css";
import { LoadingSpinner } from "@/app/components/ui/AppLoading";

// RG-CLEANUP: the two older global slots (ta-grading-chat-instructions and
// ta-grading-chat-rubric) are FROZEN pre-upgrade values and are no longer read
// at all: seeding the fields from them surfaced a stale value that reflects
// nothing. The setup fields start blank; the Canvas-scoped chat memory
// (chatSetupMemory.ts, restored inside ensureSession) is the only persistence.

// Grading harshness (docs/grading-chat-controls-scope.md item 3): persisted as
// a UI preference, captured once at beginSession and frozen for the session.
const HARSHNESS_STORAGE_KEY = "ta-grading-chat-harshness";
// Keys for the shared copiedKey slot owned by page.tsx; not storage keys.
const COPY_KEY_INSTRUCTIONS = "chat-setup-instructions";
const COPY_KEY_RUBRIC = "chat-setup-rubric";
const COPY_KEY_DIAGNOSTICS = "chat-run-diagnostics";

function loadHarshness(): GradeHarshness {
  try {
    const stored = localStorage.getItem(HARSHNESS_STORAGE_KEY);
    if (stored === "lenient" || stored === "strict" || stored === "balanced") return stored;
  } catch {
    // Private window / blocked storage: degrade to the default.
  }
  return "balanced";
}

function persistHarshness(level: GradeHarshness) {
  try {
    localStorage.setItem(HARSHNESS_STORAGE_KEY, level);
  } catch {
    // ignore
  }
}

// Feedback word-count target (docs/feedback-length-control-scope.md): the raw
// field text is persisted, and coerced to a number only at the beginSession seam.
const FEEDBACK_LENGTH_STORAGE_KEY = "ta-grading-chat-feedback-length";

function loadFeedbackLength(): string {
  try {
    return localStorage.getItem(FEEDBACK_LENGTH_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function persistFeedbackLength(text: string) {
  try {
    localStorage.setItem(FEEDBACK_LENGTH_STORAGE_KEY, text);
  } catch {
    // ignore
  }
}

// File-name deduction (docs/grading-chat-deduction-controls-scope.md PART A):
// default ON; only an explicit stored "false" turns it off.
const APPLY_NAMING_DEDUCTION_STORAGE_KEY = "ta-grading-chat-apply-naming-deduction";

function loadApplyNamingDeduction(): boolean {
  try {
    return localStorage.getItem(APPLY_NAMING_DEDUCTION_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

function persistApplyNamingDeduction(on: boolean) {
  try {
    localStorage.setItem(APPLY_NAMING_DEDUCTION_STORAGE_KEY, on ? "true" : "false");
  } catch {
    // ignore
  }
}

// Length deduction (docs/grading-chat-deduction-controls-scope.md PART B):
// default OFF; only an explicit stored "true" turns it on.
const APPLY_LENGTH_DEDUCTION_STORAGE_KEY = "ta-grading-chat-apply-length-deduction";

function loadApplyLengthDeduction(): boolean {
  try {
    return localStorage.getItem(APPLY_LENGTH_DEDUCTION_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function persistApplyLengthDeduction(on: boolean) {
  try {
    localStorage.setItem(APPLY_LENGTH_DEDUCTION_STORAGE_KEY, on ? "true" : "false");
  } catch {
    // ignore
  }
}

export interface GradingChatPanelProps {
  readonly copiedKey: string | null;
  readonly onCopy: (key: string, value: string) => Promise<void>;
  readonly onOpenPreview: (student: string, file: PreviewFile, trigger: HTMLElement) => void;
}

// WD run-diagnostics panel. Reads the hook's `diagnostics` view model. The copied
// text uses rowLabel ("Row N"), never the student label (the label is page-only).
const diagVal = (d: ItemDiagnostic, key: string): string => String(d.detail[key] ?? "-");
const diagSec = (d: ItemDiagnostic, key: string): string => (typeof d.detail[key] === "number" ? ((d.detail[key] as number) / 1000).toFixed(1) : "-");
function summarizeDiagnostics(items: readonly ItemDiagnostic[]): string {
  const graded = items.filter((d) => d.outcome === "graded").length;
  const secs = items.map((d) => d.detail.serverMs).filter((v): v is number => typeof v === "number");
  const avg = secs.length > 0 ? ((secs.reduce((a, b) => a + b, 0) / secs.length) / 1000).toFixed(1) : "-";
  return `Run diagnostics - ${graded} graded, ${items.length - graded} needs-retry, avg ${avg}s`;
}
function formatDiagnosticsText(items: readonly ItemDiagnostic[]): string {
  return items
    .map((d) => `${d.rowLabel}: ${d.outcome}, model ${diagVal(d, "model")}, server ${diagSec(d, "serverMs")}s, model ${diagSec(d, "modelMs")}s, tokens ${diagVal(d, "promptTokens")}/${diagVal(d, "outputTokens")}, finish ${diagVal(d, "finishReason")}, failure ${diagVal(d, "failure")}, areas ${diagVal(d, "areas")}/${diagVal(d, "areasExpected")}, praise ${diagVal(d, "hasPraise")}, advice ${diagVal(d, "hasAdvice")}, truncated ${diagVal(d, "truncated")}, link ${diagVal(d, "link")}, code ${diagVal(d, "code")}, files ${diagVal(d, "files")}, video ${diagVal(d, "video")}`)
    .join(String.fromCharCode(10));
}
const DIAG_COLUMNS: readonly (readonly [string, string])[] = [
  ["Model", "model"], ["Tokens in", "promptTokens"], ["Tokens out", "outputTokens"], ["Finish", "finishReason"], ["Failure", "failure"],
  ["Areas", "areas"], ["Expected", "areasExpected"], ["Praise", "hasPraise"], ["Advice", "hasAdvice"], ["Truncated", "truncated"],
  ["Link", "link"], ["Code", "code"], ["Files", "files"], ["Video", "video"],
];
function RunDiagnostics({ items, copiedKey, onCopy }: { items: readonly ItemDiagnostic[]; copiedKey: string | null; onCopy: GradingChatPanelProps["onCopy"] }) {
  if (items.length === 0) return null;
  return (
    <Accordion className={styles.generatedRubricCard}>
      <AccordionSummary expandIcon={<Box component="span" aria-hidden="true">+</Box>}>{summarizeDiagnostics(items)}</AccordionSummary>
      <AccordionDetails>
      <Typography component="p" variant="inherit" className={styles.ghMeta}>Times are in seconds. Copied text uses row numbers, not student names.</Typography>
      <Button variant="outlined" size="small" onClick={() => void onCopy(COPY_KEY_DIAGNOSTICS, formatDiagnosticsText(items))}>
        {copiedKey === COPY_KEY_DIAGNOSTICS ? "Copied" : "Copy diagnostics"}
      </Button>
      <Box className={chatStyles.diagnosticsScroll} role="region" aria-label="Run diagnostics table" tabIndex={0}>
      <Table className={styles.generatedRubricTable} size="small">
        <TableHead>
          <TableRow>
            <TableCell component="th" scope="col">Row</TableCell><TableCell component="th" scope="col">Outcome</TableCell><TableCell component="th" scope="col">Server s</TableCell><TableCell component="th" scope="col">Model s</TableCell>
            {DIAG_COLUMNS.map(([title]) => <TableCell component="th" scope="col" key={title}>{title}</TableCell>)}
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((d, i) => (
            <TableRow key={`${d.sourceIndex}-${i}`}>
              <TableCell>{d.rowLabel}</TableCell><TableCell>{d.outcome}</TableCell><TableCell>{diagSec(d, "serverMs")}</TableCell><TableCell>{diagSec(d, "modelMs")}</TableCell>
              {DIAG_COLUMNS.map(([title, key]) => <TableCell key={title}>{diagVal(d, key)}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </Box>
    </AccordionDetails>
    </Accordion>
  );
}

// Live run status. "Still grading" is driven by rows PENDING (queued or in
// flight, including retries and regrades), NOT driver.inFlight alone: inFlight
// drops to 0 between intake finishing and the first dispatch and whenever work is
// queued behind the concurrency limit. The run has no known total, so only honest
// live counts are shown (see runStatus.ts).
function GradingProgress({ status }: { status: RunStatus | null }) {
  if (status === null) return null;
  return (
    <Box className={styles.loadingState} role="status" aria-live="polite">
      <LoadingSpinner />
      <Box>
        <Typography component="p" variant="inherit" className={styles.loadingTitle}>{status.title}</Typography>
        {status.detail !== "" && <Typography component="p" variant="inherit" className={styles.loadingText}>{status.detail}</Typography>}
      </Box>
    </Box>
  );
}

/** A committed account switch remounts the entire chat, including its queued work. */
export function GradingChatPanel(props: GradingChatPanelProps) {
  const { user } = useSupabase();
  return <GradingChatPanelForAccount key={user?.id ?? "signed-out"} {...props} />;
}

function GradingChatPanelForAccount({ copiedKey, onCopy, onOpenPreview }: GradingChatPanelProps) {
  const [editInstance] = useState(newChatEditInstance);
  const panelRef = useRef<HTMLDivElement>(null);
  const setupSummaryRef = useRef<HTMLButtonElement>(null);
  const resultsRef = useRef<HTMLElement>(null);
  const submissionsRef = useRef<HTMLDivElement>(null);
  const sessionActionsRef = useRef<HTMLDivElement>(null);
  const [setupExpanded, setSetupExpanded] = useState(true);

  useEffect(() => {
    const panel = panelRef.current;
    const actions = sessionActionsRef.current;
    const navigation = panel?.closest(`.${styles.tabContainer}`)?.querySelector<HTMLElement>(":scope > .MuiTabs-root");
    if (!panel || !actions || !navigation) return;
    // Only the primary Tabs row sticks; the lower navigation rails scroll away.
    const measure = () => {
      panel.style.setProperty("--chat-navigation-height", `${navigation.getBoundingClientRect().height}px`);
      panel.style.setProperty("--chat-session-actions-height", `${actions.getBoundingClientRect().height}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(navigation);
    observer.observe(actions);
    return () => observer.disconnect();
  }, []);

  const [instructions, setInstructions] = useState("");
  const [rubric, setRubric] = useState("");
  const [prioritySourceIndices, setPrioritySourceIndices] = useState<ReadonlySet<number>>(new Set()), [submitError, setSubmitError] = useState<string | null>(null), [reviewFile, setReviewFile] = useState<{ file: File; id: number; autoSubmit: boolean; knownIdentity?: { group: string; student: string } } | null>(null);
  const [setupNote, setSetupNote] = useState<string | null>(null);
  const [harshness, setHarshness] = useState<GradeHarshness>("balanced");
  const [feedbackLengthText, setFeedbackLengthText] = useState("");
  const [applyNamingDeduction, setApplyNamingDeduction] = useState(true);
  const [applyLengthDeduction, setApplyLengthDeduction] = useState(false);
  const [lengthThresholdText, setLengthThresholdText] = useState(String(LENGTH_DEDUCTION_THRESHOLD_WORDS_DEFAULT));
  const recoveryFieldsRef = useRef({ instructions, rubric, harshness, feedbackLengthText, applyNamingDeduction, applyLengthDeduction, lengthThresholdText });
  useLayoutEffect(() => {
    recoveryFieldsRef.current = { instructions, rubric, harshness, feedbackLengthText, applyNamingDeduction, applyLengthDeduction, lengthThresholdText };
  }, [instructions, rubric, harshness, feedbackLengthText, applyNamingDeduction, applyLengthDeduction, lengthThresholdText]);
  const directIntake = useRef(createDirectFileIntake()), reviewSequence = useRef(0), archiveReviewQueue = useRef(createArchiveReviewQueue());
  const panelDropRef = useRef<((files: File[]) => void) | null>(null);
  const [waitingArchiveNames, setWaitingArchiveNames] = useState<string[]>([]);
  const [directPreparing, setDirectPreparing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [zipPhase, setZipPhase] = useState<"uploading" | "preparing" | null>(null);
  const [intakeNote, setIntakeNote] = useState<string | null>(null);
  const sessionRefusalRef = useRef("Set instructions and a rubric before submitting.");

  const { supabase, user, authObserver } = useSupabase();
  const driver = useContinuousGradingRun({ provider: "gemini", commentSplit: true, prepareNotebook: (request, current) => prepareNotebookGrade(request, authObserver, current) });
  const { omissions: partialOmissions, setOmissions: setPartialOmissions, records: partialRecords, setRecords: setPartialRecords } = usePartialHandoffRecords(user?.id);
  const zipReview = useZipDuplicateReview(user?.id);
  const resetOnUnmount = useRef(driver.reset);
  useLayoutEffect(() => { resetOnUnmount.current = driver.reset; }, [driver.reset]);
  useLayoutEffect(() => () => resetOnUnmount.current(), []);

  // Restore the stored harshness after mount (a state initializer would
  // mismatch the server render); setState only after an await.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = await Promise.resolve(loadHarshness());
      if (!cancelled) setHarshness(stored);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Same mount-effect restore as harshness (no state initializer: hydration).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = await Promise.resolve(loadFeedbackLength());
      if (!cancelled) setFeedbackLengthText(stored);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Same mount-effect restore (no state initializer: hydration).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = await Promise.resolve(loadApplyNamingDeduction());
      if (!cancelled) setApplyNamingDeduction(stored);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = await Promise.resolve(loadApplyLengthDeduction());
      if (!cancelled) setApplyLengthDeduction(stored);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const changeApplyLengthDeduction = (next: boolean) => {
    if (sessionReady || driver.headerState === "resolving" || preparing) return;
    setApplyLengthDeduction(next);
    persistApplyLengthDeduction(next);
  };
  const changeLengthThreshold = (next: string) => {
    recordLengthDeductionThresholdChange(lengthThresholdText, next);
    setLengthThresholdText(next);
  };

  const changeApplyNamingDeduction = (next: boolean) => {
    setApplyNamingDeduction(next);
    persistApplyNamingDeduction(next);
  };

  const changeFeedbackLength = (next: string) => {
    setFeedbackLengthText(next);
    persistFeedbackLength(next);
  };

  const selectHarshness = (next: GradeHarshness) => {
    setHarshness(next);
    persistHarshness(next);
  };

  const handleInstructionsChange = (value: string) => setInstructions(value);
  const handleRubricChange = (value: string) => setRubric(value);

  // Silent-green fix (docs/grading-chat-wave1-verify.md, attack 9): beginSession
  // captures the header ONCE and every later submit grades against that first
  // capture (idempotent by design). Leaving the fields editable after that
  // point let an instructor edit the rubric mid-session and silently grade the
  // next student against the stale text. Locking the fields once the session
  // is established closes that path by construction - they cannot diverge from
  // what was actually captured because they can no longer be edited.
  const sessionReady = driver.headerState === "ready";

  const dropSessionEpoch = useRef(0); const [visibleDropEpoch, setVisibleDropEpoch] = useState(0);
  useLayoutEffect(() => () => { dropSessionEpoch.current++; }, []);
  const [sharedIntakeLatch] = useState(() => ({ busy: false, generation: 0 }));
  const handleNewSession = () => {
    if (
      typeof window !== "undefined" &&
      !window.confirm("Start a new session? This discards every graded row from the current session so you can grade a different assignment.")
    ) {
      return;
    }
    dropSessionEpoch.current += 1; setVisibleDropEpoch(dropSessionEpoch.current);
    zipReview.cancel();
    resetIntake(sharedIntakeLatch);
    directIntake.current.cancel();
    setDirectPreparing(false);
    setPreparing(false);
    setZipPhase(null);
    driver.reset(); setPrioritySourceIndices(new Set());
    setSetupExpanded(true);
    const cancelledArchives = archiveReviewQueue.current.reset(); setWaitingArchiveNames([]);
    setSubmitError([cancelledArchives.wasActive ? `Archive review${cancelledArchives.active ? ` of ${cancelledArchives.active.file.name}` : ""} ended; check previous results before retrying.` : "", cancelledArchives.waiting.length ? `These queued archives were not submitted: ${cancelledArchives.waiting.map((review) => review.file.name).join(", ")}.` : ""].filter(Boolean).join(" ") || null); setReviewFile(null);
    setPartialOmissions([]);
    setSetupNote(null);
  };
  // Marks the submit intake (extraction, session start) as in progress so the
  // composer shows busy until the awaits settle, success or failure.
  const withPreparing = async <T,>(work: () => Promise<T>): Promise<T> => {
    const epoch = dropSessionEpoch.current;
    setPreparing(true);
    try {
      return await work();
    } finally {
      if (dropSessionEpoch.current === epoch) setPreparing(false);
    }
  };

  // Resolve the setup fields (typed text always wins; Canvas then stored memory
  // fill only blank fields) and begin the session with the RESOLVED values passed
  // explicitly: the instructions/rubric state captured by this closure is stale
  // until the next render, so it must not be what beginSession reads. The Canvas
  // fetch is awaited BEFORE beginSession.
  const ensureSession = async (canvasUrl?: string, roleSetup?: ConfirmedRoleSetup, current: () => boolean = () => true): Promise<boolean> => {
    if (!current()) return false;
    if (driver.headerState === "ready") return true;
    if (roleSetup) {
      const result = await driver.beginSession({ assignmentInstructions: roleSetup.instructions, rubric: roleSetup.rubric,
        harshness: roleSetup.harshness, feedbackWordTarget: roleSetup.feedbackWordTarget,
        applyNamingDeduction: roleSetup.applyNamingDeduction, applyLengthDeduction: roleSetup.applyLengthDeduction,
        lengthDeductionThresholdWords: roleSetup.lengthDeductionThresholdWords, isCurrent: current });
      if (!current()) return false;
      if (result.kind === "refused") { sessionRefusalRef.current = result.reason; setSubmitError(result.reason); return false; }
      setSubmitError(null); return true;
    }
    const threshold = parseLengthDeductionThreshold(lengthThresholdText);
    if (applyLengthDeduction && threshold === null) { setSubmitError(LENGTH_THRESHOLD_ERROR); return false; }
    const scope = canvasUrl ? deriveChatScope(canvasUrl) : "";
    const needsFill = !instructions.trim() || !rubric.trim();

    let canvasMeta: { instructions: string; rubric: string } | null = null;
    if (canvasUrl && scope) {
      const metaStartedAtMs = chatSeamNowMs();
      setIntakeNote("Fetching assignment details from Canvas...");
      const meta = await fetchCanvasMetaAction(canvasUrl.trim()).finally(() => setIntakeNote(null));
      recordChatSeamSettled({
        operation: "fetch_canvas_meta",
        startedAtMs: metaStartedAtMs,
        failureClass: "error" in meta ? classifyChatSeamFailure(meta.error) : null,
      });
      if (!("error" in meta)) canvasMeta = { instructions: meta.description, rubric: meta.rubricText };
    }
    const loaded = scope && needsFill ? loadChatSetupMemory(scope) : null;
    const fill: ResolveSetupFillResult = resolveSetupFill({
      typed: { instructions, rubric },
      canvasMeta,
      storedMemory: loaded ? { instructions: loaded.entry.instructions ?? "", rubric: loaded.entry.rubric } : null,
    });
    // Typed non-blank fields that differ from Canvas are OFFERED for override
    // (window.confirm, per field, differing fields only). The apply composes
    // over the fill result, so a blank field filled from Canvas stays filled.
    const offer = computeOverrideOffer({ typed: { instructions, rubric }, canvasMeta });
    const canPrompt = offer.anyOfferable && typeof window !== "undefined";
    const decision: OverrideDecision = {
      instructions: canPrompt && offer.instructions.offerable &&
        window.confirm("Replace the directions you typed with the directions from Canvas?"),
      rubric: canPrompt && offer.rubric.offerable &&
        window.confirm("Replace the rubric you typed with the rubric from Canvas?"),
    };
    const resolved: ResolveSetupFillResult = applyOverride({ base: fill, offer, decision });
    const overridden = countOverriddenFields(offer, decision);
    if (overridden > 0) {
      recordGradingDiagnosticEntry({
        at: new Date().toISOString(),
        operation: "override_setup_fields",
        outcome: "success",
        durationMs: 0,
        classificationStudentCount: overridden,
      });
    }
    if (resolved.instructions !== instructions) setInstructions(resolved.instructions);
    if (resolved.rubric !== rubric) setRubric(resolved.rubric);

    const result = await driver.beginSession({ assignmentInstructions: resolved.instructions, rubric: resolved.rubric,
      harshness,
      feedbackWordTarget: coerceFeedbackWordTarget(feedbackLengthText),
      applyNamingDeduction,
      applyLengthDeduction,
      lengthDeductionThresholdWords: applyLengthDeduction ? threshold! : undefined,
    });
    if (result.kind === "refused") {
      sessionRefusalRef.current = result.reason;
      setSubmitError(result.reason);
      return false;
    }
    setSubmitError(null);
    if (scope) saveChatSetupMemory(scope, { rubric: resolved.rubric, instructions: resolved.instructions });
    const notes: string[] = [];
    if (resolved.instructionsSource === "canvas" || resolved.rubricSource === "canvas") {
      notes.push("Instructions and rubric not typed here, or replaced at your choice, were read from Canvas.");
    }
    if (loaded && (resolved.instructionsSource === "memory" || resolved.rubricSource === "memory")) {
      notes.push(describeChatSetupOrigin(loaded, scope));
    }
    setSetupNote(notes.length > 0 ? notes.join(" ") : null);
    return true;
  };

  const handleSubmitText = (content: string, label: string | undefined) =>
    withPreparing(async () => {
      const epoch = dropSessionEpoch.current, account = user?.id, token = zipReview.capture(), current = () => dropSessionEpoch.current === epoch && zipReview.owns(account, token);
      const hasUrl = !!pastedSubmissionUrl(content); if (hasUrl) zipReview.noteUnknown();
      if (!(await ensureSession(undefined, undefined, current)) || !current()) return;
      let outcome: SubmitOutcome;
      try { outcome = await driver.submit({ kind: "text", content, label }); if (hasUrl && zipReview.owns(account, token) && outcome.kind !== "refused") zipReview.rememberUnknown(); }
      catch (error) { if (hasUrl && zipReview.owns(account, token)) zipReview.rememberUnknown(); throw error; }
      if (current()) setSubmitError(outcome.kind === "accepted" ? null : outcome.reason);
    });
  // Uploads a large zip straight to Storage, then hands the path to the
  // driver. If the ingest call rejects or throws, the temp object is removed
  // best-effort (R10); the server's own delete and the orphan sweep remain the
  // real guarantees.
  const submitStoragedZip = async (file: File, current: () => boolean, reviewedZipMapping?: Readonly<Record<string, string>>, fallbackBody = false, evidenceOmissions?: readonly string[], staticOnly?: true, captureSourceIndices?: true, perStudentEvidence?: PerStudentEvidence, expectedOwnerSession?: ExpectedOwnerSession, singleStudent = false, label?: string): Promise<SubmitOutcome> => {
    if (!user) return { kind: "refused", reason: "You must be signed in to upload a zip." };
    if (current()) setZipPhase("uploading");
    try {
      const storage = expectedOwnerSession ? await boundZipStorage(supabase, expectedOwnerSession, current) : supabase.storage;
      if (!storage || (expectedOwnerSession && user.id !== expectedOwnerSession.accountId) || !current()) return { kind: "refused", reason: "The owner session changed. Nothing was uploaded." };
      const uploaded = await uploadGradingZip(storage, user.id, file);
      if (!uploaded.ok) {
        safeIntake(() => recordIntakeGate({ stage: "upload", file, transport: "storage", rawReason: uploaded.message }));
        return zipUploadFallback(uploaded.message, fallbackBody, current, () => driver.submit({ kind: "file", file, reviewedZipMapping, evidenceOmissions, perStudentEvidence, expectedOwnerSession, staticOnly, captureSourceIndices }));
      }
      if (current()) setZipPhase("preparing");
      try {
        if (!current()) { await deleteGradingZipBestEffort(storage, uploaded.storagePath); return { kind: "refused", reason: "File intake was canceled." }; }
        const outcome = await driver.submit({ kind: "storaged-zip", storagePath: uploaded.storagePath, name: file.name, reviewedZipMapping, evidenceOmissions, perStudentEvidence, expectedOwnerSession, staticOnly, captureSourceIndices, ...(singleStudent ? { singleStudent: true as const, label } : {}) });
        if (outcome.kind === "refused") await deleteGradingZipBestEffort(storage, uploaded.storagePath);
        return outcome;
      } catch (err) {
        await deleteGradingZipBestEffort(storage, uploaded.storagePath);
        throw err;
      }
    } finally {
      if (current()) setZipPhase(null);
    }
  };
  // LARGE-SINGLE-FILE W2: a large office/text file goes to Storage, then the
  // driver's storaged-file submit (the server extracts it to a text-only entry).
  const submitStoragedSingleFile = async (file: File, label: string | undefined, current: () => boolean): Promise<SubmitOutcome> => {
    if (current()) setZipPhase("uploading");
    try {
      return await submitStoragedFile({
        file,
        label,
        userId: user?.id ?? null,
        storage: supabase.storage,
        submit: (input) => current() ? driver.submit(input) : Promise.resolve({ kind: "refused", reason: "File intake was canceled." }),
        onUploaded: () => { if (current()) setZipPhase("preparing"); },
      });
    } finally {
      if (current()) setZipPhase(null);
    }
  };
  const handleConfirmedFiles = async (files: File[], label: string | undefined, current: () => boolean, reviewedZipMapping?: Readonly<Record<string, string>>, evidenceOmissions?: readonly string[], staticOnly?: true, explicitReviewed = false, perStudentEvidence?: PerStudentEvidence, expectedOwnerSession?: ExpectedOwnerSession, mode?: "single" | "multiple"): Promise<SubmitOutcome[]> => {
    const account = user?.id, accountToken = zipReview.capture(), safeCurrent = () => current() && zipReview.owns(account, accountToken);
    if ((!explicitReviewed && !(await zipReview.check(files, safeCurrent))) || !safeCurrent()) return files.map(() => ({ kind: "refused", reason: "ZIP review was deferred or the session changed. Nothing was submitted." }));
    // A label names ONE student's ONE submission: forwarded only for a
    // single-file pick; a multi-file batch falls back to the filenames.
    const fileLabel = files.length === 1 ? label : undefined;
    // The session is begun once for the whole batch, not once per file.
    const outcomes = await submitFilesSequentially<SubmitOutcome>(files, async (file) => {
      if (!safeCurrent()) return { kind: "refused", reason: "File intake was canceled." };
      // VIDEO-GRADING W4: a video is decided FIRST (the zip preflight's "split
      // the archive" wording is wrong for it) and goes straight to Storage; a
      // non-video returns null and takes the unchanged path below.
      const videoOutcome = await submitLooseVideo({
        file,
        label: fileLabel,
        userId: user?.id ?? null,
        storage: supabase.storage,
        pendingStaged: driver.pendingVideoCount(),
        enabled: VIDEO_GRADING_ENABLED,
        ensureSession: async () => safeCurrent(),
        sessionRefusal: () => sessionRefusalRef.current,
        submit: (input) => safeCurrent() ? driver.submit(input) : Promise.resolve({ kind: "refused", reason: "File intake was canceled." }),
      });
      if (videoOutcome !== null) return videoOutcome;
      // FIX-1 size pre-flight: an oversized file is refused here, with a
      // worded reason, before the session starts or any bytes are uploaded.
      // BULK-ZIP BW1: a zip over the body budget takes the Storage transport
      // (when the ingest exists) instead of being refused here; every other
      // file keeps the body pre-flight unchanged.
      // LARGE-SINGLE-FILE W2: a non-zip office/text file over the body budget
      // takes the single-file Storage lane; small files stay on the body path.
      const isZip = isZipFileName(file.name);
      const chosen = isZip ? chooseZipTransport(file) : chooseSingleFileTransport(file); const transport = isZip && VIDEO_GRADING_ENABLED && GRADING_ZIP_STORAGE_INGEST_ENABLED && chosen.kind === "body" ? { kind: "storage" as const } : chosen;
      if (transport.kind === "refused") {
        safeIntake(() => recordIntakeGate({ stage: "gate", file, transport: "refused", rawReason: transport.message }));
        return { kind: "refused", reason: transport.message };
      }
      const preflight = chosen.kind === "body" ? preflightUploadFile(file, "This file") : { ok: true as const };
      if (!preflight.ok) {
        safeIntake(() => recordIntakeGate({ stage: "gate", file, transport: "body", rawReason: preflight.message }));
        return { kind: "refused", reason: preflight.message };
      }
      if (!safeCurrent()) return { kind: "refused", reason: "File intake was canceled." };
      const submit = () => transport.kind === "storage" ? (isZip ? submitStoragedZip(file, safeCurrent, reviewedZipMapping, chosen.kind === "body", evidenceOmissions, staticOnly, explicitReviewed ? true : undefined, perStudentEvidence, expectedOwnerSession, mode === "single", fileLabel) : submitStoragedSingleFile(file, fileLabel, safeCurrent)) : driver.submit({ kind: "file", file, label: fileLabel, reviewedZipMapping, evidenceOmissions, perStudentEvidence, expectedOwnerSession, staticOnly, captureSourceIndices: explicitReviewed ? true : undefined });
      try { const outcome = await submit(); if (isZip && zipReview.owns(account, accountToken) && outcome.kind !== "refused") zipReview.remember([file]); return outcome; }
      catch (error) { if (isZip && zipReview.owns(account, accountToken)) zipReview.remember([file]); throw error; }
    });
    const reasons: string[] = [];
    outcomes.forEach((outcome, index) => {
      if (outcome.kind !== "accepted") reasons.push(`${files[index].name}: ${outcome.reason}`);
    });
    if (safeCurrent()) setSubmitError(reasons.length > 0 ? reasons.join(" ") : null);
    return outcomes;
  };
  const handleSubmitFiles = (files: File[], label?: string, reviewedZipMapping?: Readonly<Record<string, string>>, evidenceOmissions?: readonly string[], staticOnly?: true, explicitReviewed = false, mode?: "single" | "multiple", perStudentEvidence?: PerStudentEvidence, expectedOwnerSession?: ExpectedOwnerSession): Promise<DirectFileOutcome[]> => {
    const blocked = directIntake.current.isPending() || preparing || driver.headerState === "resolving";
    if (!blocked && mode === "single" && files.length > 1 && files.filter((file) => /\.zip$/i.test(file.name)).length === 1) {
      const epoch = dropSessionEpoch.current;
      return createSingleProjectEnvelope(files, label).then((result) => {
        if (epoch !== dropSessionEpoch.current) return files.map(() => ({ kind: "refused" as const, reason: "The session changed before review." }));
        if (!result.ok) return files.map(() => ({ kind: "refused" as const, reason: result.reason }));
        const next = archiveReviewQueue.current.enqueue(result.archive, false, { group: result.group, student: result.student });
        setWaitingArchiveNames(archiveReviewQueue.current.waitingNames()); if (next) setReviewFile({ ...next, id: ++reviewSequence.current });
        return files.map(() => ({ kind: "staged" as const }));
      }).catch(() => files.map(() => ({ kind: "refused" as const, reason: "The project could not be prepared for review." })));
    }
    const singleLimit = !blocked && mode === "single" ? singleStudentOversizedRefusal(files) : null;
    if (singleLimit) return Promise.resolve(files.map(() => ({ kind: "refused" as const, reason: singleLimit })));
    if (!blocked && files.length > 1 && files.some((file) => oversizedReviewCandidate([file]))) {
      if (files.some((file) => !/\.zip$/i.test(file.name))) return Promise.resolve(files.map(() => ({ kind: "refused" as const, reason: "Select oversized ZIPs separately from other files so each submission stays together." })));
      const epoch = dropSessionEpoch.current;
      return submitFilesSequentially(files, async (file) => epoch === dropSessionEpoch.current
        ? (await handleSubmitFiles([file], label, reviewedZipMapping, evidenceOmissions, staticOnly, explicitReviewed, mode, perStudentEvidence, expectedOwnerSession))[0]
        : { kind: "refused" as const, reason: `${file.name}: session changed before submission.` });
    }
    const oversized = !blocked ? oversizedReviewCandidate(files) : null; if (oversized) { const next = archiveReviewQueue.current.enqueue(oversized, mode === "multiple"); setWaitingArchiveNames(archiveReviewQueue.current.waitingNames()); if (next) setReviewFile({ ...next, id: ++reviewSequence.current }); return Promise.resolve([{ kind: "refused" as const, reason: "Queued oversized ZIP for review. Nothing was submitted yet." }]); }
    return directIntake.current.run({ files, label, blocked, preparing: (value) => { setDirectPreparing(value); setPreparing(value); }, error: setSubmitError,
      setup: { instructions, rubric, harshness, feedbackWordTarget: coerceFeedbackWordTarget(feedbackLengthText), applyNamingDeduction, applyLengthDeduction,
        lengthDeductionThresholdWords: applyLengthDeduction ? parseLengthDeductionThreshold(lengthThresholdText) ?? NaN : undefined },
      start: (setup, current) => ensureSession(undefined, setup, current), submit: (batch, batchLabel, current) => handleConfirmedFiles(batch, batchLabel, current, reviewedZipMapping, evidenceOmissions, staticOnly, explicitReviewed, perStudentEvidence, expectedOwnerSession, mode) });
  };
  const handlePartialHandoff = (...args: Parameters<ReturnType<typeof createPartialHandoffHandler>>) => createPartialHandoffHandler({ getEpoch: () => dropSessionEpoch.current, account: user?.id, capture: zipReview.capture, owns: zipReview.owns, latch: sharedIntakeLatch, indexAuthority: () => createSingleZipBrowserAuthority(authObserver), onRecords: setPartialRecords, onOmissions: (groups) => setPartialOmissions((previous) => [...previous, ...groups]), submit: (zip, mapping, omissions, staticOnly, perStudentEvidence, expectedOwnerSession) => handleSubmitFiles([zip], undefined, mapping, omissions, staticOnly, true, undefined, perStudentEvidence, expectedOwnerSession) })(...args);
  // RECORDING ONE-VS-MANY: resolve the held multi-submission recording.
  const reportSplitOutcome = (outcome: SubmitOutcome) => setSubmitError(outcome.kind === "accepted" ? null : outcome.reason);
  const handleConfirmSplit = () => reportSplitOutcome(driver.confirmRecordingSplit());
  const handleRejectSplit = () => reportSplitOutcome(driver.rejectRecordingSplit());

  const handleSubmitUrl = (url: string, label?: string) =>
    withPreparing(async () => {
      const epoch = dropSessionEpoch.current, account = user?.id, token = zipReview.capture(), current = () => dropSessionEpoch.current === epoch && zipReview.owns(account, token);
      zipReview.noteUnknown();
      if (!(await ensureSession(url, undefined, current))) return { kind: "refused" as const, reason: sessionRefusalRef.current ?? "Session setup was not completed." };
      if (!current()) return { kind: "refused" as const, reason: "The session changed before the submission was queued." };
      let outcome: SubmitOutcome;
      try { outcome = await driver.submit({ kind: "url", url, label }); if (zipReview.owns(account, token) && outcome.kind !== "refused") zipReview.rememberUnknown(); }
      catch (error) { if (zipReview.owns(account, token)) zipReview.rememberUnknown(); throw error; }
      if (current()) setSubmitError(outcome.kind === "accepted" ? null : outcome.reason);
      return outcome;
    });

  const handleSubmitComposite = (student: string, parts: CompositePartInput[]) =>
    withPreparing(async () => {
      const epoch = dropSessionEpoch.current, account = user?.id, accountToken = zipReview.capture(), current = () => dropSessionEpoch.current === epoch && zipReview.owns(account, accountToken);
      const files = parts.flatMap((part) => part.kind === "file" ? [part.file] : []);
      const hasUrl = parts.some((part) => part.kind === "url" || (part.kind === "text" && !!pastedSubmissionUrl(part.content)));
      if (hasUrl) zipReview.noteUnknown();
      if (!(await zipReview.check(files, current, hasUrl && files.some((file) => /\.zip$/i.test(file.name)))) || !current()) return { kind: "refused" as const, reason: "ZIP review was deferred or the session changed. Nothing was submitted." };
      if (!(await ensureSession(undefined, undefined, current)) || !current()) return { kind: "refused" as const, reason: sessionRefusalRef.current ?? "Session setup was not completed." };
      let outcome: SubmitOutcome;
      try { outcome = await driver.submit({ kind: "composite", student, parts }); if (zipReview.owns(account, accountToken) && outcome.kind !== "refused") { zipReview.remember(files); if (hasUrl) zipReview.rememberUnknown(); } }
      catch (error) { if (zipReview.owns(account, accountToken)) { zipReview.remember(files); if (hasUrl) zipReview.rememberUnknown(); } throw error; }
      if (current()) setSubmitError(outcome.kind === "accepted" ? null : outcome.reason);
      return outcome;
    });

  const handleSubmitReviewed = (student: string, content: string, reviewedDiscussion: ReviewedPastedDiscussion) =>
    withPreparing(async () => {
      if (!(await ensureSession())) return { kind: "refused" as const, reason: sessionRefusalRef.current ?? "Session setup was not completed." };
      const outcome = await driver.submit({ kind: "text", label: student, content, reviewedDiscussion });
      setSubmitError(outcome.kind === "accepted" ? null : outcome.reason);
      return outcome;
    });

  // Clear controls: uncommitted draft text only, so no confirm. Pre-lock only;
  // the setup fields do not exist once the session is ready.
  const handleClearInstructions = () => setInstructions("");
  const handleClearRubric = () => setRubric("");
  const handleClearAll = () => {
    if (sessionReady || driver.headerState === "resolving" || preparing) return;
    setInstructions("");
    setRubric("");
    changeLengthThreshold(String(LENGTH_DEDUCTION_THRESHOLD_WORDS_DEFAULT));
  };

  const busy = driver.headerState === "resolving";
  const hasRows = driver.run !== null && driver.run.results.length > 0;
  const ledgerView = buildLedgerView(driver.run?.results ?? [], driver.ingestLedger);

  // Whole-view drop target: dropping files anywhere on the grading chat
  // panel (not just the narrow composer strip) submits them for grading.
  // The composer's own drop handler stops propagation, so a drop there stays
  // tray-aware and does not also reach this handler.
  const handlePanelDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const entries = Array.from(event.dataTransfer.items ?? []).filter((item) => item.kind === "file");
    if (entries.some((item) => item.webkitGetAsEntry?.()?.isDirectory || !item.getAsFile())) { setSubmitError("Folders cannot be dropped here. Choose files, or put the folder in a ZIP archive."); return; }
    const files = Array.from(event.dataTransfer.files);
    if (!files.length) return;
    if (!panelDropRef.current) { setSubmitError("File intake is not ready. Drop these files again."); return; }
    panelDropRef.current(files);
  };

  return (
    <Box
      ref={panelRef}
      className={`${styles.card} ${styles.form} ${chatStyles.panel}`}
      onDragOver={(event) => {
        if (busy || preparing) return;
        event.preventDefault();
        if (!isDragging) setIsDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setIsDragging(false);
      }}
      onDrop={handlePanelDrop}
      style={
        isDragging
          ? { outline: "2px dashed var(--accent)", outlineOffset: "-2px", borderRadius: "var(--radius-sm)" }
          : undefined
      }
    >
      <TabHeader eyebrow="Grading" title="Grading Chat" />
      <Box ref={sessionActionsRef} className={chatStyles.sessionActions}>
        <Box component="nav" aria-label="Grading chat shortcuts" className={chatStyles.shortcuts}>
          <Button size="small" onClick={() => { setSetupExpanded(true); setupSummaryRef.current?.focus(); setupSummaryRef.current?.scrollIntoView({ block: "start" }); }}>Setup</Button>
          <Button size="small" onClick={() => { submissionsRef.current?.focus(); submissionsRef.current?.scrollIntoView({ block: "start" }); }}>Add submission</Button>
          {hasRows && <Button size="small" onClick={() => { resultsRef.current?.focus(); resultsRef.current?.scrollIntoView({ block: "start" }); }}>Results ({driver.run?.results.length})</Button>}
        </Box>
        <Button variant="outlined" size="small" disabled={preparing && !directPreparing} onClick={handleNewSession}
          aria-describedby={preparing && !directPreparing ? "grading-chat-new-session-unavailable" : undefined}>
          New session
        </Button>
        {preparing && !directPreparing && (
          <Box component="span" id="grading-chat-new-session-unavailable" className={styles.ghMeta}>
            Finish preparing the current submission before starting a new session.
          </Box>
        )}
      </Box>
      <Accordion className={chatStyles.setupDisclosure} expanded={setupExpanded} onChange={(_, expanded) => setSetupExpanded(expanded)}>
        <AccordionSummary component="button" ref={setupSummaryRef} expandIcon={<Box component="span" aria-hidden="true">+</Box>}>{sessionReady ? "Assignment setup (locked)" : "Assignment setup"}</AccordionSummary>
        <AccordionDetails>
        <Box className={chatStyles.setupGrid}>
        <>
          {sessionReady && <Typography component="p" variant="inherit" className={chatStyles.setupSummary}>Instructions and rubric are set for this session. Start a new session to change them.</Typography>}
          <Box className={chatStyles.compactField}>
            <FormLabel htmlFor="grading-chat-instructions">Assignment instructions</FormLabel>
            <TextField
              id="grading-chat-instructions"
              multiline
              minRows={3}
              maxRows={6}
              fullWidth
              size="small"
              value={instructions}
              onChange={(event) => { if (!sessionReady) handleInstructionsChange(event.target.value); }}
              slotProps={{ input: { readOnly: sessionReady } }}
            />
            {!sessionReady && instructions !== "" && (
              <Button variant="text" size="small" aria-label="Clear assignment instructions" onClick={handleClearInstructions}>
                Clear
              </Button>
            )}
            {sessionReady && instructions.trim() !== "" && <Button variant="text" size="small" aria-label="Copy assignment instructions" onClick={() => void onCopy(COPY_KEY_INSTRUCTIONS, instructions)}>{copiedKey === COPY_KEY_INSTRUCTIONS ? "Copied" : "Copy"}</Button>}
          </Box>

          <Box className={chatStyles.compactField}>
            <FormLabel htmlFor="grading-chat-rubric">Rubric</FormLabel>
            <TextField
              id="grading-chat-rubric"
              multiline
              minRows={3}
              maxRows={6}
              fullWidth
              size="small"
              value={rubric}
              onChange={(event) => { if (!sessionReady) handleRubricChange(event.target.value); }}
              slotProps={{ input: { readOnly: sessionReady } }}
            />
            {!sessionReady && rubric !== "" && (
              <Button variant="text" size="small" aria-label="Clear rubric" onClick={handleClearRubric}>
                Clear
              </Button>
            )}
            {sessionReady && rubric.trim() !== "" && <Button variant="text" size="small" aria-label="Copy rubric" onClick={() => void onCopy(COPY_KEY_RUBRIC, rubric)}>{copiedKey === COPY_KEY_RUBRIC ? "Copied" : "Copy"}</Button>}
          </Box>
          <Box component="span" role="status" aria-live="polite" style={visuallyHidden}>
            {copiedKey === COPY_KEY_INSTRUCTIONS
              ? "Copied assignment instructions"
              : copiedKey === COPY_KEY_RUBRIC
                ? "Copied rubric"
                : ""}
          </Box>
        </>

      </Box>
      <Accordion className={chatStyles.gradingOptions} disableGutters elevation={0}>
        <AccordionSummary expandIcon={<Box component="span" aria-hidden="true">+</Box>}>
          {`Grading options · ${harshness.charAt(0).toUpperCase()}${harshness.slice(1)}${applyNamingDeduction ? " · filename deduction" : ""}${applyLengthDeduction ? " · length deduction" : ""}${feedbackLengthText.trim() ? ` · ${feedbackLengthText.trim()}-word feedback` : ""}`}
        </AccordionSummary>
        <AccordionDetails>
      <Box className={chatStyles.settingsGrid}>
        <SegmentedToggle
          label="Grading strictness"
          showLabel
          options={[
            { value: "lenient", label: "Lenient" },
            { value: "balanced", label: "Balanced" },
            { value: "strict", label: "Strict" },
          ]}
          value={harshness}
          onChange={selectHarshness}
          disabled={sessionReady}
        />
        <TextField
          type="number"
          size="small"
          label="Feedback word count (optional)"
          value={feedbackLengthText}
          onChange={(event) => changeFeedbackLength(event.target.value)}
          disabled={sessionReady}
          slotProps={{
            htmlInput: { min: FEEDBACK_WORD_TARGET_MIN, max: FEEDBACK_WORD_TARGET_MAX, step: 10 },
          }}
        />
        <FormControlLabel
          control={
            <Checkbox
              id="grading-chat-apply-naming-deduction"
              size="small"
              checked={applyNamingDeduction}
              onChange={(event) => changeApplyNamingDeduction(event.target.checked)}
              disabled={sessionReady}
            />
          }
          label="Deduct for wrong file names"
        />
        <FormControlLabel
          control={
            <Checkbox
              id="grading-chat-apply-length-deduction"
              size="small"
              checked={applyLengthDeduction}
              onChange={(event) => changeApplyLengthDeduction(event.target.checked)}
              disabled={sessionReady || busy || preparing}
            />
          }
          label="Deduct for length"
        />
        <TextField className={chatStyles.thresholdField} size="small" type="text" label="Deduct when at least N words below the minimum"
          value={lengthThresholdText} onChange={(event) => changeLengthThreshold(event.target.value)}
          disabled={!applyLengthDeduction || sessionReady || busy || preparing}
          error={applyLengthDeduction && parseLengthDeductionThreshold(lengthThresholdText) === null}
          helperText={sessionReady || busy ? "Frozen for this session. Start a New session to change it." : preparing ? "Finish or cancel the current intake before changing this setting." : !applyLengthDeduction ? "Enable Deduct for length to set a threshold." : parseLengthDeductionThreshold(lengthThresholdText) === null ? LENGTH_THRESHOLD_ERROR : "Uses only an explicit assignment or rubric minimum; does not change the deduction amount."}
          slotProps={{ htmlInput: { inputMode: "numeric", min: 1, max: LENGTH_DEDUCTION_THRESHOLD_WORDS_MAX, step: 1 } }} />
        {!sessionReady && (instructions !== "" || rubric !== "" || lengthThresholdText !== String(LENGTH_DEDUCTION_THRESHOLD_WORDS_DEFAULT)) && (
          <Button variant="text" size="small" aria-label="Clear all setup fields" disabled={sessionReady || busy || preparing} onClick={handleClearAll}>
            Clear all
          </Button>
        )}
      </Box>
        </AccordionDetails>
      </Accordion>

        </AccordionDetails>
      </Accordion>

      {setupNote && <Typography component="p" variant="inherit" role="status" className={styles.ghMeta}>{setupNote}</Typography>}

      <ChatEditRecovery account={user?.id} />
      <NotebookRecovery observer={authObserver} available={!sessionReady && !instructions && !rubric && !preparing && !busy} recover={async (body, current) => {
        const initial = JSON.stringify(recoveryFieldsRef.current);
        const untouched = () => current() && !recoveryFieldsRef.current.instructions && !recoveryFieldsRef.current.rubric && JSON.stringify(recoveryFieldsRef.current) === initial;
        return driver.recoverNotebook(body, untouched, () => {
          if (!untouched()) return false;
          setInstructions(body.assignmentInstructions); setRubric(body.rubric);
          setHarshness(body.harshness ?? "balanced"); setFeedbackLengthText(body.feedbackWordTarget === undefined ? "" : String(body.feedbackWordTarget));
          setApplyNamingDeduction(body.applyNamingDeduction ?? true); setApplyLengthDeduction(body.applyLengthDeduction ?? false);
          setLengthThresholdText(String(body.lengthDeductionThresholdWords ?? LENGTH_DEDUCTION_THRESHOLD_WORDS_DEFAULT));
          setSetupNote("Notebook grading resumed with its saved assignment setup.");
          return true;
        });
      }} />

      {hasRows && driver.run && (
        <Box ref={resultsRef} tabIndex={-1} component="section" aria-label="Grading results" className={chatStyles.stream} aria-busy={busy}>
        {prioritySourceIndices.size > 0 && <Alert severity="info">Latest ZIP submissions appear first; earlier results remain below.</Alert>}{driver.run && <RubricProvenance run={driver.run} />}
        <SubmissionClassificationBadge classification={driver.run.submissionClassification} />
        {driver.generatedRubric && <GeneratedRubricCard generatedRubric={driver.generatedRubric} />}
        <GradingResults
          run={driver.run} prioritySourceIndices={prioritySourceIndices}
          getVersionedResult={driver.getVersionedResult}
          canvasUrl={driver.canvasUrl}
          runKey={driver.runKey}
          editsSurface={chatEditScope(editInstance, user?.id, driver.sessionId)}
          assignmentName=""
          copiedKey={copiedKey}
          onCopy={onCopy}
          onOpenPreview={onOpenPreview}
          searchable
          compactContext
          onRegrade={driver.regrade}
          regradeCandidates={driver.regradeCandidates}
          regradeFailures={driver.regradeFailures}
          onAcceptRegrade={driver.acceptRegrade}
          onDiscardRegrade={driver.discardRegrade}
          regradingStudents={driver.pendingStudents}
          unresolvedStudents={driver.unresolvedStudents}
        />
        <RunDiagnostics items={driver.diagnostics} copiedKey={copiedKey} onCopy={onCopy} />
        </Box>
      )}

      <Box className={chatStyles.auxiliary}>
        {zipReview.view}
        {submitError && (
          <Typography component="p" variant="inherit" role="alert" className={`${controls.notice} ${controls.noticeDanger}`}>
            {submitError}
          </Typography>
        )}
        <LedgerNotice view={ledgerView} />
        {driver.pendingSplit !== null && (
          <RecordingSplitConfirm pending={driver.pendingSplit} onConfirm={handleConfirmSplit} onReject={handleRejectSplit} />
        )}
        <GradingProgress
          status={describeRunStatus({
            preparing,
            zipPhase,
            headerState: driver.headerState,
            intakeNote,
            classifyingRecording: driver.classifyingRecording,
            pendingCount: Math.max(driver.pendingStudents.size, driver.dispatchedCount - driver.completedCount),
            inFlightStudents: driver.inFlightStudents,
            inFlightCount: driver.inFlight,
            completedCount: driver.completedCount,
          })}
        />

      </Box>
      <Box ref={submissionsRef} role="region" aria-label="Add submission" tabIndex={-1} className={chatStyles.stickyComposer}>
        <PartialHandoffNotice omissions={partialOmissions} records={partialRecords} observer={authObserver} />
        {waitingArchiveNames.length > 0 && <Alert severity="info" role="status">Waiting for review: {waitingArchiveNames.join(", ")}. These archives have not yet been submitted.</Alert>}
        <LargeZipRecovery key={`${visibleDropEpoch}:${reviewFile?.id ?? "idle"}`} autoSubmit={reviewFile?.autoSubmit} knownIdentity={reviewFile?.knownIdentity} onManualOpen={() => archiveReviewQueue.current.reserve()} onSelectionStart={() => setPrioritySourceIndices(new Set())} onAdmitted={(indices) => setPrioritySourceIndices((previous) => new Set([...previous, ...indices]))} onSubmit={handlePartialHandoff} incomingFile={reviewFile?.file} onClose={() => { const next = archiveReviewQueue.current.complete(); setWaitingArchiveNames(archiveReviewQueue.current.waitingNames()); setReviewFile(next ? { ...next, id: ++reviewSequence.current } : null); }} />
        <ChatComposer
          sharedLatch={sharedIntakeLatch}
          panelDropRef={panelDropRef}
          disabled={busy || preparing}
          getSessionEpoch={() => dropSessionEpoch.current}
          sessionEpoch={visibleDropEpoch}
          onSubmitText={handleSubmitText} onSubmitFiles={(files, label, mode) => handleSubmitFiles(files, label, undefined, undefined, undefined, false, mode)} onSubmitUrl={handleSubmitUrl}
          onSubmitComposite={handleSubmitComposite}
          onSubmitReviewed={handleSubmitReviewed}
        />
      </Box>
    </Box>
  );
}

export default GradingChatPanel;
