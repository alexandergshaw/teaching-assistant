import { renderNarratedVideo } from "@/lib/narrate-video";
import { generateLectureCaptionDrafts } from "./lecture-caption-generation";
import { cleanNarrationMarkup, narrationDelivery } from "@/lib/lecture-narration-delivery";
import { drawLectureCaption, lectureCaptionCues, lectureCaptionError } from "./lecture-captions";
import { readBase64 } from "./lectureMedia";
import { cueTimingError, missingCueVoices, renderBlocker, usesNarratedCaptionVideo, type LectureCue, type LecturePart, type LectureProject } from "./lectureProject";
import { draftPartCues, synthesizeCue } from "./lectureWorkflow";

const browserGeneration = {
  context: () => new AudioContext(),
  captions: generateLectureCaptionDrafts,
  draft: draftPartCues,
  voice: synthesizeCue,
  render: renderNarratedVideo,
  base64: readBase64,
};

const MAX_FRESH_CUE_SHIFT = 0.75;
const ceilMillis = (value: number) => Math.ceil((value - 1e-9) * 1000) / 1000;

/** Only AI-created slots may be normalized. Proposed starts remain event anchors. */
function freshCueSlots(cues: LectureCue[], duration: number, anchors?: LectureCue[]): LectureCue[] {
  if (!cues.length) throw new Error("The shorter narration contains no readable cues. Review the narration script in audio settings.");
  const ordered = [...cues].sort((a, b) => Number(a.start) - Number(b.start));
  return ordered.map((cue, index) => {
    const proposed = Number(cue.start);
    const eventAnchor = !anchors ? 0 : ordered.length === anchors.length ? Number(anchors[index].start)
      : anchors.map((anchor) => Number(anchor.start)).sort((a, b) => Math.abs(a - proposed) - Math.abs(b - proposed) || b - a)[0];
    const start = ceilMillis(Math.max(proposed, eventAnchor));
    if (!cue.start.trim() || !Number.isFinite(start) || start < 0 || start >= duration || !cue.text.trim()) {
      throw new Error(`Fresh narration cue ${index + 1} has no readable text or valid event start within the recording. Review it in audio settings.`);
    }
    const next = Number(ordered[index + 1]?.start ?? duration);
    const proposedEnd = Number(cue.end);
    const end = Math.min(duration, Math.max(start + 0.001, Math.min(Number.isFinite(proposedEnd) && proposedEnd > start ? proposedEnd : duration,
      Number.isFinite(next) && next > start ? next : duration)));
    return { ...cue, start: String(start), end: String(end), audio: undefined };
  });
}

function fitFreshCueAudio(cues: LectureCue[], duration: number): { cues: LectureCue[]; issue?: undefined } | { issue: string; cues?: undefined } {
  let cursor = 0;
  const fitted: LectureCue[] = [];
  for (const [index, cue] of cues.entries()) {
    const anchor = Number(cue.start);
    const length = cue.audio?.duration ?? 0;
    const start = ceilMillis(Math.max(anchor, cursor));
    const end = Math.min(duration, ceilMillis(start + length));
    if (!Number.isFinite(length) || length <= 0) return { issue: `Cue ${index + 1} at ${anchor.toFixed(2)} s has no measurable voice duration.` };
    if (start - anchor > MAX_FRESH_CUE_SHIFT + 1e-6) return { issue: `Cue ${index + 1} at ${anchor.toFixed(2)} s would start ${(start - anchor).toFixed(2)} s late; at most ${MAX_FRESH_CUE_SHIFT} s is allowed.` };
    if (start + length > duration + 1e-8) return { issue: `Cue ${index + 1} at ${anchor.toFixed(2)} s needs ${length.toFixed(2)} s of speech, but only ${Math.max(0, duration - start).toFixed(2)} s remains in the recording.` };
    fitted.push({ ...cue, start: String(start), end: String(end) });
    cursor = end;
  }
  return { cues: fitted };
}

function shorterNarrationProject(project: LectureProject, slots: LectureCue[], duration: number, issue: string): LectureProject {
  const windows = slots.map((cue, index) => {
    const available = Math.max(0, Number(slots[index + 1]?.start ?? duration) - Number(cue.start));
    return `Cue ${index + 1}: start ${cue.start} s, at most ${Math.max(1, Math.floor(available))} spoken words. Previous speech took ${cue.audio?.duration?.toFixed(2) ?? "unknown"} s.`;
  }).join("\n");
  return { ...project, guidance: `ONE SHORTER NARRATION RETRY: ${issue}\nPrefer the same ${slots.length} event slots, but omit or combine a cue if needed to keep speech short. Keep a concise overall opening before specific actions and a grounded closing takeaway after them; shorten these as needed rather than dropping them. Keep retained events in order and use conservative visible-event starts. Never describe an event before its visible timestamp; a combined cue must start at its latest included event. Use brief phrases, at most one spoken word per available second; omit extra explanation. Preserve the subject of retained events.\n${windows}\n${project.guidance}` };
}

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
    const freshlyDrafted = !cues.length;
    if (freshlyDrafted) {
      report("Drafting narration cues…");
      cues = await runtime.draft(part, index, project, signal);
    }
    if (!cues.length) throw new Error("No narration cues were produced. Add a script in audio settings and try again.");
    if (freshlyDrafted) cues = freshCueSlots(cues, part.duration);
    else if (cues.some((cue) => cueTimingError({ ...cue, audio: undefined }, { ...part, cues }))) throw new Error("Resolve cue timing issues before rendering.");
    const eventSlots = cues;
    for (let attempt = 0; attempt < (freshlyDrafted ? 2 : 1); attempt++) {
      const missing = new Set(missingCueVoices({ ...part, cues }, project.narrationDelivery).map(({ id }) => id));
      if (missing.size && project.voiceSelectionRequired) throw new Error("Choose a narration voice before generating this video.");
      for (const [cueIndex, cue] of cues.entries()) {
        signal.throwIfAborted();
        if (!missing.has(cue.id)) continue;
        report(`Generating ElevenLabs narration ${cueIndex + 1} of ${cues.length}…`);
        const audio = await runtime.voice(cue, project.voice?.id, signal, narrationDelivery(project.narrationDelivery));
        cues = cues.map((current, index) => index === cueIndex ? { ...current, audio } : current);
      }
      signal.throwIfAborted();
      if (!freshlyDrafted) break;
      const fitted = fitFreshCueAudio(cues, part.duration);
      if (fitted.cues) {
        cues = fitted.cues;
        report("Fitted narration speech to recording event times.");
        break;
      }
      if (attempt === 1) throw new Error(`Narration still cannot fit after one shorter draft. ${fitted.issue} Shorten the script in audio settings and try again.`);
      report(`Shortening narration once to fit the recording: ${fitted.issue}`);
      const retry = await runtime.draft(part, index, shorterNarrationProject(project, cues, part.duration, fitted.issue), signal);
      signal.throwIfAborted();
      cues = freshCueSlots(retry, part.duration, eventSlots);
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
    const custom = narrated && basis === "speech" && part.cues.some(({ audio }) => audio?.deliveryMode && audio.deliveryMode !== "neutral")
      ? drafts.map((draft) => ({ ...draft, text: cleanNarrationMarkup(draft.text) })).filter(({ text }) => text) : drafts;
    const next: LecturePart = { ...part, captions: { mode: "custom", custom }, captionBasis: basis,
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
