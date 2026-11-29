"use client";
import { useLegacyRecordingStorage } from "@/app/components/recording/legacy-recording-storage";
// Group D: draft, review and post an announcement built from a recorded
// take's audio. Owns the whole pipeline - obtain audio, transcribe it in
// sequential chunks, draft a subject/body, let the instructor review and
// edit, then post to Canvas (or save the draft for later) - behind the
// AnnouncementStage state machine so no two distinct failures ever collapse
// into one on-screen message.
//
// Every server action here is called exactly as it ships - transcription,
// drafting, posting and course listing are all owned elsewhere and none of
// them are edited by this feature.
//
// The audio-preparation and transcription pipeline (obtain audio, decide the
// real-time-fallback guard, transcribe in chunks) was split out into
// takeAnnouncementTranscription.ts to stay under
// recording-split.structure.test.ts's 1000-line ceiling on this directory -
// see that file's own header. This hook still OWNS every ref and setState
// setter that pipeline touches (created via useRef/useState below) and
// still owns drafting, review, arming and posting; it only hands the
// pipeline's own refs down through a TranscriptionPipelineDeps object and
// gets called back via onTranscriptReady (this hook's own runDraft) once a
// transcript is ready. AnnouncementStage and decideRealTimeGuard are
// re-exported below so no existing importer's path changes.

import { useEffect, useRef, useState } from "react";
import { useTakeCourses } from "./useTakeCourses";
import { acquireExclusive, createTakeOperationLock } from "./take-operation-lock";
import { useRecordingDraftGuard } from "./useRecordingDraftGuard";
import { useRecordingImageAccountFence } from "./useRecordingImageAccountFence";
import {
  draftAnnouncementAction,
  saveMessageDraftAction,
  updateMessageDraftPayloadAction,
  markMessageDraftReviewedAction,
} from "../../actions";
import { runTakeDraftSave, runTakeDraftPostCleanup } from "@/lib/take-draft-lifecycle";
import { useDraftedGradesInbox } from "../DraftedGradesInbox";
import type { MessageDraftPayload } from "@/lib/message-drafts";
import type { TranscriptChunkPlan } from "@/lib/take-transcript";
import {
  buildTakeAnnouncementInstruction,
  buildAnnouncementImageAltText,
  DEFAULT_ANNOUNCEMENT_COMPOSITION,
  type AnnouncementCompositionSettings,
} from "@/lib/take-announcement";
import { finalizeTakeDraft } from "@/lib/take-announcement-draft";
import { coerceAnnouncementComposition } from "./announcement-composition";
import { announcementImageFileName } from "./announcement-image-filename";
import { getStoredProvider } from "@/lib/llm-provider";
import { useInstitutionSelection } from "@/lib/institutions";
import { isConfirmArmed, mayPostCommit } from "../content-tab/modules/postConfirmArming";
import { resolveTakePostFailure, takePostArmSignature } from "./takeAnnouncementArming";
import { useAnnouncementBusy, setAnnouncementBusy } from "./announcementBusyStore";
// The image companion (see this file's own note above imageState in
// UseTakeAnnouncementReturn) was split out into announcementImagePipeline.ts
// to stay under recording-split.structure.test.ts's 1000-line ceiling on this
// directory - see that file's own header. This hook still owns every piece
// of state the pipeline touches; imageDeps() below hands it down explicitly.
import {
  generateImage as runGenerateImage,
  regenerateImage as runRegenerateImage,
  discardImage as runDiscardImage,
  downloadImage as runDownloadImage,
  type AnnouncementImageDeps,
} from "./announcementImagePipeline";
// docs/DEV_LOOP.md's "every feature needs a downloadable log" rule -
// collection (the refs + push calls below) lives here since only this hook
// sees every stage transition; assembly/formatting is entirely
// announcement-log.ts, per that module's own header (this file was already
// 905 of its 1000-line ceiling, so every formatting/aggregation decision had
// to move out rather than grow inline here).
import {
  buildAnnouncementRunLog,
  type AnnouncementRunLog,
  type AnnouncementTranscriptionPath,
  type AnnouncementLogChunkRetry,
  type AnnouncementLogDraftAttempt,
  type AnnouncementLogImageAttempt,
  type AnnouncementLogPostAttempt,
} from "./announcement-log";
import {
  runPipelineFromSegments,
  runPipelineFromRealTime,
  proceedToTranscription,
  beginRealTimeGuardCheck,
  decideRealTimeGuard,
  estimateRealTimeMinutes,
  type AnnouncementStage,
  type PreparedAudioKind,
  type TranscriptionPipelineDeps,
} from "./takeAnnouncementTranscription";
import type { Take } from "./types";
import type { TakeFormatExample } from "./take-format-selection";
import { recordingDraftToHtml } from "@/lib/recording-announcement-html";
import { postRecordingAnnouncementAction } from "@/app/actions/recording-announcement-post";
import { recordTakeDiagnostic } from "./take-announcement-diagnostics";
import { awaitCurrentDraft, beginTakeDraft, dispatchInitialTakeDraft, initialTakeStage } from "./take-format-selection";

export type { AnnouncementStage };
export { decideRealTimeGuard };

