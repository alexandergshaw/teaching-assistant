import { requireUser, SERVICE_UNAVAILABLE_MESSAGE } from "@/lib/supabase/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { listInstitutionDeckRows, publicInstitutionDeck } from "@/lib/institution-branded-decks-storage";

export const maxDuration = 15;
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const account = request.headers.get("x-recording-account");
  const kind = new URL(request.url).searchParams.get("kind");
  if (kind !== "institutions" && kind !== "decks") return Response.json(null, { status: 400, headers });
  if (!account || request.headers.get("sec-fetch-site") === "cross-site") return Response.json(null, { status: 403, headers });
  const user = await requireUser().catch((error: unknown) => error instanceof Error && error.message === SERVICE_UNAVAILABLE_MESSAGE ? "unavailable" : null);
  if (user === "unavailable") return Response.json(null, { status: 503, headers });
  if (!user) return Response.json(null, { status: 401, headers });
  if (user.id !== account) return Response.json(null, { status: 403, headers });
  try {
    request.signal.throwIfAborted();
    const client = createServiceClient();
    if (kind === "decks") {
      const rows = await listInstitutionDeckRows(client, user.id, undefined, request.signal);
      return Response.json(rows.map(publicInstitutionDeck), { headers });
    }
    const { data, error } = await client.from("institution_directory_profiles").select("acronym,full_name")
      .eq("user_id", user.id).order("acronym").abortSignal(request.signal);
    if (error) return Response.json(null, { status: 503, headers });
    return Response.json((data ?? []).map(({ acronym, full_name }) => ({ acronym, fullName: full_name })), { headers });
  } catch {
    return Response.json(null, { status: 503, headers });
  }
}
