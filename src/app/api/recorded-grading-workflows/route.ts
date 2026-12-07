import { requireAppOwner, SERVICE_UNAVAILABLE_MESSAGE } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { readBoundedZipStream } from "@/lib/grade/bounded-zip-stream";
import { WorkflowManagerError } from "@/lib/recorded-workflow-manager";
import { changeWorkflowManager, getInstanceScope, getWorkflowManager, getWorkflowWindowScope } from "@/lib/recorded-workflow-manager-storage";

const headers = { "Cache-Control": "private, no-store" };
const errorResponse = (error: string, status: number) => Response.json({ error }, { status, headers });
async function handle(request: Request, write: boolean) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const windowProbe = !write && url.searchParams.get("probe") === "workflowWindow";
  const probe = !write && (url.searchParams.get("probe") === "owner" || windowProbe);
  const companionProbe = probe && origin === "chrome-extension://faemikklcnkaoaopggpgelpdlgkdbkpf";
  if (!companionProbe && (request.headers.get("sec-fetch-site") === "cross-site" || (origin && origin !== url.origin))) return errorResponse("Open this workflow in the teaching app.", 403);
  const account = request.headers.get("x-workflow-owner");
  let user;
  try { user = await requireAppOwner(); } catch (e) {
    return e instanceof Error && e.message === SERVICE_UNAVAILABLE_MESSAGE ? errorResponse("Account service is temporarily unavailable.", 503) : errorResponse("Sign in with the workspace owner account.", 401);
  }
  if ((write || account) && account !== user.id) return errorResponse("Your signed-in account changed. Refresh the table.", 403);
  try {
    if (probe) {
      const workflowId = url.searchParams.get("workflowId");
      const instanceId = url.searchParams.get("instanceId");
      if (windowProbe && (!workflowId || !instanceId)) return errorResponse("Specify a saved workflow and instance.", 400);
      if (!windowProbe && (workflowId === null) !== (instanceId === null)) return errorResponse("Specify both workflow and instance.", 400);
      const scope = windowProbe ? await getWorkflowWindowScope(await createClient(), user.id, workflowId!, instanceId!)
        : workflowId !== null && instanceId !== null
          ? await getInstanceScope(await createClient(), user.id, workflowId, instanceId) : { ownerId: user.id };
      return Response.json(scope, { headers: companionProbe ? {
        ...headers, "Access-Control-Allow-Origin": origin!, "Access-Control-Allow-Credentials": "true", Vary: "Origin",
      } : headers });
    }
    const db = await createClient();
    if (write) {
      if (!request.body || !request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return errorResponse("Expected a JSON command.", 400);
      let command: unknown;
      try {
        const body = await readBoundedZipStream(request.body, 262144, AbortSignal.any([request.signal, AbortSignal.timeout(10000)]), "Command too large.");
        command = JSON.parse(await body.text());
      } catch { return errorResponse("Could not read the workflow command.", 400); }
      if (!command || typeof command !== "object" || Array.isArray(command)) return errorResponse("Invalid workflow command.", 400);
      await changeWorkflowManager(db, user.id, command as Record<string, unknown>);
    }
    return Response.json(await getWorkflowManager(db, user.id), { headers });
  } catch (e) {
    if (e instanceof WorkflowManagerError) return errorResponse(e.message, e.status);
    return errorResponse("Could not load or save workflow data. Refresh and try again.", 503);
  }
}
export function GET(request: Request) { return handle(request, false); }
export function POST(request: Request) { return handle(request, true); }
