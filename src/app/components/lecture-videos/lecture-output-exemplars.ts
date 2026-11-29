import { MAX_RECORDING_DRAFT_REQUEST_BYTES } from "@/lib/decks/recording-brand-fit";

// Leave room for multipart fields and the slide draft below the hosting request cap.
export const MAX_LECTURE_EXEMPLAR_BYTES = 4 * 1024 * 1024;
export const MAX_ANNOUNCEMENT_EXEMPLAR_BYTES = 2.5 * 1024 * 1024;
export const MAX_LECTURE_EXEMPLAR_REQUEST_BYTES = MAX_LECTURE_EXEMPLAR_BYTES + MAX_RECORDING_DRAFT_REQUEST_BYTES;

export function lectureExemplarError(file: File, kind: "slides" | "announcement"): string | undefined {
  const limit = kind === "slides" ? MAX_LECTURE_EXEMPLAR_BYTES : MAX_ANNOUNCEMENT_EXEMPLAR_BYTES;
  if (!file.size || file.size > limit) return `Choose a nonempty exemplar up to ${kind === "slides" ? "4" : "2.5"} MB.`;
  if (!(kind === "slides" ? /\.(pptx|potx)$/i : /\.(txt|md|docx)$/i).test(file.name)) {
    return kind === "slides" ? "Choose a PPTX or POTX exemplar." : "Choose a TXT, MD, or DOCX announcement exemplar.";
  }
}
