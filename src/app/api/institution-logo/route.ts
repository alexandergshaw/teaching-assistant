import { requireUser } from "@/lib/supabase/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { INSTITUTION_LOGO_INPUT_BYTES } from "@/lib/institution-logo";
import { prepareInstitutionLogo } from "@/lib/institution-logo-image";
import { InstitutionLogoConflict, saveInstitutionLogo } from "@/lib/institution-logo-storage";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
async function change(request: Request, remove: boolean) {
  try {
    const user = await requireUser().catch(() => null);
    if (!user || request.headers.get("x-directory-owner") !== user.id) return Response.json({ error: "Sign in to the same account before changing a logo." }, { status: 401, headers });
    const acronym = request.headers.get("x-institution-acronym") || "";
    const createdAt = request.headers.get("x-profile-created-at") || "";
    const rawRevision = request.headers.get("x-logo-revision") || "";
    if (!/^\d+$/.test(rawRevision)) return Response.json({ error: "Refresh the institution before changing its logo." }, { status: 400, headers });
    let src: string | null = null;
    if (!remove) {
      if (!request.body) throw new Error("Choose a PNG, JPEG or WebP logo.");
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > INSTITUTION_LOGO_INPUT_BYTES) { await reader.cancel(); throw new Error("Choose an image no larger than 1 MB."); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      src = await prepareInstitutionLogo(bytes, request.headers.get("content-type") || "");
    }
    const result = await saveInstitutionLogo(createServiceClient(), user.id, { acronym, createdAt, revision: Number(rawRevision) }, src);
    return Response.json({ ...result, ownerId: user.id, acronym, createdAt }, { headers });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "The logo could not be saved." }, { status: error instanceof InstitutionLogoConflict ? 409 : 400, headers });
  }
}
export async function PUT(request: Request) { return change(request, false); }
export async function DELETE(request: Request) { return change(request, true); }
