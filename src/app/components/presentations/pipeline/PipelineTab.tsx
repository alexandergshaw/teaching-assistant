"use client";

// Presentations > Slide Deck Pipeline (PRES-2 S6.7, RES-S6-A): the
// stage-gated surface for the full 13-stage pipeline
// (docs/pres-2-s6-plan.md), wired to the verified pipeline core (S6.3's
// pipeline.ts, S6.6's panel-logic.ts) and the verified route (S6.5). Stays
// alongside the shipped thin "Slide Deck Creation" flow (index.tsx) as a
// second, more thorough path - F1/F3 (owner decisions): stage-gated by
// default, with a run-to-end option.
//
// RUN-TO-END EXECUTOR (F3): a client-driven SEQUENTIAL fan-out, never one
// route call for every stage (the never-loop contract). `runToEnd` (S6.6)
// returns the runnable FRONTIER for the state it was given; this component
// runs each frontier stage in order, folds the response into a new state via
// `reducePipelineResponse`/`applyStageEdit`, and re-calls `runToEnd` on the
// result until the frontier is empty. Three stage kinds, dispatched
// differently (I1, S6.6's panel-logic.ts comment):
//   - "sources" is a USER COMMIT gate (the instructor edits sources; nothing
//     auto-runs it) - the loop stops rather than spins if it is the only
//     thing left in the frontier.
//   - "standard"/"polish" are PURE LOCAL compute (`checkDeckStandard`/
//     `polishDeck`, imported straight from the deck-standard leaves) - no
//     route call.
//   - every other stage is a route-op stage - ONE POST per call
//     (`buildPipelineRequest`/`/api/presentations/pipeline`), respecting the
//     60s-per-call cap.
//
// regen-slide (per-slide edit) is gated on `deck.status === "done"` (I3),
// never merely `canRunStage("deck")` - buildPipelineRequest("regen-slide")
// throws on a null deck otherwise.
//
// OWNER-VERIFICATION (nothing renders under vitest - node-env, no component
// mounted by any test here): the stepper's actual rendering, drag-and-drop
// file intake (SourcesEditor), the deck preview, the .pptx download opening
// correctly, run-to-end producing a good deck, the click budget walked live,
// and whether the model stays on-Frame / the review findings are genuinely
// adversarial. See docs/pres-2-s6-plan.md section 8 / RES-S6-B/C/F.

import Box from "@mui/material/Box";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, Button, Card, CardContent, Divider, MenuItem, TextField, Typography } from "@mui/material";
import TabHeader from "../../TabHeader";
import SourcesEditor from "../SourcesEditor";
import SlideDeckPreview from "../SlideDeckPreview";
import { usePersistedJSON } from "../hooks";
import { base64ToArrayBuffer, chooseDeckDownloadPlan, deckDownloadFilename } from "../panel-logic";
import { useSelectedDeckTemplateFileId } from "../../ppt-design/hooks";
import { fillDeckTemplateFileAction } from "@/app/actions/deck-template-files";
import { getPowerPointTemplateLibraryAction, reusePowerPointTemplateLibraryAction } from "@/app/actions/powerpoint-template-library";
import { recordSessionDiagnosticEntry } from "@/lib/session-diagnostic-log";
import type { DeckContent, PresentationSource } from "@/lib/presentations/types";
import {
  ALL_STAGE_IDS,
  canRunStage,
  createInitialPipelineState,
  type PipelineOp,
  type PipelineState,
  type StageId,
} from "@/lib/presentations/pipeline";
import {
  applyStageEdit,
  buildPipelineRequest,
  countObjectiveDependents,
  invalidateObjectiveDependents,
  invalidateContextDependents,
  sourcesHaveUncommittedChanges,
  shouldWakeAutoDownload,
  reducePipelineResponse,
  runToEnd,
  shouldAutoDownloadDeck,
} from "./panel-logic";
import { buildMergedReview } from "./merged-review";
import { reduceAskResponse } from "../../ppt-design/ask-response";
import { checkDeckStandard, DECK_STANDARD_V1 } from "@/lib/deck-standard/standard";
import { polishDeck } from "@/lib/deck-standard/polish";
import { validateSlidePlan, type SlidePlanEntry } from "@/lib/deck-standard/slide-plan";
import { INFO_FLOW_CHECKLIST, VISUAL_CHECKLIST, type Checklist } from "@/lib/deck-standard/checklists";
import PipelineStepper, { STAGE_LABELS } from "./PipelineStepper";
import FrameEditor from "./FrameEditor";
import ReviewFindings from "./ReviewFindings";
import SlideRegenView from "./SlideRegenView";
import PipelineTemplatePicker from "./PipelineTemplatePicker";
import { ExplicitRoleAwareTemplateFill } from "../RoleAwareTemplateFill";
import { pipelineRoleDownloadCurrent } from "./pipeline-role-guard";
import { useTemplateFillReview } from "../TemplateFillReview";
import { chooseRawTemplate, pipelineTemplateFailureCategory, resolveTemplateForDownload, type PipelineLibraryActions, type PipelineTemplateChoice, type PipelineTemplateFailureCategory } from "./template-choice";
import { PipelineSlideEditor } from "./pipeline-slide-editor";
import PipelineRepositoryPanel from "./PipelineRepositoryPanel";
import { isObjectiveRevisionCurrent, makeObjectiveDraft, objectiveGenerationResult, recordPipelineDiagnostic, selectedObjectiveTexts, validateHomework, type ObjectiveDraft } from "./pipeline-objectives";
import { AppCheckbox } from "@/app/components/ui/AppFormField";