export interface AnnCourseOption {
  id: string;
  name: string;
  canvasUrl: string;
  institution: string | null;
}

export interface AnnouncementRecordingContext {
  topic?: string;
  objectives?: string;
  cardTitle?: string;
  cardSubtitle?: string;
}

export interface PostedAnnouncementInfo {
  course: string;
  subject: string;
}

export interface UseTakeAnnouncementOptions {
  take: Take; hasSelectedFormat?: boolean;
  setTakes: React.Dispatch<React.SetStateAction<Take[]>>;
  context: AnnouncementRecordingContext;
  /** The durable "this take has already been posted" fact, owned by the
   * caller (see this module's own header note and this file's sibling
   * TakeAnnouncementPanel.tsx for why - the Take type is frozen for this
   * wave and carries no field for it, so it cannot live on the take itself
   * the way `transcript` does). Passing this makes the "no second post"
   * guarantee (AC25f) survive the panel being closed and reopened, not just
   * a single mount. */
  posted: PostedAnnouncementInfo | null;
  onPosted: (result: PostedAnnouncementInfo) => void;
  /** F3 fix: AC24's transcript cache. `setTakes` below only ever reaches a
   * take that lives in `takes` - a library-sourced take (AC26) is built
   * fresh in `RecordingTab.buildTakeFromLibraryFile` and is never added to
   * that array, so the `setTakes` map matched nothing and every re-open paid
   * the full wall-clock `extractAudioOnly` cost again. This cache is owned
   * by RecordingTab and keyed by take id independently of `takes` array
   * membership, so it applies to every take this hook is ever opened with.
   * Read once at mount (matching `take.transcript`'s own seeding below) -
   * this hook's own `transcriptRef` is the source of truth for the rest of
   * its lifetime. */
  cachedTranscript?: string | null;
  /** Companion to `cachedTranscript`: called once, with the take id and the
   * transcript, immediately after AC23d's "complete successful pass" write -
   * never on a cancelled or failed one. */
  onTranscriptCached?: (takeId: string, transcript: string) => void;
}

export interface ProgressInfo {
  value: number | null;
  max: number;
  valueText: string;
}

export interface UseTakeAnnouncementReturn {
  stage: AnnouncementStage;
  progress: ProgressInfo | null;
  liveRegionText: string;
  lastMessage: string | null;

  needsRealTimeConfirm: boolean;
  realTimeConfirmMessage: string;
  confirmRealTimeExtraction: () => void;
  cancelRealTimeConfirm: () => void;

  cancel: () => void;
  /** 1-based chunk number to show in "Retry from chunk N" (AC23e) - null
   * unless the current stage is a transcribe failure. */
  failedChunkNumber: number | null;
  retryFromFailedChunk: () => void;
  startOver: () => void;
  retryDraft: (example?: TakeFormatExample | null, current?: () => boolean) => void;
  startDraft: (resolve: () => { ok: true; example: TakeFormatExample | null } | { ok: false }) => void;
  returnToSetup: () => void;
  retryAudio: () => void;
  backToReviewAfterPostFailure: () => void;

  courses: AnnCourseOption[] | null;
  coursesError: string | null;
  coursesLoading: boolean; coursesNeedSignIn: boolean;
  retryCourses: () => void;
  confirmLeave: () => boolean;
  courseId: string;
  setCourseId: (id: string) => void;

  subject: string;
  setSubject: (v: string) => void;
  body: string;
  setBody: (v: string) => void;
  fieldError: string | null;

  armed: boolean;
  postUnavailableReason: string | null;
  handlePostButtonClick: () => void;
  cancelPostConfirm: () => void;
  posting: boolean;
  postError: string | null;

  saveDraft: () => void;
  savingDraft: boolean;
  draftSaved: boolean;
  /** Whether a course was present when the draft was last saved (not the
   * current selection) - drives the post-save notice copy. */
  draftSavedHadCourse: boolean;
  draftError: string | null;

  /** docs/reply-composition-controls-acceptance-criteria.md C0-1 (this
   * group): what every drafted announcement should contain and how formal it
   * should read. Persisted under this surface's own two new "ann-ingredients"
   * / "ann-formality" storage keys (see the literal key names a few lines
   * below, in the state initializer and setComposition - never restated in a
   * comment here, so this comment can never poison the key-inventory scan)
   * - see announcement-composition.ts's coerceAnnouncementComposition for the
   * read side. There is no addressByName field here (see take-announcement
   * .ts's header) and no per-row arming to join: drafting on this surface is
   * single-shot (one subject/body pair, not a queued table of rows), so a
   * composition change has no in-flight draft to disarm - it only takes
   * effect the next time runDraft() actually runs (the panel's auto-start on
   * open, or an explicit regenerate/retry click). The existing POST arm
   * signature already includes the live subject/body, so any regenerate
   * naturally disarms a pending "Confirm post" without composition needing
   * to join that signature too. */
  composition: AnnouncementCompositionSettings;
  setComposition: (next: AnnouncementCompositionSettings) => void;
  instructorContext: string;
  setInstructorContext: (value: string) => void;
  regenerationError: string | null;

