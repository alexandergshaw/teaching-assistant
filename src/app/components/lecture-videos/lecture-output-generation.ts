import { renderNarratedVideo } from "@/lib/narrate-video";
import { generateLectureCaptionDrafts } from "./lecture-caption-generation";
import { drawLectureCaption, lectureCaptionCues, lectureCaptionError } from "./lecture-captions";
import { readBase64 } from "./lectureMedia";
import { missingCueVoices, renderBlocker, usesNarratedCaptionVideo, type LecturePart, type LectureProject } from "./lectureProject";
import { draftPartCues, synthesizeCue } from "./lectureWorkflow";

const browserGeneration = {
  context: () => new AudioContext(),
  captions: generateLectureCaptionDrafts,
  draft: draftPartCues,
  voice: synthesizeCue,
  render: renderNarratedVideo,
  base64: readBase64,
};

/** Same-source outputs share the narrated render. Different source files stay independent. */
export async function runCombinedLectureVideoOutput(
  captionSource: LecturePart,
  narrationSource: LecturePart,
  narrate: (part: LecturePart) => Promise<LecturePart>,
  caption: (part: LecturePart) => Promise<LecturePart>,
  signal: AbortSignal,
) {
  const failures: string[] = [];
  const recordFailure = (label: string, error: unknown) => {
    failures.push(`${label}: ${error instanceof Error ? error.message : "Generation failed."}`);
  };
  signal.throwIfAborted();
  const narrated = narrate(narrationSource).catch((error: unknown) => {
    recordFailure("Narration", error);
    return undefined;
  });
  const sameSource = captionSource.id === narrationSource.id && captionSource.source === narrationSource.source;
  const source = sameSource ? (await narrated ?? captionSource) : captionSource;
  signal.throwIfAborted();
  await caption(source).catch((error: unknown) => recordFailure("CC", error));
  await narrated;
  signal.throwIfAborted();
  if (failures.length) throw new Error(failures.join("\n"));
}

export async function generateNarratedLectureVideo(part: LecturePart, index: number, project: LectureProject,
  signal: AbortSignal, progress: (message: string) => void, runtime = browserGeneration): Promise<LecturePart> {
  const context = runtime.context();
  let active = true;
  const report = (message: string) => { if (active && !signal.aborted) progress(message); };
  try {
    // Resume while this async call still belongs to the Generate button gesture.
    await context.resume();
    signal.throwIfAborted();
    let cues = part.cues.filter((cue) => cue.text.trim());
    if (!cues.length) {
      report("Drafting narration cues…");
      cues = await runtime.draft(part, index, project, signal);
    }
    if (!cues.length) throw new Error("No narration cues were produced. Add a script in audio settings and try again.");
    const missing = missingCueVoices({ ...part, cues });
    if (missing.length && project.voiceSelectionRequired) throw new Error("Choose a narration voice before generating this video.");
    for (const [index, cue] of cues.entries()) {
      signal.throwIfAborted();
      if (cue.audio) continue;
      report(`Generating ElevenLabs narration ${index + 1} of ${cues.length}…`);
      const audio = await runtime.voice(cue, project.voice?.id, signal);
      cues = cues.map((current) => current.id === cue.id ? { ...current, audio } : current);
    }
    signal.throwIfAborted();
    const next = { ...part, audioMode: "cues" as const, cues };
    const blocker = renderBlocker(next);
    if (blocker) throw new Error(blocker);
    const clips = [];
    for (const cue of cues) {
      if (!cue.audio) throw new Error("A narration cue has no voice audio.");
      clips.push({ startSec: Number(cue.start), base64: await runtime.base64(cue.audio.blob), mimeType: cue.audio.blob.type });
    }
    signal.throwIfAborted();
    report("Rendering narrated video…");
    const output = await runtime.render(part.source, clips, part.mixSourceAudio ? "mix" : "replace",
      (percent) => report(`Rendering narrated video (${percent}%)…`), { audioContext: context, strict: true, signal });
    signal.throwIfAborted();
    if (!output.size) throw new Error("The browser did not produce a narrated video.");
    return { ...next, output };
  } finally {
    active = false;
    if (context.state !== "closed") await context.close();
  }
}

export async function generateCaptionedLectureVideo(part: LecturePart, signal: AbortSignal,
  progress: (message: string) => void, runtime = browserGeneration): Promise<LecturePart> {
  const context = runtime.context();
  let active = true;
  const report = (message: string) => { if (active && !signal.aborted) progress(message); };
  try {
    await context.resume();
    signal.throwIfAborted();
    const narrated = usesNarratedCaptionVideo(part);
    const source = narrated ? part.output! : part.source;
    const sourcePart = { ...part, source: narrated ? new File([source], part.source.name, { type: source.type }) : part.source,
      audioMode: "source" as const, output: undefined, captions: undefined, cues: [] };
    const { drafts, basis } = await runtime.captions(sourcePart, signal, report);
    signal.throwIfAborted();
    const next: LecturePart = { ...part, captions: { mode: "custom", custom: drafts }, captionBasis: basis,
      captionMedia: narrated ? "narrated" : "original" };
    const error = lectureCaptionError(next);
    if (error) throw new Error(error);
    const cues = lectureCaptionCues(next);
    if (!cues.length) throw new Error("No spoken words or visible events could be captioned.");
    report(basis === "speech" ? "Rendering captions from spoken audio…" : "Rendering captions describing visible events…");
    const blob = await runtime.render(source, [], "mix",
      (percent) => report(`Rendering captioned video (${percent}%)…`), {
        audioContext: context, strict: true, signal,
        drawOverlay: (context, timeSec) => drawLectureCaption(context, cues, timeSec),
      });
    signal.throwIfAborted();
    if (!blob.size) throw new Error("The browser did not produce a captioned video.");
    return narrated ? { ...next, captionedNarrated: blob } : { ...next, captionedOriginal: blob };
  } finally {
    active = false;
    if (context.state !== "closed") await context.close();
  }
}
