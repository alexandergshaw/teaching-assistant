import { lectureCaptionAudioSource, transcribeLectureCaptions } from "./lecture-caption-transcription";
import { narrationDelivery } from "@/lib/lecture-narration-delivery";
import { buildLectureRecordingDeck, lectureSlideDeckBlocker } from "./lecture-recording-deck";
import { applyCueVoice, assignCues, missingCueVoices, partName, sameLectureNarrationSettings, usesNarratedCaptionVideo, type LectureCue, type LecturePart, type LectureProject } from "./lectureProject";
import { draftPartCues, synthesizeCue } from "./lectureWorkflow";
import type { LectureInstitutionDecks } from "./useLectureInstitutionDecks";
import type { RunLectureTask } from "./LecturePartEditor";
import { generateCaptionedLectureVideo, generateNarratedLectureVideo, runCombinedLectureVideoOutput } from "./lecture-output-generation";
import { lectureDownloads, type LectureDownload } from "./lecture-downloads";
import { requestLectureFileDownload } from "./lecture-output-downloads";
import type { LectureOutputKind } from "./lecture-output-inputs";

export type LectureOutputActions = {
  captions: (trigger: HTMLElement) => void;
  transcribeCaptions: (trigger: HTMLElement) => void;
  narration: (trigger: HTMLElement) => void;
  narrationAndCaptions: (trigger: HTMLElement) => void;
  draftNarration: (trigger: HTMLElement) => void;
  generateNarration: (cues: LectureCue[]) => void;
  narrationLabel: string;
  narrationBlocker?: string;
  slides: () => void;
  captionsBlocker?: string;
  slidesBlocker?: string;
};

