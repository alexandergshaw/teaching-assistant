import { figurePlaceholder } from "@/lib/decks/recording-data-figure";
import { requestLectureOutput } from "@/lib/lecture-output-transport";
import type { generateSlidesAction } from "@/app/actions/media";
import { extractVideoFrames } from "@/lib/narrate-video";
import { VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS } from "../walkthrough-announcement/walkthrough-video-limits";
import { transcribeLectureRecordingSpeech } from "./lecture-caption-transcription";
import { withBlobUrl } from "./lectureMedia";
import { materialContext, partName, type LecturePart, type LectureProject, type LectureSlideDeck } from "./lectureProject";
import { openLectureDeckBrand } from "./lecture-deck-branding";

const MAX_DECK_FRAMES = 18;
const DECK_READ_TIMEOUT_MS = 240_000;
const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

const browserDeck = (signal: AbortSignal) => ({
  frames: (part: LecturePart, signal: AbortSignal) => withBlobUrl(part.source, async (url) => {
    const { frames } = await extractVideoFrames(url, MAX_DECK_FRAMES, { timestampNotes: part.focus.slice(0, 4000), profile: "announcement", signal });
    return frames;
  }),
  speech: transcribeLectureRecordingSpeech,
  slides: (context: string, _provider: Parameters<typeof generateSlidesAction>[1], recording: Parameters<typeof generateSlidesAction>[2]) => requestLectureOutput("slides", [context, recording], signal),
  brand: openLectureDeckBrand,
  async pptx(slides: { presentationTitle: string; slides: { title: string; bullets: string[] }[] }) {
    const { buildSlidesPptx } = await import("@/lib/pptx");
    return buildSlidesPptx(slides);
  },
});

export function lectureSlideDeckBlocker(part: LecturePart): string | undefined {
  if (!part.source.size || !Number.isFinite(part.duration) || part.duration <= 0) return "Add a readable recording first.";
  if (part.source.size > VIDEO_MAX_BYTES || part.duration > VIDEO_MAX_SECONDS) {
    return "Slide decks can be generated from recordings up to 20 minutes and 250 MB.";
  }
}

export async function buildLectureRecordingDeck(
  part: LecturePart, index: number, project: LectureProject, signal: AbortSignal,
  progress: (value: string) => void, runtime: Omit<ReturnType<typeof browserDeck>, "brand"> & Partial<Pick<ReturnType<typeof browserDeck>, "brand">> = browserDeck(signal),
  account?: string,
): Promise<LectureSlideDeck> {
  const blocker = lectureSlideDeckBlocker(part);
  if (blocker) throw new Error(blocker);
  signal.throwIfAborted();
  const template = project.slideDeckExemplar ?? project.slideDeckBranding;
  if (template && !account) throw new Error("Sign in to use the selected institution template.");
  if (template) progress("Checking the selected PowerPoint template…");
  const brand = template && account ? await (runtime.brand ?? openLectureDeckBrand)(account, template, signal) : undefined;
  signal.throwIfAborted();
  const readSignal = AbortSignal.any([signal, AbortSignal.timeout(DECK_READ_TIMEOUT_MS)]);
  progress("Reading the original recording…");
  const [visual, audio] = await Promise.allSettled([
    runtime.frames(part, readSignal), runtime.speech(part, readSignal, progress),
  ]);
  signal.throwIfAborted();

  const frames = visual.status === "fulfilled" ? visual.value : [];
  const speech = audio.status === "fulfilled" ? audio.value.text.trim() : "";
  if (!frames.length && !speech) {
    throw new Error("No readable frames or spoken content were available. Choose a recording with visible material or audible speech.");
  }
  const warnings: string[] = [];
  if (!frames.length) warnings.push("The deck used spoken content because the original video frames could not be read.");
  if (audio.status === "rejected") warnings.push("The recording’s audio could not be transcribed. The deck used visible material.");
  else if (!speech) warnings.push("No speech was detected. The deck used visible material.");
  else if (audio.value.truncated) warnings.push("The spoken transcript reached the source text limit. Review the deck for omitted topics.");

  const materials = materialContext(project).slice(0, 16000).trim();
  const context = [
    `Recording: ${partName(part, index).slice(0, 300)}`,
    project.title.trim() && `Project title: ${project.title.trim().slice(0, 300)}`,
    project.goal?.trim() && `Audience and goal: ${project.goal.trim().slice(0, 2000)}`,
    part.focus.trim() && `Recording focus and notes: ${part.focus.trim().slice(0, 4000)}`,
    project.revisionInstructions && `Instructor revision request (preserve recording facts): ${project.revisionInstructions.slice(0, 2000)}`,
    materials && `Supporting project material:\n${materials}`,
  ].filter(Boolean).join("\n\n");

  progress("Drafting editable slides…");
  const draft = await runtime.slides(context, "gemini", { frames, transcript: speech, ...(brand && { brandFit: brand.fit }) });
  signal.throwIfAborted();
  if ("error" in draft) throw new Error(draft.error);

  progress("Preparing the PowerPoint file…");
  const slides = [...draft.slides];
  const figure = draft.dataFigure;
  const useFigure = figure && brand?.fit.kind !== "fixed";
  if (useFigure) {
    slides.splice(Math.min(2, slides.length), 0, { title: figure.title, bullets: [figurePlaceholder] });
  } else if (figure) warnings.push("The fixed template has no additional slide slot for the original chart.");
  const embed = async (bytes: ArrayBuffer) => {
    if (!figure || !useFigure) return bytes;
    const frame = frames[figure.frame - 1];
    if (!frame) throw new Error("The source chart frame was unavailable.");
    const image = new Image();
    image.src = "data:image/jpeg;base64," + frame.base64;
    await image.decode();
    signal.throwIfAborted();
    const { embedRecordingDataFigure } = await import("@/lib/decks/recording-data-figure-export");
    return embedRecordingDataFigure(bytes, frame.base64, figure.description, image.naturalWidth / image.naturalHeight);
  };
  if (brand && template) {
    const filled = await brand.fill(slides, draft.presentationTitle);
    const blob = useFigure ? new Blob([await embed(await filled.arrayBuffer())], { type: PPTX }) : filled;
    signal.throwIfAborted();
    return { blob, title: draft.presentationTitle, warnings, branding: template instanceof File
      ? { acronym: "Uploaded exemplar", fileId: "local", fileName: template.name } : template };
  }
  const bytes = await embed(await runtime.pptx({ ...draft, slides }));
  signal.throwIfAborted();
  if (!bytes.byteLength) throw new Error("The PowerPoint file could not be created.");
  return { blob: new Blob([bytes], { type: PPTX }), title: draft.presentationTitle, warnings };
}
