import { requireOwner } from "@/lib/supabase/auth";
import { listCourses } from "@/lib/supabase/courses";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const owner = await requireOwner().catch(() => null);
  if (!owner || owner.id !== request.headers.get("X-Repo-Grades-Account")) {
    return Response.json({ error: "Your course list is unavailable." }, { status: 403, headers });
  }
  try {
    return Response.json({ courses: await listCourses(owner.id) }, { headers });
  } catch {
    return Response.json({ error: "Could not list your courses." }, { status: 503, headers });
  }
}
