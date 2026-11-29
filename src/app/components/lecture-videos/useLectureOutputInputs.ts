"use client";

import { useLayoutEffect, useRef } from "react";
import { focusLectureSection } from "./lectureControls";
import { partFromVideo } from "./lectureMedia";
import { lectureOutputInput, saveLectureOutputResult, type LectureOutputKind } from "./lecture-output-inputs";
import type { LecturePart, LectureProject } from "./lectureProject";
import type { RunLectureTask } from "./LecturePartEditor";

export function useLectureOutputInputs(project: LectureProject, update: (change: (project: LectureProject) => LectureProject) => void, run: RunLectureTask) {
  const pendingFocus = useRef<{ id: string; section: string } | null>(null);
  useLayoutEffect(() => {
    if (pendingFocus.current?.id !== project.selectedId) return;
    focusLectureSection(pendingFocus.current.section);
    pendingFocus.current = null;
  }, [project.selectedId]);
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
    openSettings(kind: LectureOutputKind, section: string) {
      const part = lectureOutputInput(project, kind);
      if (!part) return;
      if (part.id === project.selectedId) { focusLectureSection(section); return; }
      pendingFocus.current = { id: part.id, section };
      update((previous) => ({ ...previous, selectedId: part.id }));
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
