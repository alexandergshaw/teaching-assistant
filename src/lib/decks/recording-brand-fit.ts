import { PROCESS_MIN_STEPS, type ProcessGraphic } from "../slide-graphics";

export const MAX_RECORDING_BRAND_SLIDES = 12;
// The writer and fixed exemplars use 12 logical slides. Flexible templates
// also accept checked reference pages and continuations created after writing.
export const MAX_RECORDING_EXPORT_SLIDES = 48;
export const MAX_RECORDING_SLIDES_JSON_BYTES = 256 * 1024;
export const MAX_RECORDING_DRAFT_REQUEST_BYTES = MAX_RECORDING_SLIDES_JSON_BYTES + 16 * 1024;
export const MAX_RECORDING_BRAND_BULLETS = 6;
export const MAX_RECORDING_BRAND_TITLE_LENGTH = 160;
export const MAX_RECORDING_BRAND_BULLET_LENGTH = 240;
export const MAX_BRANDED_RECORDING_PPTX_BYTES = 64 * 1024 * 1024;

export type RecordingBrandFit =
  | { kind: "fixed"; bulletSlots: number[] }
  | { kind: "layout" };

export type RecordingDiagramCitation = { quote: string; start: number; end: number; frame?: number };
export type RecordingBrandSlide = { title: string; bullets: string[]; graphic?: ProcessGraphic; graphicSources?: RecordingDiagramCitation[]; keepTogether?: [number, number][] };

export function recordingBrandTitle(value: unknown): value is string {
  return validText(value, MAX_RECORDING_BRAND_TITLE_LENGTH);
}

function validText(text: unknown, limit: number): text is string {
  return typeof text === "string" && !!text.trim() && text.length <= limit && text.isWellFormed() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/.test(text);
}

function validGraphic(value: unknown): value is ProcessGraphic {
  if (!value || typeof value !== "object" || !("kind" in value) || value.kind !== "process" || !("steps" in value)
    || !Array.isArray(value.steps) || value.steps.length < PROCESS_MIN_STEPS || value.steps.length > 4) return false;
  return value.steps.every((step) => step && typeof step === "object" && validText(step.label, 55)
    && (step.caption === undefined || validText(step.caption, 95)));
}

function validRanges(value: unknown, bullets: number): boolean {
  return Array.isArray(value) && value.length <= MAX_RECORDING_BRAND_BULLETS
    && value.every((range) => Array.isArray(range) && range.length === 2 && range.every(Number.isInteger)
      && range[0] >= 0 && range[0] < range[1] && range[1] < bullets);
}

function validDiagramSources(sources: unknown, graphic?: ProcessGraphic): boolean {
  return !!graphic && Array.isArray(sources) && sources.length === graphic.steps.length && sources.every((item, index) =>
    item && typeof item === "object" && validText(item.quote, MAX_RECORDING_BRAND_BULLET_LENGTH)
    && Number.isSafeInteger(item.start) && Number.isSafeInteger(item.end) && item.start >= 0 && item.start < item.end && item.end <= item.quote.length
    && item.quote.slice(item.start, item.end) === graphic.steps[index].label
    && (item.frame === undefined || (Number.isSafeInteger(item.frame) && item.frame >= 0)));
}

export function recordingBrandFit(value: unknown): value is RecordingBrandFit {
  if (!value || typeof value !== "object" || !("kind" in value)) return false;
  if (value.kind === "layout") return true;
  return value.kind === "fixed" && "bulletSlots" in value && Array.isArray(value.bulletSlots)
    && value.bulletSlots.length > 0 && value.bulletSlots.length <= MAX_RECORDING_BRAND_SLIDES
    && value.bulletSlots.every((slots) => Number.isSafeInteger(slots) && slots >= 0 && slots <= MAX_RECORDING_BRAND_BULLETS);
}

export function recordingBrandSlides(value: unknown): value is RecordingBrandSlide[] {
  const valid = Array.isArray(value) && value.length > 0 && value.length <= MAX_RECORDING_EXPORT_SLIDES
    && value.every((slide) => slide && typeof slide === "object" && recordingBrandTitle(slide.title)
      && Array.isArray(slide.bullets) && slide.bullets.length <= MAX_RECORDING_BRAND_BULLETS
      && slide.bullets.every((bullet: unknown) => validText(bullet, MAX_RECORDING_BRAND_BULLET_LENGTH))
      && (slide.graphic === undefined || validGraphic(slide.graphic))
      && (slide.graphicSources === undefined || validDiagramSources(slide.graphicSources, slide.graphic))
      && (slide.keepTogether === undefined || validRanges(slide.keepTogether, slide.bullets.length)));
  if (!valid) return false;
  try { return new TextEncoder().encode(JSON.stringify(value)).byteLength <= MAX_RECORDING_SLIDES_JSON_BYTES; }
  catch { return false; }
}
