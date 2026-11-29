import { requestLectureOutput } from "@/lib/lecture-output-transport";
import { extractVideoFrames } from "@/lib/narrate-video";
import { narrationDelivery, narrationPhrases, type NarrationDelivery, type NarrationPhrase } from "@/lib/lecture-narration-delivery";
import { audioFromBase64, withBlobUrl } from "./lectureMedia";
import { materialContext, partName, type LectureAudio, type LectureCue, type LecturePart, type LectureProject } from "./lectureProject";

export async function draftPartCues(part: LecturePart, index: number, project: LectureProject, signal: AbortSignal): Promise<LectureCue[]> {
  signal.throwIfAborted();
  const goal = project.goal?.trim().slice(0, 4000);
  const focus = part.focus.trim().slice(0, 5000);
  const guidance = project.guidance.trim().slice(0, 5000);
  const timestampNotes = [focus, goal, guidance].filter(Boolean).join("\n");
  const { frames, durationSec } = await withBlobUrl(part.source, (url) => extractVideoFrames(url, 18, { timestampNotes, signal }));
  signal.throwIfAborted();
  const materials = materialContext(project);
  const context = [
    project.title.trim() && `Project title: ${project.title.trim().slice(0, 300)}`,
    `Video ${index + 1} of ${project.parts.length}: ${partName(part, index).slice(0, 300)}`,
    project.parts.length > 1 && `Project sequence:\n${project.parts.map((item, i) => `${i + 1}. ${partName(item, i).slice(0, 180)}`).join("\n").slice(0, 5000)}`,
    goal && `Narration goal and audience: ${goal}`,
    focus && `Focus and timestamp notes for this video: ${focus}`,
    guidance && `Speaking guidance: ${guidance}`,
    project.sample.trim() && `Writing sample for style and cadence:\n${project.sample.trim().slice(0, 10000)}`,
    materials && `Reference material for factual context:\n${materials.slice(0, 24000)}`,
    "Draft narration only for the current video. Use the sequence for orientation and keep details about other videos out of this script.",
    "Allow time for pauses and synthesized speech. Use at most 1.5 spoken words per second of each cue. Keep any extra detail out of short cues.",
  ].filter(Boolean).join("\n\n");
  const result = await requestLectureOutput("narration", [frames, durationSec, context, narrationDelivery(project.narrationDelivery)], signal);
  signal.throwIfAborted();
  if ("error" in result) throw new Error(result.error);
  return result.segments.map(({ start, end, text, phrases }) => ({
    id: crypto.randomUUID(), start: String(Math.round(start * 1000) / 1000), end: String(Math.round(end * 1000) / 1000), text, ...(phrases && { phrases }),
  }));
}

async function synthesizePhrases(text: string, phrases: NarrationPhrase[], voiceId: string | undefined, signal: AbortSignal, delivery?: NarrationDelivery): Promise<LectureAudio> {
  signal.throwIfAborted();
  const settings = narrationDelivery(delivery);
  const response = await requestLectureOutput("voice", [text.trim(), voiceId, { phrases: phrases.filter((phrase) => phrase.text.trim()), expressive: settings.mode !== "neutral" }], signal);
  signal.throwIfAborted();
  if ("error" in response) throw new Error(response.error);
  const audio = await audioFromBase64(response.base64, response.mimeType);
  signal.throwIfAborted();
  return { ...audio, deliveryMode: settings.mode, ...(settings.mode === "custom" && { deliveryGuidance: settings.guidance }) };
}

export function synthesizeCue(cue: LectureCue, voiceId: string | undefined, signal: AbortSignal, delivery?: NarrationDelivery) {
  return synthesizePhrases(cue.text, narrationPhrases(cue.text, cue.phrases), voiceId, signal, delivery);
}

export function previewNarrationPhrase(phrase: NarrationPhrase, voiceId: string | undefined, signal: AbortSignal, delivery?: NarrationDelivery) {
  return synthesizePhrases(phrase.text, [phrase], voiceId, signal, delivery);
}
