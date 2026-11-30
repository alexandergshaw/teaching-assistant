import { generateLectureAnnouncementOutput } from "./lecture-recording-output-tasks";
import { buildLectureRecordingDeck } from "./lecture-recording-deck";
import { generateCaptionedLectureVideo, generateNarratedLectureVideo } from "./lecture-output-generation";
import { prepareLectureNarrationWav } from "./lecture-export-audio";
import { lectureDownloads, type LectureDownload } from "./lecture-downloads";
import type { LecturePart, LectureProject } from "./lectureProject";
import type { RecordingHistoryKind } from "./recording-history-store";

export async function generateHistoryFiles(kind: RecordingHistoryKind, parts: LecturePart[], settings: LectureProject,
  account: string, prompt: string, signal: AbortSignal, progress: (message: string) => void, variant?: string): Promise<LectureDownload[]> {
  const part = parts[0];
  if (!part || (kind !== "announcement" && parts.length !== 1)) throw new Error("Choose a recording for the requested output.");
  const project = { ...settings, parts, selectedId: part.id, revisionInstructions: prompt };
  if (kind === "announcement") {
    const files: LectureDownload[] = [];
    await generateLectureAnnouncementOutput(project, signal, progress, () => {}, (file) => files.push(file));
    return files;
  }
  if (kind === "slides") {
    const slideDeck = await buildLectureRecordingDeck(part, 0, project, signal, progress, undefined, account);
    return lectureDownloads({ ...part, slideDeck }, 0).filter(file => file.kind === "slides");
  }
  if (kind === "narration") {
    const source = prompt ? { ...part, cues: [] } : part;
    const result = await generateNarratedLectureVideo(source, 0, { ...project, guidance: [project.guidance, prompt].filter(Boolean).join("\n") }, signal, progress);
    const narrationWav = await prepareLectureNarrationWav(result, signal);
    return lectureDownloads({ ...result, narrationWav }, 0).filter(file => ["narrated", "narration", "transcript"].includes(file.kind));
  }
  const source = { ...part, audioMode: "source" as const, output: undefined, captions: undefined, revisionInstructions: prompt };
  const captionSource = variant === "captioned-narrated" ? await generateNarratedLectureVideo(part, 0, project, signal, progress) : source;
  const result = await generateCaptionedLectureVideo(captionSource, signal, progress);
  return lectureDownloads(result, 0).filter(file => ["captioned-original", "captioned-narrated", "captions", "transcript"].includes(file.kind));
}