  /** The announcement's companion image (owner's ask: "a simple, everyday
   * image that is relevant"). "idle" before any attempt or after an explicit
   * discard; "generating" while a call is in flight; "ready" with
   * imageBase64/imageMimeType populated; "failed" with imageError set to a
   * specific message (see announcement-image.ts's own failure branches).
   * Never persisted (not localStorage, not the message draft payload) - see
   * this hook's own note above generateImage for why, and
   * TakeAnnouncementPanel.tsx for how it is rendered. Purely additive: every
   * state here is independent of `stage`/`subject`/`body`, so an image
   * failure can never block or degrade the already-drafted, already-postable
   * announcement text.
   *
   * The image DOES post now, as of this wave: when a "ready" image exists at
   * commit time, commitPost() passes it to the Canvas posting action, which
   * uploads it to the course's Canvas
   * Files and folds an <img> (with content-derived alt text -
   * buildAnnouncementImageAltText, src/lib/take-announcement.ts) onto the
   * HTML Canvas actually receives - see src/lib/canvas/announcements.ts's
   * buildAnnouncementBodyHtml and src/lib/canvas/announcement-image-upload.ts
   * for the upload handshake. An upload failure does not fail the post:
   * the posting action catches it and posts the announcement as text
   * only, returning `imageError` on the (still successful) result;
   * commitPost() surfaces that via lastMessage/announce so the instructor is
   * told the image failed and why, rather than assuming a "ready" image
   * always made it in. downloadImage below remains the fallback either way -
   * useful regardless, and the only route left when the upload fails. */
  imageState: "idle" | "generating" | "ready" | "failed";
  imageBase64: string | null;
  imageMimeType: string | null;
  imageError: string | null;
  regenerateImage: () => void;
  discardImage: () => void;
  /** The image's real destination (see the IMPORTANT note above imageState):
   * saves the current image to the instructor's downloads as
   * `<subject-slug>-image.<ext>` (announcement-image-filename.ts) so they can
   * attach it themselves wherever they are posting. A no-op when there is no
   * ready image (imageBase64/imageMimeType null) - TakeAnnouncementPanel.tsx
   * only ever renders the control that calls this inside the "ready" branch,
   * so that should never happen in practice; the guard is defense in depth,
   * not the primary gate. */
  downloadImage: () => void;

  /** docs/DEV_LOOP.md's downloadable-log rule: assembles this hook's whole
   * collected run record (transcription path/chunk retries, draft attempts,
   * image attempts, post attempts) plus the take's own identity. A function,
   * not reactive state - TakeAnnouncementPanel.tsx calls it fresh on every
   * render it needs a current log for (cheap: a handful of array spreads
   * over refs that only grow on a real event), which is always after the
   * relevant state change has already landed since every push below happens
   * alongside a setState call in the same function. */
  getAnnouncementLog: () => AnnouncementRunLog;
}

// GAP 3 (cross-surface busy gating, AC15b): the module-level busy singleton
// this hook publishes to (so RecordingTab.tsx can gate TakesPanel's per-row
// actions with no participation from TakeAnnouncementPanel.tsx in between)
// was split out into announcementBusyStore.ts to stay under
// recording-split.structure.test.ts's 1000-line ceiling on this directory -
// see that file's own header for the full reasoning and announcementBusyStore.ts's
// own header for the store itself. Re-exported here so RecordingTab.tsx's
// existing `import { useAnnouncementBusy } from "./useTakeAnnouncement"` keeps
// resolving.
export { useAnnouncementBusy };

