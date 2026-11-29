import { BRANDED_DECK_MIME } from "@/lib/institution-branded-decks";
import { MAX_BRANDED_RECORDING_PPTX_BYTES, recordingBrandFit, type RecordingBrandSlide } from "@/lib/decks/recording-brand-fit";
import { readBoundedZipStream } from "@/lib/grade/bounded-zip-stream";
import { lectureExemplarError } from "./lecture-output-exemplars";

export type LectureDeckBranding = { acronym: string; fileId: string; fileName: string };

const transferError = "Could not prepare the branded PowerPoint. Try again.";

export async function openLectureDeckBrand(account: string, branding: LectureDeckBranding | File, lifetime: AbortSignal) {
  const uploaded = branding instanceof File;
  if (uploaded) {
    const error = lectureExemplarError(branding, "slides");
    if (error) throw new Error(error);
  }
  const template = uploaded ? { account } : { account, acronym: branding.acronym, fileId: branding.fileId };
  async function request(mode: "inspect" | "fill", slides?: RecordingBrandSlide[], presentationTitle?: string) {
    const signal = AbortSignal.any([lifetime, AbortSignal.timeout(120_000)]);
    const form = new FormData();
    if (uploaded) {
      form.set("account", account);
      form.set("template", branding);
      form.set("mode", mode);
      if (slides) form.set("slides", JSON.stringify(slides));
      if (presentationTitle) form.set("presentationTitle", presentationTitle);
    }
    const response = await fetch(uploaded ? "/api/recording-exemplar-deck" : "/api/recording-branded-deck", {
      method: "POST", credentials: "same-origin", redirect: "error", cache: "no-store", signal,
      headers: uploaded ? undefined : { "Content-Type": "application/json" }, body: uploaded ? form : JSON.stringify({ ...template, mode, slides, presentationTitle }),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new Error(typeof payload?.error === "string" ? payload.error : transferError);
    }
    return { response, signal };
  }
  const { response } = await request("inspect");
  const { fit } = await response.json();
  if (!recordingBrandFit(fit)) throw new Error(transferError);
  return {
    fit,
    async fill(slides: RecordingBrandSlide[], presentationTitle: string) {
      const { response, signal } = await request("fill", slides, presentationTitle);
      if (!response.body || response.headers.get("content-type") !== BRANDED_DECK_MIME.pptx) {
        void response.body?.cancel().catch(() => undefined);
        throw new Error(transferError);
      }
      const blob = await readBoundedZipStream(response.body, MAX_BRANDED_RECORDING_PPTX_BYTES, signal, transferError);
      if (!blob.size) throw new Error(transferError);
      return blob.slice(0, blob.size, BRANDED_DECK_MIME.pptx);
    },
  };
}