const PIPELINE_URL = "/api/presentations/pipeline";
const PIPELINE_STATE_KEY = "ta-pres-pipeline-state";
const PIPELINE_CONTEXT_KEY = "ta-pres-pipeline-context-text";
const PIPELINE_SOURCES_KEY = "ta-pres-pipeline-sources";
const PIPELINE_AUTODL_FINGERPRINT_KEY = "ta-pres-pipeline-autodl-fingerprint";
const PIPELINE_REGEN_OPEN_KEY = "ta-pres-pipeline-regen-open";

function subscribeNoop(): () => void {
  return () => {};
}

// The ONE save path: the manual button and the completion auto-download both
// call this. With a template selected (shared ta-ppt-template-file-id) the
// deck is written into it through fillDeckTemplateFileAction, which can REFUSE
// (slide-count fit report) - that refusal is RETURNED as a worded string, never
// thrown or swallowed. Returns null on success. The auto path only ever calls
// this with no template (Fork B1).
async function downloadDeckPptx(deck: DeckContent, templateFileId: string, isCurrent: () => boolean = () => true, reviewFill?: ReturnType<typeof useTemplateFillReview>["fill"]): Promise<string | null> {
  let buffer: ArrayBuffer;
  if (chooseDeckDownloadPlan(templateFileId) === "template") {
    const templateDeck = {
      presentationTitle: deck.presentationTitle,
      slides: deck.slides,
    };
    const result = reviewFill ? await reviewFill(templateFileId, templateDeck, isCurrent) : await fillDeckTemplateFileAction(templateFileId, templateDeck);
    if ("error" in result) return result.error;
    buffer = base64ToArrayBuffer(result.base64);
  } else {
    const { serializeDeckToPptx } = await import("@/lib/presentations/deck-file");
    buffer = await serializeDeckToPptx(deck);
  }
  if (!isCurrent()) return "The deck or its inputs changed while preparing the download. Review and try again.";
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = deckDownloadFilename(deck.presentationTitle);
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
  return null;
}

const pipelineLibraryActions: PipelineLibraryActions = {
  getLibrary: getPowerPointTemplateLibraryAction,
  reuseLibrary: reusePowerPointTemplateLibraryAction,
};

function recordTemplateDownload(kind: PipelineTemplateChoice["kind"], phase: "resolve" | "fill", started: number, code?: PipelineTemplateFailureCategory | "PPT_DOWNLOAD_ERROR") {
  if (kind === "own") return;
  recordSessionDiagnosticEntry({
    at: new Date().toISOString(), surface: "templates",
    operation: `pipeline_template_${kind}_${phase}`,
    label: kind === "library" ? "Saved PowerPoint library download" : "Uploaded PowerPoint download",
    institution: "", course: "", outcome: code ? "failure" : "success",
    durationMs: Math.max(0, Date.now() - started),
    ...(code ? { error: code, code } : {}),
  });
}

// The route-op each auto-runnable stage maps to (S6.6's inverse table,
// panel-logic.ts's OP_TO_STAGE, restated here from the stage's side since
// this is the caller deciding HOW to run a stage, not reducing its response).
// "sources"/"standard"/"polish" are deliberately absent - they are dispatched
// by their own mechanism, never through this table (I1).
const STAGE_TO_OP: Partial<Record<StageId, Exclude<PipelineOp, "regen-slide" | "objectives">>> = {
  outline: "outline",
  frame: "frame-suggest",
  activities: "activities",
  plan: "plan",
  deck: "deck",
  reviewInfoFlow: "review-infoflow",
  reviewVisual: "review-visual",
};

