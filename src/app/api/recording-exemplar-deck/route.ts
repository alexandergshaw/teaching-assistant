import { requireUser } from "@/lib/supabase/auth";
import { BRANDED_DECK_MIME } from "@/lib/institution-branded-decks";
import { readBoundedZipStream } from "@/lib/grade/bounded-zip-stream";
import { MAX_BRANDED_RECORDING_PPTX_BYTES, recordingBrandSlides, recordingBrandTitle } from "@/lib/decks/recording-brand-fit";
import { prepareRecordingBrandTemplate, RecordingBrandTemplateError } from "@/lib/decks/recording-brand-template";
import { lectureExemplarError, MAX_LECTURE_EXEMPLAR_REQUEST_BYTES } from "@/app/components/lecture-videos/lecture-output-exemplars";

export const runtime = "nodejs";
export const maxDuration = 120;
const noStore = { "Cache-Control": "private, no-store" };
const failure = (error: string, status: number) => Response.json({ error }, { status, headers: noStore });

export async function POST(request: Request) {
  const user = await requireUser().catch(() => null);
  if (!user) return failure("Sign in to use a PowerPoint exemplar.", 401);
  let form: FormData;
  try {
    const type = request.headers.get("content-type") ?? "";
    if (!request.body || !type.startsWith("multipart/form-data;")
      || Number(request.headers.get("content-length")) > MAX_LECTURE_EXEMPLAR_REQUEST_BYTES) {
      return failure("Choose a PowerPoint exemplar up to 4 MB.", 400);
    }
    const body = await readBoundedZipStream(request.body, MAX_LECTURE_EXEMPLAR_REQUEST_BYTES, request.signal, "The exemplar request is too large.");
    form = await new Response(body, { headers: { "Content-Type": type } }).formData();
  } catch {
    return failure("Could not read the exemplar. Choose a PowerPoint up to 4 MB.", 400);
  }
  if (form.get("account") !== user.id) return failure("Sign in to use this PowerPoint exemplar.", 403);
  const file = form.get("template");
  const mode = form.get("mode");
  if (!(file instanceof File) || lectureExemplarError(file, "slides") || (mode !== "inspect" && mode !== "fill")) {
    return failure("Choose a PPTX or POTX exemplar up to 4 MB.", 400);
  }
  let slides: unknown;
  const presentationTitle = form.get("presentationTitle");
  try { slides = mode === "fill" ? JSON.parse(String(form.get("slides"))) : undefined; } catch { return failure("The slide draft is invalid.", 400); }
  if (mode === "fill" && (!recordingBrandSlides(slides) || (presentationTitle !== null && !recordingBrandTitle(presentationTitle)))) return failure("The slide draft is invalid.", 400);
  try {
    const extension = /\.potx$/i.test(file.name) ? "potx" : "pptx";
    const template = await prepareRecordingBrandTemplate(Buffer.from(await file.arrayBuffer()), extension);
    request.signal.throwIfAborted();
    if (mode === "inspect") return Response.json({ fit: template.fit }, { headers: noStore });
    if (!recordingBrandSlides(slides)) return failure("The slide draft is invalid.", 400);
    const bytes = await template.fill(slides, typeof presentationTitle === "string" ? presentationTitle : undefined);
    request.signal.throwIfAborted();
    if (!bytes.length || bytes.length > MAX_BRANDED_RECORDING_PPTX_BYTES) return failure("The filled PowerPoint is too large. Choose a lighter exemplar.", 422);
    let offset = 0;
    return new Response(new ReadableStream<Uint8Array>({ pull(controller) {
      if (offset === bytes.length) { controller.close(); return; }
      const end = Math.min(offset + 256 * 1024, bytes.length);
      controller.enqueue(bytes.subarray(offset, end));
      offset = end;
    } }), { headers: { ...noStore, "Content-Type": BRANDED_DECK_MIME.pptx, "X-Content-Type-Options": "nosniff" } });
  } catch (cause) {
    if (cause instanceof RecordingBrandTemplateError) return failure(cause.message, 422);
    return failure("Could not prepare the exemplar PowerPoint. Try again.", 502);
  }
}

