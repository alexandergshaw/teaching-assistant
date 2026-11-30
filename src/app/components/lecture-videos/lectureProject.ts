import { lectureCaptionMode, type LectureCaptionSettings } from "./lecture-captions";
import type { LectureDeckBranding } from "./lecture-deck-branding";
import type { AnnouncementIssue } from "@/lib/lecture-recording-announcement";
import type { LectureAnnouncementEvidence } from "./lecture-announcement";
import type { LectureAutomaticSettings } from "./lecture-automatic-outputs";
import { narrationDelivery, type NarrationDelivery, type NarrationPhrase } from "@/lib/lecture-narration-delivery";

export type LectureAudio = {
  blob: Blob;
  duration: number;
  name: string;
  deliveryMode?: NarrationDelivery["mode"];
  deliveryGuidance?: string;
};

export type LectureCue = {
  id: string;
  start: string;
  end: string;
  text: string;
  phrases?: NarrationPhrase[];
  audio?: LectureAudio;
};

export type LectureSlideDeck = { blob: Blob; title: string; warnings: string[]; branding?: LectureDeckBranding };

export type LecturePart = {
  id: string;
  title: string;
  focus: string;
  revisionInstructions?: string;
  source: File;
  duration: number;
  cues: LectureCue[];
  audioMode: "source" | "cues" | "take";
  captions?: LectureCaptionSettings;
  captionBasis?: "speech" | "screens";
  captionMedia?: "original" | "narrated";
  take?: LectureAudio;
  output?: Blob;
  narrationWav?: Blob;
  captionedOriginal?: Blob;
  captionedNarrated?: Blob;
  slideDeck?: LectureSlideDeck;
  watchUrl: string;
  mixSourceAudio?: boolean;
};

export type LectureMaterial = {
  id: string;
  name: string;
  text: string;
  truncated: boolean;
};

export type LectureVideoOutputMode = "narration" | "captions" | "both";

export type LectureProject = {
  title: string;
  goal?: string;
  materials: string;
  materialFiles: LectureMaterial[];
  guidance: string;
  revisionInstructions?: string;
  sample: string;
  narrationDelivery?: NarrationDelivery;
  voice?: { id: string; name: string };
  institutionAcronym?: string;
  voiceSelectionRequired?: boolean;
  slideDeckBranding?: LectureDeckBranding;
  slideDeckExemplar?: File;
  announcementExemplar?: { name: string; text: string };
  parts: LecturePart[];
  selectedId: string | null;
  outputInputIds?: { captions?: string; narration?: string };
  autoGenerate?: LectureAutomaticSettings;
  videoOutputMode?: LectureVideoOutputMode;
  announcementTitle: string;
  announcementBody: string;
  announcementPartIds?: string[];
  announcementIssues?: AnnouncementIssue[];
  announcementEvidence?: LectureAnnouncementEvidence[];
  resourceUrl: string;
  starterUrl: string;
  announcementScope?: string;
  shareSystemAudio?: boolean;
};

export function emptyProject(): LectureProject {
  return {
    title: "",
    materials: "",
    materialFiles: [],
    guidance: "",
    sample: "",
    parts: [],
    selectedId: null,
    announcementTitle: "",
    announcementBody: "",
    resourceUrl: "",
    starterUrl: "",
  };
}

export function usesNarratedCaptionVideo(part: LecturePart): boolean {
  return part.audioMode !== "source" && !!part.output?.size;
}

type StoredProject = { revision: number; project: LectureProject };

function decodeProject(stored?: StoredProject | LectureProject): StoredProject {
  if (stored && "revision" in stored) {
    return { revision: stored.revision, project: { ...emptyProject(), ...stored.project } };
  }
  return { revision: 0, project: { ...emptyProject(), ...stored } };
}

function openProjectDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("teaching-assistant-lecture-videos", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("projects");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadLectureProject(account: string): Promise<StoredProject> {
  const db = await openProjectDb();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction("projects").objectStore("projects").get(account);
      request.onsuccess = () => resolve(decodeProject(request.result));
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export function partName(part: LecturePart, index: number): string {
  return part.title.trim() || `Part ${index + 1}`;
}

export function removeProjectVoiceReference(project: LectureProject, id: string, wasDefault: boolean): LectureProject {
  if (project.voice ? project.voice.id !== id : !wasDefault) return project;
  return { ...project, voice: undefined, voiceSelectionRequired: true };
}

export function materialContext(project: LectureProject): string {
  return [project.materials.trim(), ...project.materialFiles.map((file) => `${file.name}\n${file.text}`)]
    .filter(Boolean)
    .join("\n\n");
}

export function assignCues(part: LecturePart, cues: LectureCue[]): LecturePart {
  return { ...part, cues, output: part.audioMode === "cues" ? undefined : part.output };
}

export function changePartCue(part: LecturePart, id: string, change: (cue: LectureCue) => LectureCue): LecturePart {
  return assignCues(part, part.cues.map((cue) => cue.id === id ? change(cue) : cue));
}

export function applyCueVoice(part: LecturePart, original: LecturePart, drafted: LectureCue, audio: LectureAudio): LecturePart {
  const current = part.cues.find(({ id }) => drafted.id === id);
  if (part.source !== original.source || (part.audioMode !== original.audioMode && part.audioMode !== "cues")
    || !current || current.text !== drafted.text || current.phrases !== drafted.phrases
    || current.start !== drafted.start || current.end !== drafted.end) return part;
  return changePartCue({ ...part, audioMode: "cues" }, current.id, (cue) => ({ ...cue, audio }));
}

export function sameLectureNarrationSettings(previous: LectureProject, next: LectureProject): boolean {
  const before = narrationDelivery(previous.narrationDelivery);
  const after = narrationDelivery(next.narrationDelivery);
  return previous.voice?.id === next.voice?.id && !!previous.voiceSelectionRequired === !!next.voiceSelectionRequired
    && before.mode === after.mode && (before.mode !== "custom" || before.guidance === after.guidance);
}

export function keepCurrentLectureExports(previous: LecturePart, next: LecturePart): LecturePart {
  const sourceChanged = previous.source !== next.source || previous.duration !== next.duration;
  const cuesChanged = previous.cues !== next.cues;
  const captionMode = lectureCaptionMode(next);
  const captionTrackChanged = sourceChanged || previous.captions !== next.captions
    || lectureCaptionMode(previous) !== captionMode || (captionMode === "narration" && cuesChanged);
  const narratedInputsChanged = captionTrackChanged || previous.output !== next.output || previous.audioMode !== next.audioMode
    || (next.audioMode === "cues" && cuesChanged)
    || (next.audioMode === "take" && previous.take !== next.take)
    || (next.audioMode !== "source" && previous.mixSourceAudio !== next.mixSourceAudio);
  if (!sourceChanged && !cuesChanged && !captionTrackChanged && !narratedInputsChanged) return next;
  return {
    ...next,
    narrationWav: sourceChanged || cuesChanged ? undefined : next.narrationWav,
    captionedOriginal: sourceChanged || (captionTrackChanged && previous.captionedOriginal === next.captionedOriginal) ? undefined : next.captionedOriginal,
    captionedNarrated: sourceChanged || (narratedInputsChanged && previous.captionedNarrated === next.captionedNarrated) ? undefined : next.captionedNarrated,
    slideDeck: sourceChanged ? undefined : next.slideDeck,
  };
}

export function missingCueVoices(part: LecturePart, delivery?: NarrationDelivery): LectureCue[] {
  return part.cues.filter((cue) => cue.text.trim() && (!cue.audio || (delivery
    && ((cue.audio.deliveryMode ?? "neutral") !== delivery.mode || (delivery.mode === "custom" && cue.audio.deliveryGuidance !== delivery.guidance)))));
}

const TIMING_TOLERANCE = 0.08;

export function cueTimingError(cue: LectureCue, part: LecturePart): string | undefined {
  const start = Number(cue.start);
  const end = Number(cue.end);
  if (!cue.start.trim() || !cue.end.trim() || !Number.isFinite(start) || !Number.isFinite(end)
    || start < 0 || end <= start || end > part.duration + TIMING_TOLERANCE) {
    return `Enter a start and end within the ${part.duration.toFixed(1)} s recording.`;
  }
  if (cue.audio && cue.audio.duration > end - start + TIMING_TOLERANCE) {
    return `The voice clip is ${cue.audio.duration.toFixed(1)} s and the cue allows ${(end - start).toFixed(1)} s. Shorten the script or extend the cue.`;
  }
  if (part.cues.some((other) => other.id !== cue.id && other.start.trim() && other.end.trim()
    && Number(other.start) < end - TIMING_TOLERANCE && Number(other.end) > start + TIMING_TOLERANCE)) {
    return "This cue overlaps another cue.";
  }
}

export function renderBlocker(part: LecturePart): string | undefined {
  if (part.audioMode === "source") return;
  if (part.audioMode === "take") {
    if (!part.take) return "Import the finished voice take for this part.";
    if (part.take.duration > part.duration + TIMING_TOLERANCE) {
      return `The take is ${(part.take.duration - part.duration).toFixed(1)} s longer than the video. Trim it before rendering.`;
    }
    return;
  }
  if (!part.cues.length) return "Add narration cues or import a full take.";
  if (part.cues.some((cue) => cueTimingError(cue, part))) return "Resolve cue timing issues before rendering.";
  if (part.cues.some((cue) => !cue.audio)) return "Generate audio for every cue before rendering.";
}