async function callPipelineRoute(
  op: Exclude<PipelineOp, "regen-slide" | "objectives">,
  state: PipelineState,
  contextText: string,
  objectives: string[]
): Promise<PipelineState> {
  const request = buildPipelineRequest(op, state, contextText, { objectives });
  const res = await fetch(PIPELINE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  const body = await res.json().catch(() => undefined);
  return reducePipelineResponse(op, res.status, body, state);
}

// S6.7 gap closer (S6.7-flagged): the checklist each review stage's
// deterministic pass runs against, matching the stage's own route op.
const REVIEW_STAGE_CHECKLIST: Record<"reviewInfoFlow" | "reviewVisual", Checklist> = {
  reviewInfoFlow: INFO_FLOW_CHECKLIST,
  reviewVisual: VISUAL_CHECKLIST,
};

/**
 * Runs one review stage (reviewInfoFlow/reviewVisual): POSTs the LLM route
 * op exactly as before, then - only on a genuine success (the stage lands
 * "done" with an LLM ChecklistResult) - ALSO runs the matching deterministic
 * checklist locally (pure, no fetch) against the current deck and merges the
 * two via `buildMergedReview` (review-merge.ts's
 * mergeWithDeterministicChecklist) so the stored artifact's `ranItemIds` is a
 * completeness receipt for the WHOLE checklist, not just the llm half. A
 * failed/malformed route response is left exactly as `reducePipelineResponse`
 * produced it (the stage marked "error") - never merged as if it were a
 * success.
 */
async function runReviewStage(
  stage: "reviewInfoFlow" | "reviewVisual",
  op: Extract<PipelineOp, "review-infoflow" | "review-visual">,
  state: PipelineState,
  contextText: string,
  objectives: string[]
): Promise<PipelineState> {
  const next = await callPipelineRoute(op, state, contextText, objectives);
  if (next[stage].status !== "done") return next;
  const llmResult = next[stage].artifact;
  if (!llmResult) return next;
  const merged = buildMergedReview(REVIEW_STAGE_CHECKLIST[stage], state.deck.artifact, llmResult);
  return applyStageEdit(next, stage, merged);
}

/** Runs one stage against `state`, returning the next state. "sources" is a no-op here (user-commit gate). */
async function runStage(stage: StageId, state: PipelineState, contextText: string, objectives: string[]): Promise<PipelineState> {
  if (stage === "sources") return state;
  if (stage === "standard") {
    const deck = state.deck.artifact;
    if (!deck) return state;
    return applyStageEdit(state, "standard", checkDeckStandard(deck, DECK_STANDARD_V1));
  }
  if (stage === "polish") {
    const deck = state.deck.artifact;
    if (!deck) return state;
    return applyStageEdit(state, "polish", polishDeck(deck));
  }
  if (stage === "reviewInfoFlow") return runReviewStage(stage, "review-infoflow", state, contextText, objectives);
  if (stage === "reviewVisual") return runReviewStage(stage, "review-visual", state, contextText, objectives);
  const op = STAGE_TO_OP[stage];
  if (!op) return state;
  return callPipelineRoute(op, state, contextText, objectives);
}

export default function PipelineTab() {
  const { fill: reviewFill, dialog: fillDialog } = useTemplateFillReview();
  const [pipelineState, setRawPipelineState] = usePersistedJSON<PipelineState>(
    PIPELINE_STATE_KEY,
    createInitialPipelineState()
  );
  const pipelineRevision = useRef(0);
  const setPipelineState = useCallback((value: PipelineState | ((previous: PipelineState) => PipelineState)) => {
    pipelineRevision.current += 1;
    setRawPipelineState(value);
  }, [setRawPipelineState]);
  const operationLock = useRef(false);
  const [pipelineError, setPipelineError] = useState("");
  const [contextText, setContextText] = usePersistedJSON<string>(PIPELINE_CONTEXT_KEY, "");
  const [homework, setHomework] = usePersistedJSON<string>("ta-pres-pipeline-homework", "");
  const homeworkRef = useRef(homework);
  const [generatedForHomework, setGeneratedForHomework] = usePersistedJSON<string>("ta-pres-pipeline-objectives-homework", "");
  const [objectiveDrafts, setObjectiveDrafts] = usePersistedJSON<ObjectiveDraft[]>("ta-pres-pipeline-objective-drafts", []);
  const [appliedObjectives, setAppliedObjectives] = usePersistedJSON<string[]>("ta-pres-pipeline-applied-objectives", []);
  const objectiveRevision = useRef(0);
  const [objectiveBusy, setObjectiveBusy] = useState(false);
  const [objectiveError, setObjectiveError] = useState("");
  const [sourcesDraft, setSourcesDraft] = usePersistedJSON<PresentationSource[]>(PIPELINE_SOURCES_KEY, []);
  const sourcesDirty = sourcesHaveUncommittedChanges(sourcesDraft, pipelineState);
  const [activeStage, setActiveStage] = useState<StageId>("sources");
  const [runningStage, setRunningStage] = useState<StageId | null>(null);
  const [runningToEnd, setRunningToEnd] = useState(false);
  const [askInstruction, setAskInstruction] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const [askOutcome, setAskOutcome] = useState<{ severity: "warning" | "error"; text: string } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [roleDownloading, setRoleDownloading] = useState(false);
  const downloadLock = useRef(false);
  const roleSnapshot = useRef<{ revision: number; selection: number } | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [templateResolutionPending, setTemplateResolutionPending] = useState(false);
  const templatePendingRef = useRef(false);
  const [autoDlFingerprint, setAutoDlFingerprint] = usePersistedJSON<string>(PIPELINE_AUTODL_FINGERPRINT_KEY, "");
  const autoDownloadInFlight = useRef(false);
  const [autoDownloadWake, setAutoDownloadWake] = useState(0);
  const [templateFileId, setTemplateFileId] = useSelectedDeckTemplateFileId();
  const [templateChoice, setTemplateChoice] = useState<PipelineTemplateChoice>(() => chooseRawTemplate(templateFileId, "Uploaded PowerPoint"));
  const templateChoiceRef = useRef(templateChoice);
  const templateChoiceGeneration = useRef(0);
  const startRoleDownload = useCallback(() => {
    if (downloadLock.current || operationLock.current || templatePendingRef.current || sourcesDirty || pipelineState.deck.status !== "done" || templateChoiceRef.current.kind !== "library") return false;
    downloadLock.current = true;
    roleSnapshot.current = { revision: pipelineRevision.current, selection: templateChoiceGeneration.current };
    setRoleDownloading(true);
    return true;
  }, [sourcesDirty, pipelineState.deck.status]);
  const finishRoleDownload = useCallback(() => { downloadLock.current = false; roleSnapshot.current = null; setRoleDownloading(false); }, []);
  const roleDownloadCurrent = useCallback(() => {
    return pipelineRoleDownloadCurrent(roleSnapshot.current, pipelineRevision.current, templateChoiceGeneration.current, templatePendingRef.current, templateChoiceRef.current.kind);
  }, []);
  const [regenOpen, setRegenOpen] = usePersistedJSON<boolean>(PIPELINE_REGEN_OPEN_KEY, false);
  // Hydration guard: the persisted open flag must not choose the first paint.
  // false on the server / first render, true once mounted on the client.
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);

  // Auto-download once when the pipeline completes. The fingerprint is
  // persisted AFTER a successful download so a re-render or reload of the same
  // completed deck never fires again; a new run (different deck) does.
  // FORK B1: with a template selected the auto-download is SUPPRESSED - a
  // templated download is a server action that can refuse (slide-count), so it
  // is never auto-fired; the user downloads manually.
  useEffect(() => {
    if (templateChoice.kind !== "own" || sourcesDirty || templateResolutionPending || autoDownloadInFlight.current) return;
    const decision = shouldAutoDownloadDeck(pipelineState, autoDlFingerprint);
    const deck = pipelineState.deck.artifact;
    if (!decision.download || decision.fingerprint === null || !deck) return;
    autoDownloadInFlight.current = true;
    const fingerprint = decision.fingerprint;
    const revision = pipelineRevision.current;
    const selectionGeneration = templateChoiceGeneration.current;
    downloadDeckPptx(deck, "", () => revision === pipelineRevision.current && selectionGeneration === templateChoiceGeneration.current && !templatePendingRef.current && templateChoiceRef.current.kind === "own").then((reason) => { if (reason) setDownloadError(reason); else setAutoDlFingerprint(fingerprint); }).catch(() => setDownloadError("Could not build the .pptx")).finally(() => { autoDownloadInFlight.current = false; if (shouldWakeAutoDownload(revision, pipelineRevision.current) || selectionGeneration !== templateChoiceGeneration.current) setAutoDownloadWake((value) => value + 1); });
  }, [pipelineState, autoDlFingerprint, setAutoDlFingerprint, templateChoice, sourcesDirty, templateResolutionPending, autoDownloadWake]);

  async function runOneStage(stage: StageId) {
    if (operationLock.current) return;
    if (sourcesDirty) { setPipelineError("Commit your source changes before running the pipeline."); return; }
    if (!canRunStage(pipelineState, stage)) { setPipelineError("Complete the required earlier stages before running this stage."); return; }
    operationLock.current = true; setPipelineError("");
    setRegenOpen(false); // a stale open flag must not re-open the sub-view later
    setRunningStage(stage);
    const objectiveRevisionAtStart = objectiveRevision.current;
    const revision = pipelineRevision.current;
    try {
      const next = await runStage(stage, pipelineState, contextText, appliedObjectives);
      if (revision !== pipelineRevision.current || !isObjectiveRevisionCurrent(objectiveRevisionAtStart, objectiveRevision.current)) { setPipelineError("Inputs changed while this stage was running. Your edits were kept; run the stage again."); return; }
      setPipelineState(next);
    } catch {
      setPipelineError("Could not run this stage. Check its inputs and try again.");
    } finally {
      operationLock.current = false;
      setRunningStage(null);
    }
  }

  async function handleRunToEnd() {
    if (operationLock.current) return;
    if (sourcesDirty) { setPipelineError("Commit your source changes before running the pipeline."); return; }
    operationLock.current = true; setPipelineError("");
    setRegenOpen(false);
    setRunningToEnd(true);
    const objectiveRevisionAtStart = objectiveRevision.current;
    let revision = pipelineRevision.current;
    try {
      let current = pipelineState;
      // Bounded by the stage count - the invalidation graph is a DAG
      // (pipeline.ts), so a full pass can visit each stage at most once per
      // loop iteration; this guard is a last-resort safety net, not the
      // expected exit.
      for (let guard = 0; guard <= ALL_STAGE_IDS.length; guard++) {
        const frontier = runToEnd(current);
        // "sources" never auto-runs (I1: a user-commit gate) - if it is the
        // only thing left, everything downstream is blocked on the
        // instructor's own action, so stop rather than spin.
        const runnable = frontier.filter((stage) => stage !== "sources");
        if (runnable.length === 0) { if (frontier.includes("sources")) setPipelineError("Commit sources before running the pipeline."); break; }
        for (const stage of runnable) {
          setRunningStage(stage);
          current = await runStage(stage, current, contextText, appliedObjectives);
          if (revision !== pipelineRevision.current || !isObjectiveRevisionCurrent(objectiveRevisionAtStart, objectiveRevision.current)) { setPipelineError("Inputs changed while the pipeline was running. Your edits were kept; run it again."); return; }
          setPipelineState(current);
          revision = pipelineRevision.current;
          if (current[stage].status === "error") {
            setActiveStage(stage);
            setPipelineError(`${STAGE_LABELS[stage]} failed. Review the stage and try again.`);
            return; // stop the fan-out on a failure (finally below still fires)
          }
        }
      }
    } catch {
      setPipelineError("Could not continue the pipeline. Check the current stage and try again.");
    } finally {
      operationLock.current = false;
      setRunningStage(null);
      setRunningToEnd(false);
    }
  }

  async function handleGenerateObjectives() {
    const validation = validateHomework(homework);
    if (validation) { setObjectiveError(validation); recordPipelineDiagnostic("pipeline_objective_generation", "failure", 0, 0, 0, "INVALID_INPUT"); return; }
    setObjectiveBusy(true);
    setObjectiveError("");
    const sourceAtStart = homework;
    const started = Date.now();
    try {
      const request = buildPipelineRequest("objectives", pipelineState, contextText, { homework: sourceAtStart });
      const response = await fetch(PIPELINE_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) });
      const body: unknown = await response.json().catch(() => undefined);
      const raw = typeof body === "object" && body !== null ? body as { status?: unknown; op?: unknown; objectives?: unknown } : null;
      const objectives = response.status === 200 && raw?.status === "ok" && raw.op === "objectives" && Array.isArray(raw.objectives) && raw.objectives.every((value) => typeof value === "string") ? raw.objectives as string[] : null;
      const result = objectiveGenerationResult(sourceAtStart, homeworkRef.current, objectives);
      if (result.kind === "success") {
        setObjectiveDrafts(makeObjectiveDraft(result.objectives));
        setGeneratedForHomework(sourceAtStart);
        recordPipelineDiagnostic("pipeline_objective_generation", "success", Date.now() - started, result.objectives.length);
      } else {
        const stale = result.kind === "stale";
        setObjectiveError(stale ? "Homework changed while objectives were generating. Generate again for the current homework." : "Could not generate a usable objective checklist. Your previous checklist and homework are unchanged; retry.");
        recordPipelineDiagnostic("pipeline_objective_generation", "failure", Date.now() - started, 0, 0, stale ? "STALE" : "MODEL_RESPONSE");
      }
    } catch {
      setObjectiveError("Could not generate a usable objective checklist. Your previous checklist and homework are unchanged; retry.");
      recordPipelineDiagnostic("pipeline_objective_generation", "failure", Date.now() - started, 0, 0, "NETWORK");
    } finally { setObjectiveBusy(false); }
  }

  function applyObjectives() {
    const selected = selectedObjectiveTexts(objectiveDrafts);
    if (!selected.length) { setObjectiveError("Select or edit at least one objective before applying."); return; }
    const unchanged = JSON.stringify(selected) === JSON.stringify(appliedObjectives);
    if (!unchanged) objectiveRevision.current += 1;
    setAppliedObjectives(selected);
    const invalidated = unchanged ? 0 : countObjectiveDependents(pipelineState);
    if (!unchanged) setPipelineState((previous) => invalidateObjectiveDependents(previous));
    setObjectiveError("");
    recordPipelineDiagnostic("pipeline_objectives_apply", "success", 0, selected.length, invalidated);
  }

  function clearObjectives() {
    const invalidated = appliedObjectives.length ? countObjectiveDependents(pipelineState) : 0;
    if (appliedObjectives.length) objectiveRevision.current += 1;
    if (appliedObjectives.length) setPipelineState((previous) => invalidateObjectiveDependents(previous));
    setAppliedObjectives([]);
    recordPipelineDiagnostic("pipeline_objectives_clear", "success", 0, 0, invalidated);
  }

  function commitSources() {
    setRegenOpen(false);
    setPipelineState((prev) => applyStageEdit(prev, "sources", sourcesDraft));
  }

  async function handleApplyToDeck() {
    const deck = pipelineState.deck.artifact;
    if (sourcesDirty) { setAskOutcome({ severity: "warning", text: "Commit your source changes before applying changes to the deck." }); return; }
    if (!deck || pipelineState.deck.status !== "done" || askInstruction.trim() === "" || operationLock.current) return;
    operationLock.current = true;
    const revision = pipelineRevision.current;
    setAskBusy(true);
    setAskOutcome(null);
    try {
      const res = await fetch("/api/decks/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction: askInstruction, slides: deck.slides }),
      });
      const body: unknown = await res.json().catch(() => undefined);
      const outcome = reduceAskResponse(res.status, body);
      if (revision !== pipelineRevision.current) { setAskOutcome({ severity: "warning", text: "The deck or its inputs changed. Your edits were kept; apply the instruction again." }); return; }
      if (outcome.phase === "ok") {
        setPipelineState((prev) =>
          applyStageEdit(prev, "deck", { presentationTitle: deck.presentationTitle, slides: outcome.slides })
        );
        setAskInstruction("");
        setAskOutcome(null);
      } else if (outcome.phase === "refused") {
        setAskOutcome({ severity: "warning", text: outcome.reason });
      } else {
        setAskOutcome({ severity: "error", text: outcome.message });
      }
    } catch {
      setAskOutcome({ severity: "error", text: "Could not apply the instruction. Try again." });
    } finally {
      operationLock.current = false;
      setAskBusy(false);
    }
  }

  async function handleDownload() {
    if (downloadLock.current) return;
    const deck = pipelineState.deck.artifact;
    if (sourcesDirty) { setDownloadError("Commit your source changes before downloading the deck."); return; }
    if (!deck) return;
    if (pipelineState.deck.status !== "done") { setDownloadError("The deck is out of date. Regenerate it before downloading."); return; }
    if (templateResolutionPending) {
      setDownloadError("Wait for the template selection to finish before downloading.");
      return;
    }
    downloadLock.current = true; setDownloading(true);
    setDownloadError(null);
    const revision = pipelineRevision.current;
    const selectionGeneration = templateChoiceGeneration.current;
    const choiceAtStart = templateChoiceRef.current;
    const started = Date.now();
    let phase: "resolve" | "fill" = "resolve";
    try {
      const resolution = await resolveTemplateForDownload(choiceAtStart, pipelineLibraryActions);
      if (revision !== pipelineRevision.current) { setDownloadError("The deck or its inputs changed while preparing the download. Review and try again."); return; }
      if (templateChoiceGeneration.current !== selectionGeneration) {
        recordTemplateDownload(choiceAtStart.kind, phase, started, "PPT_SELECTION");
        setDownloadError("The template selection changed while preparing the download. Choose the effective template again and retry.");
        return;
      }
      if ("error" in resolution) {
        recordTemplateDownload(choiceAtStart.kind, phase, started, pipelineTemplateFailureCategory(resolution.error.error, resolution.error.code, phase));
        setDownloadError(resolution.error.error);
        return;
      }
      recordTemplateDownload(choiceAtStart.kind, phase, started);
      phase = "fill";
      const refusal = await downloadDeckPptx(deck, resolution.source.sourceFileId, () => revision === pipelineRevision.current && selectionGeneration === templateChoiceGeneration.current && !templatePendingRef.current, reviewFill);
      recordTemplateDownload(choiceAtStart.kind, phase, started, refusal === null ? undefined : pipelineTemplateFailureCategory(refusal));
      if (refusal !== null) setDownloadError(refusal);
    } catch {
      recordTemplateDownload(choiceAtStart.kind, phase, started, "PPT_DOWNLOAD_ERROR");
      setDownloadError("Could not build the .pptx");
    } finally {
      downloadLock.current = false;
      setDownloading(false);
    }
  }

  function addPlanEntry(role: SlidePlanEntry["role"]) {
    const plan = pipelineState.plan.artifact ?? { entries: [] };
    const entry: SlidePlanEntry =
      role === "content"
        ? { role: "content", dominantClaim: "" }
        : { role, dominantClaim: "", predictionId: `pred-${plan.entries.length + 1}` };
    setPipelineState((prev) => applyStageEdit(prev, "plan", { entries: [...plan.entries, entry] }));
  }

  function updatePlanEntry(index: number, patch: Partial<SlidePlanEntry>) {
    const plan = pipelineState.plan.artifact;
    if (!plan) return;
    const entries = plan.entries.map((e, i) => (i === index ? ({ ...e, ...patch } as SlidePlanEntry) : e));
    setPipelineState((prev) => applyStageEdit(prev, "plan", { entries }));
  }

  function removePlanEntry(index: number) {
    const plan = pipelineState.plan.artifact;
    if (!plan) return;
    setPipelineState((prev) =>
      applyStageEdit(prev, "plan", { entries: plan.entries.filter((_, i) => i !== index) })
    );
  }

  const busy = runningStage !== null || runningToEnd || askBusy || roleDownloading;

  if (mounted && regenOpen && pipelineState.deck.status === "done") {
    return (
      <>{fillDialog}
      <SlideRegenView
        pipelineState={pipelineState}
        setPipelineState={setPipelineState}
        contextText={contextText}
        appliedObjectives={appliedObjectives}
        sourcesDirty={sourcesDirty}
        onBack={() => setRegenOpen(false)}
      />
      </>
    );
  }

  return (
    <Box style={{ display: "grid", gap: "var(--space-6)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
      {fillDialog}
      <TabHeader
        eyebrow="Presentations"
        title="Slide Deck Pipeline"
        subtitle="Work through the pipeline stages, edit the results, or run to the end. Some stages become available after their prerequisites are complete."
      />

      <Box style={{ display: "grid", gap: "var(--space-3)", alignItems: "center", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
        <Button variant="contained" onClick={handleRunToEnd} disabled={busy} sx={{ textTransform: "none" }}>
          {runningToEnd ? "Running to end..." : "Run to end"}
        </Button>
        {runningStage && <Typography variant="body2">Running: {STAGE_LABELS[runningStage]}</Typography>}
      </Box>

      <PipelineStepper state={pipelineState} activeStage={activeStage} onSelectStage={setActiveStage} />
      {pipelineError && <Alert severity="warning" role="status">{pipelineError}</Alert>}
      {sourcesDirty && <Alert severity="warning">Source changes are not committed. Commit sources before running or downloading the deck.</Alert>}

      <Card variant="outlined" role="tabpanel" id="pipeline-stage-panel" aria-labelledby={`pipeline-stage-tab-${activeStage}`}>
        <CardContent style={{ display: "grid", gap: "var(--space-4)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
          <Typography variant="h6">{STAGE_LABELS[activeStage]}</Typography>
          <Divider />

          {activeStage === "sources" && (
            <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
              <SourcesEditor
                text={contextText}
                onTextChange={(value) => { if (value !== contextText) setPipelineState(invalidateContextDependents); setContextText(value); }}
                sources={sourcesDraft}
                onSourcesChange={(value) => { pipelineRevision.current += 1; setSourcesDraft(value); }}
              />
              <Divider />
              <Typography variant="subtitle1">Student learning objectives</Typography>
              <Typography variant="body2" color="text.secondary">Paste homework separately. Generated objectives are suggestions to guide lesson creation, not proof students have mastered them.</Typography>
              <TextField label="Paste homework" multiline minRows={5} value={homework} onChange={(event) => { homeworkRef.current = event.target.value; setHomework(event.target.value); }} error={homework.length > 20_000} helperText={homework.length > 20_000 ? "Homework must be 20,000 characters or fewer." : `${homework.length}/20,000`} />
              <Button variant="outlined" onClick={handleGenerateObjectives} loading={objectiveBusy} loadingPosition="start" disabled={objectiveBusy || !homework.trim() || homework.length > 20_000} sx={{ textTransform: "none", justifySelf: "start" }}>{objectiveBusy ? "Generating objectives..." : "Generate objective suggestions"}</Button>
              {generatedForHomework && generatedForHomework !== homework && <Alert severity="warning">Homework changed. These suggestions are outdated; regenerate them. Applied objectives remain active until you replace or clear them.</Alert>}
              {objectiveError && <Alert severity="error">{objectiveError}</Alert>}
              {objectiveDrafts.length > 0 && <>
                <Typography variant="caption" color="text.secondary">Generated suggestions. Select and edit the objectives to apply.</Typography>
                {objectiveDrafts.map((draft, index) => <Box key={draft.id} style={{ display: "grid", alignItems: "center", gap: "var(--space-2)", gridAutoFlow: "column", gridTemplateColumns: "auto minmax(0, 1fr) auto", justifyContent: "start" }}>
                  <AppCheckbox aria-label={`Use objective ${index + 1}`} type="checkbox" checked={draft.selected} onChange={(event) => setObjectiveDrafts((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, selected: event.target.checked } : item))} />
                  <TextField fullWidth size="small" label={`Objective ${index + 1}`} value={draft.text} onChange={(event) => setObjectiveDrafts((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, text: event.target.value } : item))} />
                  <Button onClick={() => setObjectiveDrafts((items) => items.filter((_, itemIndex) => itemIndex !== index))}>Remove</Button>
                </Box>)}
                <Button variant="contained" onClick={applyObjectives} disabled={objectiveBusy || busy} sx={{ justifySelf: "start" }}>Apply selected</Button>
              </>}
              {appliedObjectives.length > 0 && <Button variant="outlined" onClick={clearObjectives} disabled={objectiveBusy || busy} sx={{ justifySelf: "start" }}>Clear applied objectives</Button>}
              {appliedObjectives.length > 0 && <Alert severity="success">Applied objectives ({appliedObjectives.length}): {appliedObjectives.join("; ")}</Alert>}
              <Button
                variant="contained"
                onClick={commitSources}
                sx={{ textTransform: "none", justifySelf: "start" }}
              >
                Commit sources
              </Button>
            </Box>
          )}

          {activeStage === "outline" && (
            <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
              <TextField
                label="Outline (markdown)"
                multiline
                rows={10}
                fullWidth
                value={pipelineState.outline.artifact?.markdown ?? ""}
                onChange={(e) =>
                  setPipelineState((prev) => applyStageEdit(prev, "outline", { markdown: e.target.value }))
                }
              />
              <Button
                variant="outlined"
                onClick={() => runOneStage("outline")}
                disabled={busy}
                sx={{ textTransform: "none", justifySelf: "start" }}
              >
                Generate outline
              </Button>
            </Box>
          )}

          {activeStage === "activities" && (
            <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
              <TextField
                label="Activity ideas (one per line)"
                multiline
                rows={6}
                fullWidth
                value={(pipelineState.activities.artifact?.ideas ?? []).join("\n")}
                onChange={(e) =>
                  setPipelineState((prev) =>
                    applyStageEdit(prev, "activities", {
                      ideas: e.target.value.split("\n").filter((line) => line.trim().length > 0),
                    })
                  )
                }
              />
              <Button
                variant="outlined"
                onClick={() => runOneStage("activities")}
                disabled={busy}
                sx={{ textTransform: "none", justifySelf: "start" }}
              >
                Generate activities
              </Button>
            </Box>
          )}

          {activeStage === "frame" && (
            <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
              <FrameEditor
                // Remounts (re-seeding the draft) whenever the COMMITTED
                // frame changes underneath - e.g. "Suggest a frame via AI"
                // landing - instead of FrameEditor syncing state from a prop
                // in an effect (see that component's own comment).
                key={JSON.stringify(pipelineState.frame.artifact)}
                frame={pipelineState.frame.artifact}
                onCommit={(next) => setPipelineState((prev) => applyStageEdit(prev, "frame", next))}
              />
              <Button
                variant="outlined"
                onClick={() => runOneStage("frame")}
                disabled={busy}
                sx={{ textTransform: "none", justifySelf: "start" }}
              >
                Suggest a frame via AI
              </Button>
            </Box>
          )}

          {activeStage === "plan" && (
            <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
              {(pipelineState.plan.artifact?.entries ?? []).map((entry, idx) => (
                <Box key={idx} style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "column", gridTemplateColumns: "auto minmax(0, 1fr) auto auto", justifyContent: "start" }}>
                  <TextField
                    select
                    label="Role"
                    size="small"
                    value={entry.role}
                    onChange={(e) => updatePlanEntry(idx, { role: e.target.value as SlidePlanEntry["role"] })}
                    style={{ minWidth: 140 }}
                  >
                    <MenuItem value="content">Content</MenuItem>
                    <MenuItem value="prediction">Prediction</MenuItem>
                    <MenuItem value="answer">Answer</MenuItem>
                  </TextField>
                  <TextField
                    label="Dominant claim"
                    size="small"
                    fullWidth
                    value={entry.dominantClaim}
                    onChange={(e) => updatePlanEntry(idx, { dominantClaim: e.target.value })}
                  />
                  {entry.role !== "content" && (
                    <TextField
                      label="Prediction id"
                      size="small"
                      value={entry.predictionId}
                      onChange={(e) => updatePlanEntry(idx, { predictionId: e.target.value })}
                    />
                  )}
                  <Button size="small" onClick={() => removePlanEntry(idx)} sx={{ textTransform: "none" }}>
                    Remove
                  </Button>
                </Box>
              ))}
              <Box style={{ display: "grid", gap: "var(--space-2)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
                <Button size="small" variant="outlined" onClick={() => addPlanEntry("content")} sx={{ textTransform: "none" }}>
                  Add content slide
                </Button>
                <Button size="small" variant="outlined" onClick={() => addPlanEntry("prediction")} sx={{ textTransform: "none" }}>
                  Add prediction
                </Button>
                <Button size="small" variant="outlined" onClick={() => addPlanEntry("answer")} sx={{ textTransform: "none" }}>
                  Add answer
                </Button>
              </Box>
              <Box style={{ display: "grid", gap: "var(--space-2)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
                <Button variant="outlined" onClick={() => runOneStage("plan")} disabled={busy} sx={{ textTransform: "none" }}>
                  Generate plan
                </Button>
              </Box>
              {pipelineState.plan.artifact && (
                <ReviewFindings
                  ranComplete
                  emptyLabel="The plan is well-formed."
                  items={validateSlidePlan(pipelineState.plan.artifact).map((v) => ({
                    slideIndex: v.index,
                    message: v.detail,
                  }))}
                />
              )}
            </Box>
          )}

          {activeStage === "deck" && (
            <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
              <PipelineSlideEditor state={pipelineState} setState={setPipelineState} templateSelected={templateChoice.kind !== "own"} disabled={busy || downloading} onSaved={(invalidated) => recordPipelineDiagnostic("pipeline_slide_save", "success", 0, 1, invalidated)} />
              <Divider />
              <PipelineTemplatePicker
                effectiveChoice={templateChoice}
                rawTemplateFileId={templateFileId}
                onRawTemplateFileIdChange={setTemplateFileId}
                onChoiceChange={(choice) => {
                  templateChoiceRef.current = choice;
                  templateChoiceGeneration.current += 1;
                  setTemplateChoice(choice);
                }}
                onResolutionPendingChange={(pending) => { templatePendingRef.current = pending; if (pending) templateChoiceGeneration.current += 1; setTemplateResolutionPending(pending); }}
                disabled={downloading || roleDownloading}
              />
              {templateChoice.kind !== "own" && (
                <Alert severity="info" variant="outlined">
                  A template is selected, so the deck is not downloaded automatically. Use Download .pptx to apply it.
                </Alert>
              )}
              <Box style={{ display: "grid", gap: "var(--space-2)", gridAutoFlow: "column", gridAutoColumns: "minmax(0, max-content)", justifyContent: "start" }}>
                <Button variant="outlined" onClick={() => runOneStage("deck")} disabled={busy} sx={{ textTransform: "none" }}>
                  Generate deck
                </Button>
                <Button
                  variant="outlined"
                  onClick={handleDownload}
                  loading={downloading}
                  loadingPosition="start"
                  disabled={downloading || roleDownloading || templateResolutionPending || !pipelineState.deck.artifact || pipelineState.deck.status !== "done"}
                  sx={{ textTransform: "none" }}
                >
                  {downloading ? "Preparing .pptx..." : "Download .pptx"}
                </Button>
              </Box>
              {templateChoice.kind === "library" && pipelineState.deck.status === "done" && pipelineState.deck.artifact && <ExplicitRoleAwareTemplateFill libraryId={templateChoice.libraryId} sourceFileId={templateChoice.sourceFileId} title={pipelineState.deck.artifact.presentationTitle} slides={pipelineState.deck.artifact.slides} disabled={busy || downloading || sourcesDirty || templateResolutionPending} onStart={startRoleDownload} onEnd={finishRoleDownload} isCurrent={roleDownloadCurrent} />}
              {downloadError && <Alert severity="error">{downloadError}</Alert>}
              {pipelineState.deck.status === "stale" && <Alert severity="warning">Inputs changed. Existing slides are kept for review; regenerate the deck before downloading.</Alert>}

              <SlideDeckPreview slides={pipelineState.deck.artifact?.slides ?? []} />
              <PipelineRepositoryPanel
                input={pipelineState.deck.status === "done" && pipelineState.deck.artifact ? {
                  deck: pipelineState.deck.artifact,
                  context: { text: contextText, sources: pipelineState.sources.artifact ?? [], objectives: appliedObjectives },
                  includeContext: false,
                  templateSelected: templateChoice.kind !== "own",
                  templateChoice,
                } : null}
                disabled={busy || downloading || templateResolutionPending}
              />

              {pipelineState.deck.status === "done" && (
                <>
                  <Divider />
                  <Typography variant="subtitle2">Regenerate a slide</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Rewrite one slide from an instruction and compare it with the current slide before keeping it.
                  </Typography>
                  <Button
                    variant="outlined"
                    onClick={() => setRegenOpen(true)}
                    disabled={busy}
                    sx={{ textTransform: "none", justifySelf: "start" }}
                  >
                    Regenerate a slide
                  </Button>
                  <Divider />
                  <Typography variant="subtitle2">Apply a change to the whole deck</Typography>
                  <Box style={{ display: "grid", gap: "var(--space-2)", alignItems: "center", gridAutoFlow: "column", gridTemplateColumns: "minmax(0, 1fr) auto", justifyContent: "start" }}>
                    <TextField
                      label="Instruction"
                      size="small"
                      fullWidth
                      value={askInstruction}
                      onChange={(e) => setAskInstruction(e.target.value)}
                    />
                    <Button
                      variant="outlined"
                      onClick={handleApplyToDeck}
                      disabled={busy || askInstruction.trim() === ""}
                      sx={{ textTransform: "none" }}
                    >
                      {askBusy ? "Applying..." : "Apply"}
                    </Button>
                  </Box>
                  {askOutcome && <Alert severity={askOutcome.severity}>{askOutcome.text}</Alert>}
                </>
              )}
            </Box>
          )}

          {activeStage === "standard" && (
            <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
              <Button
                variant="outlined"
                onClick={() => runOneStage("standard")}
                disabled={busy || !pipelineState.deck.artifact}
                sx={{ textTransform: "none", justifySelf: "start" }}
              >
                Run standard check
              </Button>
              {!pipelineState.deck.artifact && <Alert severity="info">Generate the deck first.</Alert>}
              <ReviewFindings
                ranComplete={pipelineState.standard.status === "done"}
                items={(pipelineState.standard.artifact?.violations ?? []).map((v) => ({
                  slideIndex: v.slideIndex >= 0 ? v.slideIndex : undefined,
                  message: v.detail,
                }))}
              />
            </Box>
          )}

          {(activeStage === "reviewInfoFlow" || activeStage === "reviewVisual") && (
            <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
              <Button
                variant="outlined"
                onClick={() => runOneStage(activeStage)}
                disabled={busy || !pipelineState.deck.artifact}
                sx={{ textTransform: "none", justifySelf: "start" }}
              >
                {activeStage === "reviewInfoFlow" ? "Run info-flow review" : "Run visual review"}
              </Button>
              {!pipelineState.deck.artifact && <Alert severity="info">Generate the deck first.</Alert>}
              <ReviewFindings
                ranComplete={pipelineState[activeStage].status === "done"}
                items={(pipelineState[activeStage].artifact?.findings ?? []).map((f) => ({
                  slideIndex: f.slideIndex,
                  message: f.message,
                }))}
              />
            </Box>
          )}

          {activeStage === "polish" && (
            <Box style={{ display: "grid", gap: "var(--space-3)", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
              <Button
                variant="outlined"
                onClick={() => runOneStage("polish")}
                disabled={busy || !pipelineState.deck.artifact}
                sx={{ textTransform: "none", justifySelf: "start" }}
              >
                Run polish pass
              </Button>
              {!pipelineState.deck.artifact && <Alert severity="info">Generate the deck first.</Alert>}
              {pipelineState.polish.artifact && pipelineState.polish.artifact.changes.length === 0 && (
                <Alert severity="success" variant="outlined">
                  No mechanical changes were needed.
                </Alert>
              )}
              {pipelineState.polish.artifact && pipelineState.polish.artifact.changes.length > 0 && (
                <List component="ul" disablePadding sx={{ listStyle: "revert" }}>
                  {pipelineState.polish.artifact.changes.map((change, idx) => (
                    <ListItem disablePadding sx={{ display: "list-item" }} key={idx}>
                      {change.slideIndex >= 0 ? `Slide ${change.slideIndex + 1}: ` : ""}
                      {change.detail}
                    </ListItem>
                  ))}
                </List>
              )}
            </Box>
          )}
        </CardContent>
      </Card>

    </Box>
  );
}
