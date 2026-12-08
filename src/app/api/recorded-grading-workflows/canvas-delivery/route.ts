import { advanceCanvasDelivery, parseCanvasDeliveryCommand } from "@/lib/canvas-delivery-ledger";
import { readBoundedZipStream } from "@/lib/grade/bounded-zip-stream";
import { readRecordingAccountState, RecordingAccountConflict, saveRecordingAccountState } from "@/lib/recording-account-state";
import { WorkflowManagerError } from "@/lib/recorded-workflow-manager";
import { getInstanceScope } from "@/lib/recorded-workflow-manager-storage";
import { requireAppOwner, SERVICE_UNAVAILABLE_MESSAGE } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
const failure = (error: string, status: number) => Response.json({ error }, { status, headers });

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (request.headers.get("sec-fetch-site") === "cross-site" || origin !== new URL(request.url).origin) {
    return failure("Open this workflow in Teaching Assistant.", 403);
  }
  let owner;
  try { owner = await requireAppOwner(); }
  catch (error) {
    return error instanceof Error && error.message === SERVICE_UNAVAILABLE_MESSAGE
      ? failure("Account service is temporarily unavailable.", 503) : failure("Sign in to verify Canvas delivery.", 401);
  }
  if (!request.body || !request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return failure("Expected a JSON delivery command.", 400);
  }
  try {
    const body = await readBoundedZipStream(request.body, 8192, AbortSignal.any([request.signal, AbortSignal.timeout(5000)]), "Delivery command too large.");
    const input = parseCanvasDeliveryCommand(JSON.parse(await body.text()));
    if (owner.id !== input.ownerId) return failure("The owner account changed.", 403);
    const database = await createClient();
    const scope = await getInstanceScope(database, owner.id, input.workflowId, input.instanceId, true);
    const queue = scope.queueConfig;
    if (!scope.canvasDelivery || scope.institutionOrigin !== "https://canvas.strayer.edu" || scope.institutionId !== input.institutionId ||
      scope.windowId !== input.windowId || scope.bindingToken !== input.bindingToken || scope.workflowVersion !== input.workflowVersion ||
      scope.dedicatedWindowSession !== input.dedicatedWindowSession || scope.institutionRevision !== input.institutionRevision ||
      queue?.assignment !== "all-assignments" || queue.policy !== "existing-and-new" || queue.courseCode !== input.courseCode ||
      (queue.sections !== "all" && !queue.sections.includes(input.sectionNumber))) {
      return failure("The saved permission, institution, section or window changed.", 409);
    }
    const key = "canvas-delivery-v1:" + input.entryKey;
    const entry = await readRecordingAccountState(database, owner.id, "recording-tools", key);
    const next = advanceCanvasDelivery(entry?.value, input);
    // A competing dispatch must take the review path, even if it retries the same command.
    await saveRecordingAccountState(database, owner.id, "recording-tools", key, next, entry?.revision ?? 0);
    return Response.json({ phase: next.phase }, { headers });
  } catch (error) {
    if (error instanceof SyntaxError) return failure("The delivery command is invalid.", 400);
    if (error instanceof WorkflowManagerError) return failure(error.message, error.status);
    if (error instanceof RecordingAccountConflict) return failure("The delivery state changed. Check the attempt in Canvas before continuing.", 409);
    return failure("Could not verify the delivery state. Keep this attempt open for review.", 503);
  }
}
