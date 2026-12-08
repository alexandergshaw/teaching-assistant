import { deriveAnnouncementOutline } from "@/lib/announcement-outline";
import { EMPTY_ANNOUNCEMENT_OUTLINE } from "@/lib/announcement-outline-types";
import { PROMPT_ANNOUNCEMENT_MAX_CHARS } from "@/lib/prompt-announcement-prompt";
import type { PromptAnnouncementDraftRequest } from "@/lib/prompt-announcement-types";
import { lectureExemplarError } from "../lecture-videos/lecture-output-exemplars";

export const ANNOUNCEMENT_EXAMPLE_MAX_CHARS = 16000;
export function announcementExampleText(text: string): string {
  if (!text.trim()) throw new Error("The example has no readable text.");
  if (text.length > ANNOUNCEMENT_EXAMPLE_MAX_CHARS) throw new Error(`Choose an example of at most ${ANNOUNCEMENT_EXAMPLE_MAX_CHARS.toLocaleString("en-US")} characters. Nothing was truncated.`);
  if (text.includes("\u0000")) throw new Error("Choose a readable text or DOCX announcement example.");
  return text.replace(/^\uFEFF/, "");
}
export async function readAnnouncementExample(file: File): Promise<string> {
  const error = lectureExemplarError(file, "announcement");
  if (error) throw new Error(error);
  if (/\.(md|txt)$/i.test(file.name)) return announcementExampleText(await file.text());
  const [{ extractDeckSourceFileAction }, { readBase64 }] = await Promise.all([import("@/app/actions/deck-source"), import("../lecture-videos/lectureMedia")]);
  const result = await extractDeckSourceFileAction(file.name, await readBase64(file));
  if ("error" in result) throw new Error(result.error);
  if (result.receipt.truncated) throw new Error("Choose a shorter example. The extracted document was too long; nothing was applied.");
  return announcementExampleText(result.materials);
}
export function standaloneAnnouncementRequest(promptText: string, courseLabel: string, exemplarText: string): PromptAnnouncementDraftRequest {
  if (!promptText.trim()) throw new Error("Describe what the announcement should say first.");
  if (promptText.length > PROMPT_ANNOUNCEMENT_MAX_CHARS) throw new Error(`Keep the prompt within ${PROMPT_ANNOUNCEMENT_MAX_CHARS.toLocaleString("en-US")} characters.`);
  const example = exemplarText.trim() ? announcementExampleText(exemplarText) : "";
  return { promptText, courseLabel: courseLabel.trim(), provider: "gemini", resolvedTemplate: example ? { kind: "pasted" } : { kind: "none" },
    outline: example ? deriveAnnouncementOutline(example) : EMPTY_ANNOUNCEMENT_OUTLINE, ...(example ? { exemplarText: example } : {}) };
}
