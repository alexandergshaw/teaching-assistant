"use server";

import { requireUser, SERVICE_UNAVAILABLE_MESSAGE } from "@/lib/supabase/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { listInstitutionDirectory } from "@/lib/institution-directory-storage";
import { coerceCalendarDate } from "@/lib/course-breaks";
import { buildSchools, type CourseRow, type School } from "../components/quick-start/destinations";

type Client = ReturnType<typeof createServiceClient>;
type Result = { ownerId: string | null; schools: School[]; errors: string[] };

// Keep rosters, notes, credentials and student repository mappings out of this
// read. The general course list also treats a database failure as an empty list.
async function loadCourses(client: Client, ownerId: string) {
  const rows: CourseRow[] = [];
  const pageSize = 250;
  let total: number | null = null;
  do {
    const { data, error, count } = await client.from("course_hub")
      .select("id,name,course_code,term,institution,canvas_url,lms,start_date,end_date,breaks,email_client,github_org,integrations,weekly_checklist", { count: "exact" })
      .eq("user_id", ownerId).order("id").range(rows.length, rows.length + pageSize - 1);
    if (error || !data || count === null || (total !== null && count !== total) || (!data.length && count)) {
      throw new Error("Incomplete course list");
    }
    total = count;
    rows.push(...data);
  } while (rows.length < total);
  if (new Set(rows.map(row => row.id)).size !== total) throw new Error("Course list changed");
  return rows;
}

// Bound the two independent reads so a stalled source cannot hide the other.
async function readSource<T>(request: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 10_000); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function listQuickStartAction(expectedOwner: string, localDay: string): Promise<Result> {
  const signIn = "Sign in again to load your schools and courses.";
  let user;
  try {
    user = await requireUser();
  } catch (error) {
    const unavailable = error instanceof Error && error.message === SERVICE_UNAVAILABLE_MESSAGE;
    return { ownerId: null, schools: [], errors: [unavailable ? SERVICE_UNAVAILABLE_MESSAGE : signIn] };
  }
  const today = coerceCalendarDate(localDay);
  if (user.id !== expectedOwner || !today) {
    return { ownerId: null, schools: [], errors: [signIn] };
  }
  const client = createServiceClient();
  const [directory, courses] = await Promise.all([
    readSource(listInstitutionDirectory(client, user.id)),
    readSource(loadCourses(client, user.id)),
  ]);
  const errors: string[] = [];
  if (!directory) errors.push("Could not load your institution directory.");
  if (!courses) errors.push("Could not load your courses.");
  const schools = buildSchools(directory ?? { records: [], columns: [] }, courses ?? [], new Date(today + "T12:00:00"));
  return { ownerId: user.id, schools, errors };
}
