import type { LecturePart, LectureProject } from "./lectureProject";

export type LectureOutputKind = "captions" | "narration";

export function lectureOutputInput(project: LectureProject, kind: LectureOutputKind): LecturePart | undefined {
  return project.parts.find((part) => part.id === project.outputInputIds?.[kind]) ?? project.parts.find((part) => part.id === project.selectedId);
}

export function saveLectureOutputResult(project: LectureProject, kind: LectureOutputKind, before: LecturePart, result: LecturePart): LectureProject {
  const input = lectureOutputInput(project, kind);
  if (input?.id !== before.id || input.source !== before.source) return project;
  if (kind === "captions" && (input.output !== before.output || input.captions !== before.captions)) return project;
  if (kind === "narration" && (input.cues !== before.cues || input.audioMode !== before.audioMode || input.take !== before.take || input.mixSourceAudio !== before.mixSourceAudio)) return project;
  const fields = kind === "captions" ? {
    captions: result.captions, captionBasis: result.captionBasis, captionMedia: result.captionMedia,
    captionedOriginal: result.captionedOriginal, captionedNarrated: result.captionedNarrated,
  } : { cues: result.cues, audioMode: result.audioMode, output: result.output };
  return { ...project, parts: project.parts.map((current) => current.id === before.id ? { ...current, ...fields } : current) };
}