export function createLectureOutputActions({ part, captionPart = part, narrationPart = part, index, project, update, run, confirm, progress, institutionDecks,
  commit = (_kind, before, result) => update(before.id, () => result), download = requestLectureFileDownload, getCurrentProject = () => project }: {
  part?: LecturePart; index: number; project: LectureProject;
  captionPart?: LecturePart;
  narrationPart?: LecturePart;
  commit?: (kind: LectureOutputKind, before: LecturePart, result: LecturePart) => boolean | void;
  download?: (file: LectureDownload) => void;
  getCurrentProject?: () => LectureProject;
  update: (id: string, change: (part: LecturePart) => LecturePart) => void;
  run: RunLectureTask;
  confirm: (title: string, message: string, action: () => void, trigger: HTMLElement | null) => void;
  progress: (message: string) => void;
  institutionDecks: LectureInstitutionDecks;
}): LectureOutputActions {
  const branding = project.slideDeckBranding;
  const missing = !!branding && !institutionDecks.files.some((file) => file.acronym === branding.acronym && file.id === branding.fileId);
  const brandingBlocked = !project.slideDeckExemplar && !!branding && (institutionDecks.loading || !!institutionDecks.error || missing);
  const captionsBlocker = !captionPart ? "Select or upload a video." : undefined;
  const slidesBlocker = !part ? "Select a recording." : lectureSlideDeckBlocker(part) || (brandingBlocked ? "Check the institution template in slide deck settings." : undefined);
  const narrationLabel = narrationPart?.cues.some((cue) => cue.text.trim()) ? "Generate narration" : "Draft narration";
  const narrationBlocker = !narrationPart ? "Select or upload a video." : project.voiceSelectionRequired
    && (!narrationPart.cues.some((cue) => cue.text.trim()) || missingCueVoices(narrationPart, project.narrationDelivery).length) ? "Choose a narration voice." : undefined;
  const narrationIndex = narrationPart ? Math.max(0, project.parts.findIndex((item) => item.id === narrationPart.id)) : 0;
  function verifyNarrationSettings() {
    if (!sameLectureNarrationSettings(project, getCurrentProject())) throw new Error("The narration voice or delivery changed. Try again with the current settings.");
  }
  function generateNarration(cues: LectureCue[]) {
    if (!narrationPart || project.voiceSelectionRequired) return;
    run(`Generating ElevenLabs audio for ${partName(narrationPart, narrationIndex)}`, async (signal) => {
      for (const cue of cues) {
        const audio = await synthesizeCue(cue, project.voice?.id, signal, narrationDelivery(project.narrationDelivery));
        signal.throwIfAborted();
        verifyNarrationSettings();
        update(narrationPart.id, (previous) => applyCueVoice(previous, narrationPart, cue, audio));
      }
    });
  }
  function draftNarration(trigger: HTMLElement) {
    if (!narrationPart) return;
    const draft = () => run(`Drafting cues for ${partName(narrationPart, narrationIndex)}`, async (signal) => {
      const cues = await draftPartCues(narrationPart, narrationIndex, project, signal);
      signal.throwIfAborted();
      verifyNarrationSettings();
      update(narrationPart.id, (previous) => previous.source === narrationPart.source && previous.cues === narrationPart.cues && previous.audioMode === narrationPart.audioMode
        ? assignCues({ ...previous, audioMode: "cues", output: undefined }, cues) : previous);
    });
    if (narrationPart.cues.length) confirm("Replace cue draft?", "Drafting again replaces this part's cues and their generated voice clips.", draft, trigger);
    else draft();
  }
  function resultFile(result: LecturePart, kind: LectureDownload["kind"]) {
    const partIndex = Math.max(0, project.parts.findIndex((item) => item.id === result.id));
    const file = lectureDownloads(result, partIndex).find((entry) => entry.kind === kind);
    if (file) download(file);
  }
  async function renderCaptions(source: LecturePart, signal: AbortSignal) {
    let running = true;
    try {
      const result = await generateCaptionedLectureVideo(source, signal, (message) => { if (running && !signal.aborted) progress(message); });
      signal.throwIfAborted();
      if (commit("captions", source, result) === false) throw new Error("The caption source changed during generation. Try again with the current video.");
      resultFile(result, usesNarratedCaptionVideo(source) ? "captioned-narrated" : "captioned-original");
      return result;
    } finally { running = false; }
  }
  async function renderNarration(source: LecturePart, signal: AbortSignal) {
    const partIndex = Math.max(0, project.parts.findIndex((item) => item.id === source.id));
    let running = true;
    try {
      const result = await generateNarratedLectureVideo(source, partIndex, project, signal, (message) => { if (running && !signal.aborted) progress(message); });
      signal.throwIfAborted();
      verifyNarrationSettings();
      if (commit("narration", source, result) === false) throw new Error("The narration source changed during generation. Try again with the current video.");
      resultFile(result, "narrated");
      return result;
    } finally { running = false; }
  }
  function confirmVideoGeneration(source: LecturePart, narration: LecturePart | undefined, generate: () => void, trigger: HTMLElement) {
    if (source.captions?.custom?.length) {
      confirm("Replace custom captions?", "This replaces the editable captions and captioned video for this recording.", generate, trigger);
    } else if (narration?.cues.length && !narration.cues.some((cue) => cue.text.trim())) {
      confirm("Replace cue draft?", "Drafting narration replaces this recording's empty cue rows.", generate, trigger);
    } else generate();
  }
  return {
    captionsBlocker, slidesBlocker, narrationBlocker, narrationLabel, generateNarration, draftNarration,
    transcribeCaptions(trigger) {
      if (!captionPart) return;
      const audio = lectureCaptionAudioSource(captionPart);
      if (!audio) return;
      const transcribe = () => run("Transcribing audible audio", async (signal) => {
        let running = true;
        try {
          const custom = await transcribeLectureCaptions(audio, signal, (message) => { if (running && !signal.aborted) progress(message); });
          signal.throwIfAborted();
          update(captionPart.id, (previous) => ({ ...previous, captions: { mode: "custom", custom }, captionBasis: "speech",
            captionMedia: audio.blob === captionPart.source ? "original" : "narrated" }));
        } finally { running = false; }
      });
      if (captionPart.captions?.custom?.length) confirm("Replace custom captions?", "This replaces the editable captions for this part.", transcribe, trigger);
      else transcribe();
    },
    captions(trigger) {
      if (!captionPart) return;
      const generate = () => run("Generating captioned video", async (signal) => {
        await renderCaptions(captionPart, signal);
      });
      confirmVideoGeneration(captionPart, undefined, generate, trigger);
    },
    narration(trigger) {
      if (!narrationPart || narrationBlocker) return;
      const generate = () => run("Generating narrated video", async (signal) => {
        await renderNarration(narrationPart, signal);
      });
      if (narrationPart.cues.length && !narrationPart.cues.some((cue) => cue.text.trim())) confirm("Replace cue draft?", "Drafting narration replaces this recording's empty cue rows.", generate, trigger);
      else generate();
    },
    narrationAndCaptions(trigger) {
      if (!captionPart || !narrationPart || narrationBlocker) return;
      const generate = () => run("Generating narration and captions", (signal) => runCombinedLectureVideoOutput(
        captionPart, narrationPart, (source) => renderNarration(source, signal), (source) => renderCaptions(source, signal), signal,
      ));
      confirmVideoGeneration(captionPart, narrationPart, generate, trigger);
    },
    slides() {
      if (!part || slidesBlocker) return;
      run(`Generating slides for ${partName(part, index)}`, async (signal) => {
        let running = true;
        try {
          const slideDeck = await buildLectureRecordingDeck(part, index, project, signal, (message) => { if (running && !signal.aborted) progress(message); }, undefined, institutionDecks.account);
          signal.throwIfAborted();
          update(part.id, (previous) => ({ ...previous, slideDeck }));
          const file = lectureDownloads({ ...part, slideDeck }, index).find((file) => file.kind === "slides");
          if (file) download(file);
        } finally { running = false; }
      });
    },
  };
}

export const useLectureOutputActions = createLectureOutputActions;
