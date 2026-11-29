import { requireUser } from "@/lib/supabase/auth";
import { generateSlidesAction, generateVideoNarrationAction } from "@/app/actions/media";
import { synthesizeNarrationAction } from "@/app/actions/media-voice";
import { generateVisualLectureCaptionsAction } from "@/app/actions/lecture-visual-captions";
import { readLectureAnnouncementEvidenceAction, draftLectureRecordingAnnouncementAction } from "@/app/actions/lecture-recording-announcement";
import { UPLOAD_WIRE_BUDGET_BYTES } from "@/lib/upload-budget";
import { readBoundedZipStream } from "@/lib/grade/bounded-zip-stream";
import { LECTURE_OUTPUT_RESPONSE_BYTES, type LectureOutputRequest } from "@/lib/lecture-output-transport";
import { isNarrationDelivery, isNarrationVoiceOptions } from "@/lib/lecture-narration-delivery";

export const runtime = "nodejs";
export const maxDuration = 120;
const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers });
const counts = { visual: [1, 1], narration: [3, 4], voice: [1, 3], slides: [1, 2], evidence: [1, 1], announcement: [1, 1] } as const;
function validRequest(value: unknown): value is LectureOutputRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  if (typeof row.operation !== "string" || !Object.hasOwn(counts, row.operation) || !Array.isArray(row.args)) return false;
  const [min, max] = counts[row.operation as keyof typeof counts];
  if (row.args.length < min || row.args.length > max) return false;
  if (row.operation === "voice") return typeof row.args[0] === "string" && row.args[0].length <= 4000 && (row.args[1] == null || typeof row.args[1] === "string" && row.args[1].length <= 200)
    && (row.args[2] === undefined || isNarrationVoiceOptions(row.args[0], row.args[2]));
  if (row.operation === "slides") return typeof row.args[0] === "string" && row.args[0].length <= 80000 && (row.args[1] == null || typeof row.args[1] === "object");
  if (row.operation === "narration") return Array.isArray(row.args[0]) && row.args[0].length <= 30 && typeof row.args[1] === "number" && Number.isFinite(row.args[1]) && row.args[1] > 0 && typeof row.args[2] === "string" && row.args[2].length <= 80000
    && (row.args[3] === undefined || isNarrationDelivery(row.args[3]));
  return !!row.args[0] && typeof row.args[0] === "object" && !Array.isArray(row.args[0]);
}
async function dispatch(input: LectureOutputRequest, signal: AbortSignal) {
  switch (input.operation) {
    case "visual": return generateVisualLectureCaptionsAction(...input.args);
    case "narration": {
      const [frames, duration, context, delivery] = input.args;
      return delivery ? generateVideoNarrationAction(frames, duration, context, "gemini", "general", delivery)
        : generateVideoNarrationAction(frames, duration, context, "gemini", "general");
    }
    case "voice": {
      const [text, voice, options] = input.args;
      return options ? synthesizeNarrationAction(text, voice ?? undefined, options, AbortSignal.any([signal, AbortSignal.timeout(110000)]))
        : synthesizeNarrationAction(text, voice ?? undefined);
    }
    case "slides": return generateSlidesAction(input.args[0], "gemini", input.args[1] ?? undefined);
    case "evidence": return readLectureAnnouncementEvidenceAction(...input.args);
    case "announcement": return draftLectureRecordingAnnouncementAction(...input.args);
  }
}
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin || request.headers.get("sec-fetch-site") === "cross-site") return fail("Use this app to request recording outputs.", 403);
  try { await requireUser(); } catch { return fail("Sign in with an approved account to generate recording outputs.", 401); }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return fail("Send a JSON recording output request.", 415);
  if (!request.body) return fail("The recording output request was empty.", 400);
  let input: unknown;
  try {
    const body = await readBoundedZipStream(request.body, UPLOAD_WIRE_BUDGET_BYTES, AbortSignal.any([request.signal, AbortSignal.timeout(15000)]), "The recording output request is too large.");
    input = JSON.parse(await body.text());
  } catch { return fail("The recording output request was invalid or exceeded its upload limit.", 400); }
  if (!validRequest(input)) return fail("Choose a supported recording output with valid arguments.", 400);
  try {
    request.signal.throwIfAborted();
    // Existing actions keep their authorization, voice ownership, provider deadlines and account checks.
    const result = await dispatch(input, request.signal);
    request.signal.throwIfAborted();
    if (new TextEncoder().encode(JSON.stringify(result)).byteLength > LECTURE_OUTPUT_RESPONSE_BYTES) return fail("The recording output response was too large.", 502);
    return Response.json(result, { headers });
  } catch { return fail("The recording output request could not be completed. Try again.", 502); }
}
