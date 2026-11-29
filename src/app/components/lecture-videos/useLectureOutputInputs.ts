"use client";

import { partFromVideo } from "./lectureMedia";
import { lectureOutputInput, saveLectureOutputResult, type LectureOutputKind } from "./lecture-output-inputs";
import type { LecturePart, LectureProject } from "./lectureProject";
import type { RunLectureTask } from "./LecturePartEditor";

export function useLectureOutputInputs(project: LectureProject, update: (change: (project: LectureProject) => LectureProject) => void, run: RunLectureTask) {
  return {
    captionPart: lectureOutputInput(project, "captions"),
    narrationPart: lectureOutputInput(project, "narration"),
    upload(kind: LectureOutputKind, file: File) {
      run(`Reading ${kind === "captions" ? "caption" : "narration"} video: ${file.name}`, async (signal) => {
        const part = await partFromVideo(file);
        signal.throwIfAborted();
        update((previous) => ({ ...previous, parts: [...previous.parts, part], selectedId: previous.selectedId ?? part.id,
          outputInputIds: { ...previous.outputInputIds, [kind]: part.id } }));
      });
    },
    clear(kind: LectureOutputKind) {
      update((previous) => ({ ...previous, outputInputIds: { ...previous.outputInputIds, [kind]: undefined } }));
    },
    commit(kind: LectureOutputKind, before: LecturePart, result: LecturePart) {
      let committed = false;
      update((previous) => {
        const next = saveLectureOutputResult(previous, kind, before, result);
        committed = next !== previous;
        return next;
      });
      return committed;
    },
  };
}
