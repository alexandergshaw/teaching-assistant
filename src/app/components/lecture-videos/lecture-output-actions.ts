import { lectureCaptionAudioSource, transcribeLectureCaptions } from "./lecture-caption-transcription";
import { buildLectureRecordingDeck, lectureSlideDeckBlocker } from "./lecture-recording-deck";
import { assignCues, changePartCue, missingCueVoices, partName, type LectureCue, type LecturePart, type LectureProject } from "./lectureProject";
import { draftPartCues, synthesizeCue } from "./lectureWorkflow";
import type { LectureInstitutionDecks } from "./useLectureInstitutionDecks";
import type { RunLectureTask } from "./LecturePartEditor";

export type LectureOutputActions = {
  captions: (trigger: HTMLElement) => void;
  narration: (trigger: HTMLElement) => void;
  draftNarration: (trigger: HTMLElement) => void;
  generateNarration: (cues: LectureCue[]) => void;
  narrationLabel: string;
  narrationBlocker?: string;
  slides: () => void;
  captionsBlocker?: string;
  slidesBlocker?: string;
};

export function createLectureOutputActions({ part, index, project, update, run, confirm, progress, institutionDecks }: {
  part?: LecturePart; index: number; project: LectureProject;
  update: (id: string, change: (part: LecturePart) => LecturePart) => void;
  run: RunLectureTask;
  confirm: (title: string, message: string, action: () => void, trigger: HTMLElement | null) => void;
  progress: (message: string) => void;
  institutionDecks: LectureInstitutionDecks;
}): LectureOutputActions {
  const branding = project.slideDeckBranding;
  const missing = !!branding && !institutionDecks.files.some((file) => file.acronym === branding.acronym && file.id === branding.fileId);
  const brandingBlocked = !project.slideDeckExemplar && !!branding && (institutionDecks.loading || !!institutionDecks.error || missing);
  const captionsBlocker = !part ? "Select a recording." : !lectureCaptionAudioSource(part) ? "Render the narrated audio mix before transcribing it." : undefined;
  const slidesBlocker = !part ? "Select a recording." : lectureSlideDeckBlocker(part) || (brandingBlocked ? "Check the institution template in slide deck settings." : undefined);
  const unvoiced = part ? missingCueVoices(part) : [];
  const hasScript = !!part?.cues.some((cue) => cue.text.trim());
  const narrationReady = hasScript && !unvoiced.length;
  const narrationLabel = narrationReady && part?.audioMode !== "cues" ? "Use generated narration" : hasScript ? "Generate narration" : "Draft narration";
  const narrationBlocker = !part ? "Select a recording." : hasScript
    ? narrationReady ? part.audioMode === "cues" ? "Narration is ready to render." : undefined
        : project.voiceSelectionRequired ? "Choose a narration voice." : undefined : undefined;
  function generateNarration(cues: LectureCue[]) {
    if (!part || project.voiceSelectionRequired) return;
    run(`Generating ElevenLabs audio for ${partName(part, index)}`, async (signal) => {
      for (const cue of cues) {
        const audio = await synthesizeCue(cue, project.voice?.id, signal);
        signal.throwIfAborted();
        update(part.id, (previous) => changePartCue({ ...previous, audioMode: "cues", output: undefined }, cue.id, (current) => ({ ...current, audio })));
      }
    });
  }
  function draftNarration(trigger: HTMLElement) {
    if (!part) return;
    const draft = () => run(`Drafting cues for ${partName(part, index)}`, async (signal) => {
      const cues = await draftPartCues(part, index, project, signal);
      signal.throwIfAborted();
      update(part.id, (previous) => assignCues({ ...previous, audioMode: "cues", output: undefined }, cues));
    });
    if (part.cues.length) confirm("Replace cue draft?", "Drafting again replaces this part's cues and their generated voice clips.", draft, trigger);
    else draft();
  }
  return {
    captionsBlocker, slidesBlocker, narrationBlocker, narrationLabel, generateNarration, draftNarration,
    captions(trigger) {
      if (!part || captionsBlocker) return;
      const audio = lectureCaptionAudioSource(part);
      if (!audio) return;
      const transcribe = () => run("Transcribing audible audio", async (signal) => {
        let running = true;
        try {
          const custom = await transcribeLectureCaptions(audio, signal, (message) => { if (running && !signal.aborted) progress(message); });
          signal.throwIfAborted();
          update(part.id, (previous) => ({ ...previous, captions: { mode: "custom", custom } }));
        } finally { running = false; }
      });
      if (part.captions?.custom?.length) confirm("Replace custom captions?", "This replaces the editable captions for this part.", transcribe, trigger);
      else transcribe();
    },
    narration(trigger) {
      if (!part || narrationBlocker) return;
      if (narrationReady) {
        run("Using generated narration", async (signal) => {
          signal.throwIfAborted();
          update(part.id, (previous) => ({ ...previous, audioMode: "cues", output: undefined }));
        });
        return;
      }
      if (hasScript) generateNarration(unvoiced);
      else draftNarration(trigger);
    },
    slides() {
      if (!part || slidesBlocker) return;
      run(`Generating slides for ${partName(part, index)}`, async (signal) => {
        let running = true;
        try {
          const slideDeck = await buildLectureRecordingDeck(part, index, project, signal, (message) => { if (running && !signal.aborted) progress(message); }, undefined, institutionDecks.account);
          signal.throwIfAborted();
          update(part.id, (previous) => ({ ...previous, slideDeck }));
        } finally { running = false; }
      });
    },
  };
}

export const useLectureOutputActions = createLectureOutputActions;
