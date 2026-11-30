import { requestLectureOutput, type LectureOutputArgs } from "@/lib/lecture-output-transport";
import { announcementFrameLimit, MAX_VISUAL_CAPTION_FRAMES } from "@/lib/announcement-frame-selection";
import { extractVideoFrames } from "@/lib/narrate-video";
import { NoLectureSpeechError, transcribeLectureCaptions } from "./lecture-caption-transcription";
import type { LectureCaptionDraft } from "./lecture-captions";
import { withBlobUrl } from "./lectureMedia";
import type { LecturePart } from "./lectureProject";

const browserCaptions = (signal: AbortSignal) => ({
  speech: transcribeLectureCaptions,
  frames: (source: Blob, signal: AbortSignal, duration: number) => withBlobUrl(source, async (url) =>
    (await extractVideoFrames(url, Math.min(announcementFrameLimit(duration), MAX_VISUAL_CAPTION_FRAMES), { signal, timestampNotes: "", profile: "announcement" })).frames),
  visual: (input: LectureOutputArgs["visual"][0]) => requestLectureOutput("visual", [input], signal),
});

/** Inspect the exact source video selected for captioning; never substitute an unrendered audio take. */
export async function generateLectureCaptionDrafts(part: LecturePart, signal: AbortSignal, progress: (value: string) => void, runtime = browserCaptions(signal)): Promise<{ drafts: LectureCaptionDraft[]; basis: "speech" | "screens" }> {
  signal.throwIfAborted();
  try {
    const drafts = await runtime.speech({ blob: part.source, duration: part.duration, kind: "video" }, signal, progress, undefined, true);
    signal.throwIfAborted();
    return { drafts, basis: "speech" };
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof NoLectureSpeechError)) throw error;
  }
  progress("No speech detected. Describing the visible screens…");
  const frames = await runtime.frames(part.source, signal, part.duration);
  signal.throwIfAborted();
  const result = await runtime.visual({ frames, duration: part.duration, ...(part.revisionInstructions && { instructions: part.revisionInstructions }) });
  signal.throwIfAborted();
  if ("error" in result) throw new Error(result.error);
  return { drafts: result.drafts, basis: "screens" };
}
