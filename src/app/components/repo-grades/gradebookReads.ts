import type { readRepoGradeHistoryAction } from "@/app/actions/repo-grades-dashboard";
import type { listCourseHubAction } from "@/app/actions/course-hub-core";

const options = (accountId: string): RequestInit => ({
  cache: "no-store", credentials: "same-origin", headers: { "X-Repo-Grades-Account": accountId },
});

export async function readHistoryPage(course: string, accountId: string, before?: number): ReturnType<typeof readRepoGradeHistoryAction> {
  const params = new URLSearchParams({ course });
  if (before !== undefined) params.set("before", String(before));
  const response = await fetch("/api/repo-grades/history?" + params, options(accountId));
  if (!response.ok) return { status: "storage-unavailable" };
  return response.json();
}

export async function readGradebookCourses(accountId: string): ReturnType<typeof listCourseHubAction> {
  try {
    const response = await fetch("/api/repo-grades/courses", options(accountId));
    if (response.ok) return await response.json();
  } catch {
    // Transport and authentication failures leave the picker in its error state.
  }
  return { error: "Could not load your courses. Try again." };
}
