import type { generateVisualLectureCaptionsAction } from "@/app/actions/lecture-visual-captions";
import type { generateSlidesAction, generateVideoNarrationAction } from "@/app/actions/media";
import type { synthesizeNarrationAction } from "@/app/actions/media-voice";
import type { readLectureAnnouncementEvidenceAction, draftLectureRecordingAnnouncementAction } from "@/app/actions/lecture-recording-announcement";
import { UPLOAD_WIRE_BUDGET_BYTES, checkWireBudget } from "./upload-budget";
import { readBoundedZipStream } from "./grade/bounded-zip-stream";
import { isNarrationVoiceOptions, type NarrationDelivery, type NarrationVoiceOptions } from "./lecture-narration-delivery";

export type LectureOutputArgs = {
  visual: Parameters<typeof generateVisualLectureCaptionsAction>;
  narration: [frames: Parameters<typeof generateVideoNarrationAction>[0], duration: number, context: string, delivery?: NarrationDelivery];
  voice: [text: string, voice?: string, options?: NarrationVoiceOptions];
  slides: [prompt: string, recording?: Parameters<typeof generateSlidesAction>[2]];
  evidence: Parameters<typeof readLectureAnnouncementEvidenceAction>;
  announcement: Parameters<typeof draftLectureRecordingAnnouncementAction>;
};
type LectureOutputResult = {
  visual: Awaited<ReturnType<typeof generateVisualLectureCaptionsAction>>;
  narration: Awaited<ReturnType<typeof generateVideoNarrationAction>>;
  voice: Awaited<ReturnType<typeof synthesizeNarrationAction>>;
  slides: Awaited<ReturnType<typeof generateSlidesAction>>;
  evidence: Awaited<ReturnType<typeof readLectureAnnouncementEvidenceAction>>;
  announcement: Awaited<ReturnType<typeof draftLectureRecordingAnnouncementAction>>;
};
export type LectureOutputRequest = { [K in keyof LectureOutputArgs]: { operation: K; args: LectureOutputArgs[K] } }[keyof LectureOutputArgs];
export const LECTURE_OUTPUT_RESPONSE_BYTES = 8 * 1024 * 1024;
export const LECTURE_OUTPUT_WAIT_MS = 125_000;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value);
function validResponse(operation: keyof LectureOutputArgs, value: unknown): boolean {
  if (!record(value)) return false;
  if ("error" in value) return typeof value.error === "string" && !!value.error.trim();
  switch (operation) {
    case "voice": return typeof value.base64 === "string" && !!value.base64 && typeof value.mimeType === "string" && value.mimeType.startsWith("audio/");
    case "narration": return Array.isArray(value.segments) && value.segments.length > 0 && value.segments.every((cue) => record(cue) && finite(cue.start) && finite(cue.end) && Number(cue.end) > Number(cue.start) && typeof cue.text === "string" && !!cue.text.trim()
      && (cue.phrases === undefined || isNarrationVoiceOptions(cue.text, { phrases: cue.phrases })));
    case "visual": return Array.isArray(value.drafts) && value.drafts.length > 0 && value.drafts.length <= 500 && value.drafts.every((cue) => record(cue) && typeof cue.id === "string" && typeof cue.start === "string" && typeof cue.end === "string" && cue.start.trim() && cue.end.trim() && Number.isFinite(Number(cue.start)) && Number(cue.start) >= 0 && Number(cue.end) > Number(cue.start) && typeof cue.text === "string" && cue.text.trim() && cue.text.length <= 500);
    case "slides": return typeof value.presentationTitle === "string" && Array.isArray(value.slides) && value.slides.length > 0 && value.slides.every((slide) => record(slide) && typeof slide.title === "string" && strings(slide.bullets));
    case "evidence": return Array.isArray(value.sections) && value.sections.every((section) => record(section) && typeof section.id === "string" && typeof section.title === "string" && typeof section.kind === "string" && strings(section.instructions) && strings(section.anchors) && Array.isArray(section.evidence) && section.evidence.every((item) => record(item) && typeof item.source === "string" && typeof item.quote === "string")) && validIssues(value.issues);
    case "announcement": return typeof value.title === "string" && typeof value.message === "string" && !!value.message.trim() && validIssues(value.issues);
  }
}
function validIssues(value: unknown): boolean {
  return Array.isArray(value) && value.every((issue) => record(issue) && typeof issue.message === "string" && (issue.timeSec === undefined || finite(issue.timeSec)));
}

/** Plain fetch requests can run concurrently; each keeps the existing action's result/error contract. */
export async function requestLectureOutput<K extends keyof LectureOutputArgs>(operation: K, args: LectureOutputArgs[K], signal?: AbortSignal): Promise<LectureOutputResult[K]> {
  const requestSignal = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(LECTURE_OUTPUT_WAIT_MS)]);
  requestSignal.throwIfAborted();
  const body = JSON.stringify({ operation, args });
  const budget = checkWireBudget(new TextEncoder().encode(body).byteLength, "Recording output", UPLOAD_WIRE_BUDGET_BYTES);
  if (!budget.ok) throw new Error(budget.error);
  const response = await fetch("/api/lecture-output", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body, signal: requestSignal });
  if (!response.body) throw new Error("The recording output response was empty.");
  const blob = await readBoundedZipStream(response.body, LECTURE_OUTPUT_RESPONSE_BYTES, requestSignal, "The recording output response was too large.");
  requestSignal.throwIfAborted();
  let result: unknown;
  try { result = JSON.parse(await blob.text()); } catch { throw new Error("The recording output response was invalid."); }
  if (!response.ok) throw new Error(record(result) && typeof result.error === "string" ? result.error : `Recording output failed: HTTP ${response.status}`);
  if (!validResponse(operation, result)) throw new Error("The recording output response was invalid.");
  return result as LectureOutputResult[K];
}
