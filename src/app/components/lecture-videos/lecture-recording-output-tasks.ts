import { buildLectureAnnouncement } from "./lecture-announcement";
import { lectureDownloads, type LectureDownload } from "./lecture-downloads";
import { lectureAnnouncementDownload } from "./lecture-output-downloads";
import { generateCaptionedLectureVideo, generateNarratedLectureVideo, runCombinedLectureVideoOutput } from "./lecture-output-generation";
import { sameLectureNarrationSettings, usesNarratedCaptionVideo, type LecturePart, type LectureProject } from "./lectureProject";
import { buildLectureRecordingDeck } from "./lecture-recording-deck";

type UpdateProject = (change: (project: LectureProject) => LectureProject) => void;
type Progress = (message: string) => void;

export async function generateLectureAnnouncementOutput(project: LectureProject, signal: AbortSignal, progress: Progress,
  update: UpdateProject, download: (file: LectureDownload, sourceIds?: readonly string[]) => void) {
  const result = await buildLectureAnnouncement(project, signal, progress);
  signal.throwIfAborted();
  const fields = { announcementTitle: result.title, announcementBody: result.message,
    announcementPartIds: result.partIds, announcementIssues: result.issues, announcementEvidence: result.evidence };
  update((previous) => ({ ...previous, ...fields }));
  const file = lectureAnnouncementDownload({ ...project, ...fields });
  if (file) download(file, result.partIds);
}

export function newRecordingOutputTasks(part: LecturePart, project: LectureProject, account: string, signal: AbortSignal,
  update: UpdateProject, download: (file: LectureDownload, sourceIds?: readonly string[]) => void) {
  const index = project.parts.indexOf(part);
  function complete(result: LecturePart, fields: Partial<LecturePart>, kind: LectureDownload["kind"], narratedSource?: LecturePart) {
    signal.throwIfAborted();
    // Outputs can finish in any order. Merge only the fields owned by this output.
    let committed = false;
    update((previous) => {
      const current = previous.parts.find(({ id }) => id === part.id);
      if (!current || current.source !== part.source || (narratedSource && (!sameLectureNarrationSettings(project, previous)
        || current.cues !== narratedSource.cues || current.audioMode !== narratedSource.audioMode || current.take !== narratedSource.take
        || current.mixSourceAudio !== narratedSource.mixSourceAudio))) return previous;
      committed = true;
      return { ...previous, parts: previous.parts.map((entry) => entry.id === part.id ? { ...entry, ...fields } : entry) };
    });
    if (!committed) throw new Error("The recording or narration settings changed while this output was running. Generate it again with the current settings.");
    const file = lectureDownloads(result, index).find((entry) => entry.kind === kind);
    if (file) download(file);
  }
  return {
    async video(progress: Progress) {
      const mode = project.videoOutputMode ?? "captions";
      const caption = async (source: LecturePart) => {
        const result = await generateCaptionedLectureVideo(source, signal, progress);
        const { captions, captionBasis, captionMedia, captionedOriginal, captionedNarrated } = result;
        complete(result, { captions, captionBasis, captionMedia, captionedOriginal, captionedNarrated },
          usesNarratedCaptionVideo(source) ? "captioned-narrated" : "captioned-original");
        return result;
      };
      const narrate = async (source: LecturePart) => {
        const result = await generateNarratedLectureVideo(source, index, project, signal, progress);
        const { cues, audioMode, output } = result;
        complete(result, { cues, audioMode, output }, "narrated", source);
        return result;
      };
      if (mode === "both") await runCombinedLectureVideoOutput(part, part, narrate, caption, signal);
      else if (mode === "narration") await narrate(part);
      else await caption(part);
    },
    async slides(progress: Progress) {
      const slideDeck = await buildLectureRecordingDeck(part, index, project, signal, progress, undefined, account);
      complete({ ...part, slideDeck }, { slideDeck }, "slides");
    },
    announcement(progress: Progress) {
      return generateLectureAnnouncementOutput({ ...project, parts: [part] }, signal, progress, update, download);
    },
  };
}
