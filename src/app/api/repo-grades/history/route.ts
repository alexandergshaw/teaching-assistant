import { readRepoGradeHistoryAction } from "@/app/actions/repo-grades-dashboard";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const account = request.headers.get("X-Repo-Grades-Account");
  const course = params.get("course");
  const cursor = params.get("before");
  if (!account || !course || (cursor !== null && !/^[1-9]\d*$/.test(cursor))) {
    return Response.json({ status: "course-unavailable" }, { status: 400, headers });
  }
  try {
    const page = await readRepoGradeHistoryAction(course, account, cursor === null ? undefined : Number(cursor));
    return Response.json(page, { headers });
  } catch {
    return Response.json({ status: "storage-unavailable" }, { status: 503, headers });
  }
}