export function useTakeAnnouncement({
  take,
  setTakes,
  context,
  posted,
  onPosted,
  cachedTranscript,
  onTranscriptCached, hasSelectedFormat = false,
}: UseTakeAnnouncementOptions): UseTakeAnnouncementReturn {
  const localStorage = useLegacyRecordingStorage();
  const { active: activeInstitution } = useInstitutionSelection();

  const [stage, setStage] = useState<AnnouncementStage>(() => ({ phase: initialTakeStage(!!posted) }));
  const initialStartLock = useRef(false);
  useEffect(() => { if (stage.phase !== "idle") initialStartLock.current = false; }, [stage.phase]);
  const initialFormatRef = useRef<(() => { ok: true; example: TakeFormatExample | null } | { ok: false }) | null>(null);
  const [liveRegionText, setLiveRegionText] = useState("");
  const [lastMessage, setLastMessage] = useState<string | null>(null);
  const [needsRealTimeConfirm, setNeedsRealTimeConfirm] = useState(false);

  const { courses, coursesError, coursesLoading, coursesNeedSignIn, retryCourses } = useTakeCourses();
  const [courseId, setCourseId] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return localStorage.getItem("ta-rec-ann-course") ?? "";
  });

  // docs/reply-composition-controls-acceptance-criteria.md C5, this group's
  // own C-2: same useState-initializer + wrapped-setter idiom as courseId
  // just above - read once at mount via coerceAnnouncementComposition (a
  // plain exported function, per C5a - vitest here renders no hook), written
  // back through both keys on every change.
  const [composition, setCompositionState] = useState<AnnouncementCompositionSettings>(() => {
    if (typeof window === "undefined") return DEFAULT_ANNOUNCEMENT_COMPOSITION;
    return coerceAnnouncementComposition(
      localStorage.getItem("ta-rec-ann-ingredients"),
      localStorage.getItem("ta-rec-ann-formality")
    );
  });
  function setComposition(next: AnnouncementCompositionSettings) {
    setCompositionState(next);
    if (typeof window === "undefined") return;
    localStorage.setItem("ta-rec-ann-ingredients", JSON.stringify(next.ingredients));
    localStorage.setItem("ta-rec-ann-formality", next.formality);
  }

  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [instructorContext, setInstructorContext] = useState("");
  const [regenerationError, setRegenerationError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);

  // Image companion (owner's ask, see this file's own header and
  // GenerateAnnouncementImageResult in announcement-image.ts). Deliberately
  // component state, not localStorage - the "no base64 image in
  // localStorage" constraint this feature was built under (see
  // upload-budget.ts's own header on wire-size discipline; the reply-table
  // persistence's quota-failure path already proves far smaller payloads can
  // blow a localStorage quota). The image lives only as long as this hook is
  // mounted for this take; closing the panel and reopening it re-generates
  // rather than restoring - a deliberate simplification, not an oversight
  // (see this hook's own header comment above imageState for the full
  // reasoning).
  const [imageState, setImageState] = useState<"idle" | "generating" | "ready" | "failed">("idle");
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  // Guards the auto-generation effect below to at most one attempt per
  // drafted subject/body pair - set true the moment an attempt (auto or
  // manual) starts, and reset to false only when runDraft lands a genuinely
  // new draft (see runDraft's own reset of this ref).
  const autoImageAttemptedRef = useRef(false);
  const imageRequestEpochRef = useRef(0);
  useRecordingImageAccountFence(imageRequestEpochRef, autoImageAttemptedRef, () => { setImageState("idle"); setImageBase64(null); setImageMimeType(null); setImageError(null); });

  const [armedFor, setArmedFor] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [postLock] = useState(createTakeOperationLock), [saveLock] = useState(createTakeOperationLock);
  const [savedSignature, setSavedSignature] = useState("");
  const [postError, setPostError] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const draftGuard = useRecordingDraftGuard({ subject, body, courseId, hasUnsavedSetup: instructorContext.length > 0 || hasSelectedFormat, posted: !!posted, savingDraft, posting, isSavingNow: () => saveLock.isHeld(), isPostingNow: () => postLock.isHeld() && !posted });
  const [draftSaved, setDraftSaved] = useState(false);
  const [draftSavedHadCourse, setDraftSavedHadCourse] = useState(false);
  const savedDraftIdRef = useRef<string | null>(null);
  const { refresh: refreshDraftsBadge } = useDraftedGradesInbox();
  const [draftError, setDraftError] = useState<string | null>(null);

  // Session-only cache of the transcript this pass has produced (AC24): the
  // `take` prop is a snapshot from whichever render this hook mounted with,
  // so a value written onto it via setTakes below is never visible again
  // through that same snapshot - this ref is the thing every later read
  // (start(), retryDraft()) actually consults.
  const transcriptRef = useRef<string | null>(take.transcript ?? cachedTranscript ?? null);

  const cancelledRef = useRef(false);
  // Covers only the real-time (extractAudioOnly) extraction stage - the
  // chunk loop that follows is stopped by cancelledRef instead, since it has
  // no single awaited call to abort. Cleared back to null whenever that
  // stage settles (success, cancellation or failure) so a later attempt
  // always starts from a fresh, un-aborted controller.
  const realTimeAbortRef = useRef<AbortController | null>(null);
  // FIX 2: the duration resolved by beginRealTimeGuardCheck (measured, never
  // take.durationSec) - reused by the confirm message below so "about N
  // minutes" reflects the same value the guard decided against, and falls
  // back to take.durationSec only before the first check has ever run.
  const resolvedRealTimeDurationRef = useRef<number | null>(null);
  const decodeCtxRef = useRef<AudioContext | null>(null);
  const preparedKindRef = useRef<PreparedAudioKind>(null);
  const segmentsRef = useRef<Blob[] | null>(null);
  const monoRef = useRef<Float32Array | null>(null);
  const planRef = useRef<TranscriptChunkPlan[] | null>(null);
  const chunkTranscriptsRef = useRef<string[]>([]);
  const totalChunksRef = useRef(0);
  const failedChunkIndexRef = useRef(0);
  const lastAnnouncedQuartileRef = useRef(0);
  // docs/DEV_LOOP.md's downloadable-log rule: see this file's own import
  // comment and announcement-log.ts's header. State, not refs -
  // eslint-plugin-react-hooks forbids reading a ref's `.current` during
  // render, and getAnnouncementLog() below is called during
  // TakeAnnouncementPanel.tsx's render - mirrors GradingRecordingPanel.tsx/
  // LegibilityProbeModal.tsx's own identical choice.
  const [logTranscriptionPath, setLogTranscriptionPath] = useState<AnnouncementTranscriptionPath>("");
  const [logChunkRetries, setLogChunkRetries] = useState<AnnouncementLogChunkRetry[]>([]);
  const [logDraftAttempts, setLogDraftAttempts] = useState<AnnouncementLogDraftAttempt[]>([]);
  const [logImageAttempts, setLogImageAttempts] = useState<AnnouncementLogImageAttempt[]>([]);
  const [logPostAttempts, setLogPostAttempts] = useState<AnnouncementLogPostAttempt[]>([]);

  // B4 fix: TakeAnnouncementPanel mounts this hook conditionally, so "Back
  // to takes" unmounts it while a pipeline may still be in flight. Without
  // this, closing during the real-time fallback left extractAudioOnly
  // playing the take out for the rest of its wall-clock duration, invisibly,
  // and closing during transcription left the chunk loop firing server
  // actions and calling setState on an unmounted hook - with the busy flag
  // already cleared, letting a second pipeline start on top of the orphaned
  // one. cancelledRef stops the chunk loop between chunks; aborting
  // realTimeAbortRef stops extractAudioOnly immediately rather than letting
  // it run to completion in the background. The shared decode context is
  // also closed here, as before.
  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      // The current request epoch must be invalidated at unmount.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      imageRequestEpochRef.current++;
      // Deliberately read at CLEANUP time, not snapshotted at mount: these
      // are AbortController/AudioContext handles the transcription pipeline
      // (takeAnnouncementTranscription.ts) writes via TranscriptionPipelineDeps
      // while this hook is mounted, not DOM refs - a mount-time snapshot
      // would abort/close whatever existed at mount (usually nothing) rather
      // than whatever the pipeline most recently created, which is the
      // whole point of this cleanup. exhaustive-deps' "may have changed by
      // cleanup time" heuristic is written for DOM-node refs (see its own
      // "if this ref points to a node rendered by React" wording) and
      // cannot see that the write sites now live in the sibling module.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      realTimeAbortRef.current?.abort();
      if (decodeCtxRef.current) {
        // eslint-disable-next-line react-hooks/exhaustive-deps
        void decodeCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  // GAP 3: publish "a long-running pipeline is in flight" to
  // announcementBusyStore.ts's module-level store, matching
  // TakeAnnouncementPanel's own local `busy` derivation exactly
  // (preparing/transcribing/drafting - not posting, not review/idle/
  // failed/noSpeech). The cleanup also fires on unmount, so closing the panel
  // mid-pipeline (its "Back to takes" button is never disabled) cannot leave
  // every other take's actions stuck disabled.
  const pipelineBusy = stage.phase === "preparing" || stage.phase === "transcribing" || stage.phase === "drafting";
  useEffect(() => {
    setAnnouncementBusy(pipelineBusy);
    return () => setAnnouncementBusy(false);
  }, [pipelineBusy]);

  function announce(text: string) {
    setLiveRegionText(text);
  }

  // Bundles every ref and setState setter the transcription pipeline
  // (takeAnnouncementTranscription.ts) touches into the deps object its
  // exported functions take explicitly - see that file's header for why it
  // takes dependencies as parameters rather than closing over this hook's
  // scope. Built fresh at each call site below so it always reflects the
  // current render's `take`/`setTakes`/`onTranscriptCached` props, exactly
  // as the inlined closures did before this split.
  function pipelineDeps(): TranscriptionPipelineDeps {
    return {
      take,
      setTakes,
      onTranscriptCached,
      onTranscriptReady: runInitialDraft,
      transcriptRef,
      cancelledRef,
      realTimeAbortRef,
      decodeCtxRef,
      preparedKindRef,
      segmentsRef,
      monoRef,
      planRef,
      chunkTranscriptsRef,
      totalChunksRef,
      failedChunkIndexRef,
      lastAnnouncedQuartileRef,
      resolvedRealTimeDurationRef,
      setStage,
      announce,
      setLastMessage,
      setNeedsRealTimeConfirm,
    };
  }

  async function runDraft(transcript: string, formatExample: TakeFormatExample | null = null, current: () => boolean = () => true) {
    const hasPriorDraft = Boolean(subject.trim() || body.trim());
    const started = Date.now(), operation = hasPriorDraft ? "regenerate" : "draft";
    const diagnosticDetail = { hasExample: !!formatExample, hasInstructorContext: !!instructorContext.trim() };
    setRegenerationError(null);
    announce("Writing the announcement.");
    setStage({ phase: "drafting" });
    const instruction = buildTakeAnnouncementInstruction(
      transcript,
      {
        takeName: take.name,
        durationSec: take.durationSec,
        topic: context.topic,
        objectives: context.objectives,
        cardTitle: context.cardTitle,
        cardSubtitle: context.cardSubtitle,
      },
      composition,
      instructorContext,
      formatExample?.outline ?? null,
      formatExample?.symbols ?? [],
      formatExample?.symbolLayout ?? []
    );
    const provider = getStoredProvider();
    const response = await awaitCurrentDraft(draftAnnouncementAction(instruction, provider, formatExample ? "structured" : "plain"), () => !cancelledRef.current && current());
    if (response.kind === "stale") {
      recordTakeDiagnostic(operation, false, started, diagnosticDetail);
      if (hasPriorDraft) { setRegenerationError("The course or selected example changed. Review it and try again."); setStage({ phase: "review" }); }
      else setStage({ phase: "failed", stage: "draft", message: "The course or selected example changed. Return to setup and choose it again." });
      return;
    }
    if (response.kind === "failed") {
      recordTakeDiagnostic(operation, false, started, diagnosticDetail);
      const message = "Could not generate the announcement. Please try again.";
      setLogDraftAttempts((prev) => [...prev, { at: new Date().toISOString(), ok: false, error: message }]);
      if (hasPriorDraft) {
        setRegenerationError(message);
        setStage({ phase: "review" });
      } else {
        setStage({ phase: "failed", stage: "draft", message });
      }
      announce(message);
      return;
    }
    // Refuses the embedded scaffold, blank drafts, and invented URLs before
    // anything reaches review (take-announcement-draft.ts).
    const result = finalizeTakeDraft(response.value, {
      provider,
      transcript,
      instructorContext,
      context: {
        takeName: take.name,
        durationSec: take.durationSec,
        topic: context.topic,
        objectives: context.objectives,
        cardTitle: context.cardTitle,
        cardSubtitle: context.cardSubtitle,
      },
    });
    if (!result.ok) {
      recordTakeDiagnostic(operation, false, started, diagnosticDetail);
      setLogDraftAttempts((prev) => [...prev, { at: new Date().toISOString(), ok: false, error: result.error }]);
      if (hasPriorDraft) {
        setRegenerationError(result.error);
        setStage({ phase: "review" });
      } else {
        setStage({ phase: "failed", stage: "draft", message: result.error });
      }
      announce(`Could not draft the announcement - ${result.error}`);
      return;
    }
    recordTakeDiagnostic(operation, true, started, diagnosticDetail);
    setLogDraftAttempts((prev) => [...prev, { at: new Date().toISOString(), ok: true, error: "" }]);
    setSubject(result.title);
    setBody(recordingDraftToHtml(result.message));
    setArmedFor(null);
    setFieldError(null);
    setPostError(null);
  // A new text draft gets a new image attempt.
    imageRequestEpochRef.current++;
    autoImageAttemptedRef.current = false;
    setImageState("idle");
    setImageBase64(null);
    setImageMimeType(null);
    setImageError(null);
    setStage({ phase: "review" });
    announce("Draft ready to review.");
  }

  async function runInitialDraft(transcript: string) {
    await dispatchInitialTakeDraft(transcript, () => initialFormatRef.current?.() ?? { ok: false }, runDraft,
      () => setStage({ phase: "failed", stage: "draft", message: "The course or selected example changed. Return to setup and choose it again." }));
  }

  function imageDeps(): AnnouncementImageDeps {
    return {
      subject,
      body,
      imageBase64,
      imageMimeType,
      setImageState,
      setImageBase64,
      setImageMimeType,
      setImageError,
      setLogImageAttempts,
      autoImageAttemptedRef,
      imageRequestEpochRef,
    };
  }

  function invalidateImage() {
    imageRequestEpochRef.current++;
    autoImageAttemptedRef.current = true;
    setImageState("idle"); setImageBase64(null); setImageMimeType(null); setImageError(null);
  }

  function generateImage() {
    return runGenerateImage(imageDeps());
  }

  function regenerateImage() {
    runRegenerateImage(imageDeps());
  }

  function discardImage() {
    runDiscardImage(imageDeps());
  }

  function downloadImage() {
    runDownloadImage(imageDeps());
  }

  // Auto-generate the image companion the first time a drafted announcement
  // reaches "review" (mirroring this hook's own auto-start-on-open behavior
  // for the TEXT draft, a few lines below - "the click that opened this
  // surface IS the start click, nothing further to press", minimize-clicks).
  // Fires at most once per drafted subject/body pair (autoImageAttemptedRef),
  // never re-fires on every keystroke while the instructor edits the fields,
  // and is skipped entirely for an empty draft. Deferred past a microtask
  // (await Promise.resolve()) before the first setState, matching this
  // file's own auto-start effect's idiom for the same reason: setState must
  // never be reached synchronously from an effect body.
  useEffect(() => {
    if (stage.phase !== "review") return;
    if (autoImageAttemptedRef.current) return;
    if (!subject.trim() || !body.trim()) return;
    autoImageAttemptedRef.current = true;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      void generateImage();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.phase]);

  function start() {
    setLastMessage(null);
    setFieldError(null);
    if (transcriptRef.current) {
      setLogTranscriptionPath("cached");
      void runInitialDraft(transcriptRef.current);
      return;
    }
    if (take.audioSegments && take.audioSegments.length > 0) {
      setLogTranscriptionPath("segments");
      void runPipelineFromSegments(take.audioSegments, pipelineDeps());
      return;
    }
    setLogTranscriptionPath("real-time");
    void beginRealTimeGuardCheck(pipelineDeps());
  }

  function startDraft(resolve: () => { ok: true; example: TakeFormatExample | null } | { ok: false }) {
    beginTakeDraft(initialStartLock, !!posted, () => { cancelledRef.current = false; initialFormatRef.current = resolve; start(); });
  }

  function confirmRealTimeExtraction() {
    setNeedsRealTimeConfirm(false);
    void runPipelineFromRealTime(pipelineDeps());
  }

  function cancelRealTimeConfirm() {
    initialStartLock.current = false;
    setNeedsRealTimeConfirm(false);
  }

  function cancel() {
    cancelledRef.current = true;
    // Covers the transcription chunk loop (checked between chunks). The
    // real-time extraction stage additionally needs its own signal aborted -
    // the ref alone cannot interrupt a call already awaited inside
    // extractAudioOnly.
    realTimeAbortRef.current?.abort();
  }

  function retryFromFailedChunk() {
    setLogChunkRetries((prev) => [
      ...prev,
      { at: new Date().toISOString(), chunkNumber: failedChunkIndexRef.current + 1, restart: false },
    ]);
    void proceedToTranscription(failedChunkIndexRef.current, pipelineDeps());
  }

  function startOver() {
    const total = totalChunksRef.current;
    chunkTranscriptsRef.current = new Array(total).fill("");
    lastAnnouncedQuartileRef.current = 0;
    setLogChunkRetries((prev) => [...prev, { at: new Date().toISOString(), chunkNumber: 1, restart: true }]);
    void proceedToTranscription(0, pipelineDeps());
  }

  function retryDraft(example: TakeFormatExample | null = null, current: () => boolean = () => true) {
    cancelledRef.current = false;
    if (transcriptRef.current) {
      if (!subject.trim() && !body.trim()) void runInitialDraft(transcriptRef.current);
      else void runDraft(transcriptRef.current, example, current);
    }
  }

  function retryAudio() {
    start();
  }

  function backToReviewAfterPostFailure() {
    setStage({ phase: "review" });
  }

  const selectedCourse = courses?.find((c) => c.id === courseId) ?? null;
  const institution = selectedCourse?.institution ?? activeInstitution;
  const currentArmSignature =
    selectedCourse !== null
      ? JSON.stringify([takePostArmSignature(take.id, selectedCourse.id, institution), subject, body])
      : null;
  const armed = currentArmSignature !== null && isConfirmArmed(armedFor, currentArmSignature);
  const postUnavailableReason = coursesError
    ? "Could not load your courses - try again."
    : !selectedCourse
      ? "Choose a course to post to."
      : null;

  function handlePostButtonClick() {
    if (saveLock.isHeld()) return;
    setFieldError(null);
    if (!currentArmSignature) { recordTakeDiagnostic("post", false, Date.now(), { delivery: "refused" }); return; }
    if (!subject.trim()) {
      recordTakeDiagnostic("post", false, Date.now(), { delivery: "refused" });
      setFieldError("Enter a subject - an announcement cannot be posted without one.");
      return;
    }
    if (!body.trim()) {
      recordTakeDiagnostic("post", false, Date.now(), { delivery: "refused" });
      setFieldError("Enter a message - an announcement cannot be posted without one.");
      return;
    }
    if (armed) {
      if (mayPostCommit(postUnavailableReason, false, armed)) void commitPost();
      return;
    }
    setArmedFor(currentArmSignature);
  }

  function cancelPostConfirm() {
    setArmedFor(null);
  }

  async function commitPost() {
    if (!selectedCourse || !acquireExclusive(postLock, saveLock)) return;
    const started = Date.now();
    setPosting(true);
    setPostError(null);
    setStage({ phase: "posting" });
    announce("Posting to Canvas.");
    // Only a "ready" image (imageBase64 + imageMimeType both populated) is
    // ever sent - generating/failed/idle/discarded all post text-only, with
    // no attempt and no failure to report (mirrors the "ready" gate
    // TakeAnnouncementPanel.tsx already uses to render the image itself).
    const image =
      imageState === "ready" && imageBase64 && imageMimeType
        ? {
            base64: imageBase64,
            mimeType: imageMimeType,
            altText: buildAnnouncementImageAltText(subject),
            fileName: announcementImageFileName(subject, imageMimeType),
          }
        : undefined;
    const result = await postRecordingAnnouncementAction(
      selectedCourse.canvasUrl,
      subject,
      body,
      institution || undefined,
      image
    ).catch(() => ({ transport: true as const }));
    setPosting(false);
    if ("error" in result || "transport" in result) {
      postLock.release();
      recordTakeDiagnostic("post", false, started, { delivery: "delivery" in result && result.delivery === "refused" ? "refused" : "uncertain" });
      const outcome = resolveTakePostFailure(result);
      const message = outcome.message;
      setArmedFor(outcome.armedFor);
      setLogPostAttempts((prev) => [
        ...prev,
        { at: new Date().toISOString(), ok: false, error: message, imageUploadFailed: false, course: selectedCourse.name },
      ]);
      setStage({ phase: "failed", stage: "post", message });
      setPostError(message);
      announce(message);
      return;
    }
    recordTakeDiagnostic("post", true, started, { delivery: "confirmed" });
    setLogPostAttempts((prev) => [
      ...prev,
      { at: new Date().toISOString(), ok: true, error: "", imageUploadFailed: !!result.imageError, course: selectedCourse.name },
    ]);
    setArmedFor(null);
    setStage({ phase: "review" });
    if (result.imageError) {
      setLastMessage(result.imageError);
      announce(`Posted to ${selectedCourse.name}. ${result.imageError}`);
    } else {
      announce(`Posted to ${selectedCourse.name}. Students can see it now.`);
    }
    onPosted({ course: selectedCourse.name, subject });
    const cleaned = await runTakeDraftPostCleanup({
      cleanup: markMessageDraftReviewedAction,
      getSavedId: () => savedDraftIdRef.current,
      setSavedId: (id) => {
        savedDraftIdRef.current = id;
      },
    });
    if ("error" in cleaned) {
      setLastMessage((previous) => [previous, `Posted, but the saved draft could not be cleared - ${cleaned.error}`].filter(Boolean).join(" "));
      announce(`Posted, but the saved draft could not be cleared - ${cleaned.error}`);
    } else {
      refreshDraftsBadge();
    }
  }

  function saveDraft() {
    if (!acquireExclusive(saveLock, postLock)) return;
    setFieldError(null);
    setDraftError(null);
    if (!subject.trim()) {
      setFieldError("Enter a subject - an announcement cannot be posted without one.");
      saveLock.release();
      return;
    }
    if (!body.trim()) {
      setFieldError("Enter a message - an announcement cannot be posted without one.");
      saveLock.release();
      return;
    }
    const signature = JSON.stringify([subject, body, courseId, institution]);
    const draftSnapshot = draftGuard.captureSnapshot();
    void (async () => {
      const started = Date.now();
      setSavingDraft(true);
      const payload: MessageDraftPayload = {
        kind: "announcement",
        title: subject,
        body,
        bodyFormat: "html",
        courseUrl: selectedCourse?.canvasUrl,
        hubCourseId: selectedCourse?.id,
        institution: institution || undefined,
      };
      const result = await runTakeDraftSave(
        {
          save: saveMessageDraftAction,
          update: updateMessageDraftPayloadAction,
          getSavedId: () => savedDraftIdRef.current,
          setSavedId: (id) => {
            savedDraftIdRef.current = id;
          },
        },
        { summary: `Announcement from ${take.name}`, payload }
      ).catch(() => ({ error: "Could not save the draft. Please try again." }));
      recordTakeDiagnostic("edit_save", !("error" in result), started);
      setSavingDraft(false);
      saveLock.release();
      if ("error" in result) {
        setDraftError(result.error);
        return;
      }
      draftGuard.markSaved(draftSnapshot);
      setSavedSignature(signature);
      setDraftSavedHadCourse(Boolean(selectedCourse));
      setDraftSaved(true);
      refreshDraftsBadge();
    })();
  }

  function getAnnouncementLog(): AnnouncementRunLog {
    return buildAnnouncementRunLog({
      takeName: take.name,
      takeDurationSec: take.durationSec,
      collected: {
        transcriptionPath: logTranscriptionPath,
        chunkRetries: logChunkRetries,
        draftAttempts: logDraftAttempts,
        imageAttempts: logImageAttempts,
        postAttempts: logPostAttempts,
      },
    });
  }

  const realTimeMinutes = estimateRealTimeMinutes(resolvedRealTimeDurationRef.current ?? take.durationSec);
  const realTimeConfirmMessage = `This take has no captured audio track, so it has to be played back in real time to get one - about ${realTimeMinutes} minute${realTimeMinutes === 1 ? "" : "s"}.`;

  let progress: ProgressInfo | null = null;
  if (stage.phase === "preparing") {
    progress = {
      value: stage.pct,
      max: 100,
      valueText: stage.realTime ? `Preparing audio - ${stage.pct} percent` : "Preparing audio",
    };
  } else if (stage.phase === "transcribing") {
    progress = { value: stage.chunk, max: stage.of, valueText: `Transcribing chunk ${stage.chunk} of ${stage.of}` };
  } else if (stage.phase === "drafting") {
    progress = { value: null, max: 100, valueText: "Writing the announcement" };
  } else if (stage.phase === "posting") {
    progress = { value: null, max: 100, valueText: "Posting to Canvas" };
  }

  return {
    stage,
    progress,
    liveRegionText,
    lastMessage,

    needsRealTimeConfirm,
    realTimeConfirmMessage,
    confirmRealTimeExtraction,
    cancelRealTimeConfirm,

    cancel,
    failedChunkNumber: stage.phase === "failed" && stage.stage === "transcribe" ? failedChunkIndexRef.current + 1 : null,
    retryFromFailedChunk,
    startOver,
    retryDraft,
    startDraft,
    returnToSetup: () => setStage({ phase: "idle" }),
    retryAudio,
    backToReviewAfterPostFailure,

    courses,
    coursesError,
    coursesLoading, coursesNeedSignIn,
    retryCourses,
    confirmLeave: draftGuard.confirmLeave,
    courseId,
    setCourseId: (value) => { if (value !== courseId) invalidateImage(); setCourseId(value); },

    subject,
    setSubject: (value) => { if (value !== subject) invalidateImage(); setSubject(value); },
    body,
    setBody: (value) => { if (value !== body) invalidateImage(); setBody(value); },
    fieldError,

    armed,
    postUnavailableReason,
    handlePostButtonClick,
    cancelPostConfirm,
    posting,
    postError,

    saveDraft,
    savingDraft,
    draftSaved: draftSaved && savedSignature === JSON.stringify([subject, body, courseId, institution]),
    draftSavedHadCourse,
    draftError,

    composition,
    setComposition,
    instructorContext,
    setInstructorContext,
    regenerationError,

    imageState,
    imageBase64,
    imageMimeType,
    imageError,
    regenerateImage,
    discardImage,
    downloadImage,

    getAnnouncementLog,
  };
}
