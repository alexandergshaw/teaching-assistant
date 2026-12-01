import { afterEach, expect, it, vi } from "vitest";
import { GET as courses } from "./courses/route";
import { GET as history } from "./history/route";
import { requireOwner } from "@/lib/supabase/auth";
import { listCourses } from "@/lib/supabase/courses";
import { readRepoGradeHistoryAction } from "@/app/actions/repo-grades-dashboard";

vi.mock("@/lib/supabase/auth", () => ({ requireOwner: vi.fn() }));
vi.mock("@/lib/supabase/courses", () => ({ listCourses: vi.fn() }));
vi.mock("@/app/actions/repo-grades-dashboard", () => ({ readRepoGradeHistoryAction: vi.fn() }));
afterEach(() => vi.resetAllMocks());
const request = (query: string, account = "owner") => new Request("https://example.test/?" + query, {
  headers: { "X-Repo-Grades-Account": account },
});

it("scopes the uncached full course rows to the authenticated owner", async () => {
  vi.mocked(requireOwner).mockResolvedValue({ id: "owner" } as Awaited<ReturnType<typeof requireOwner>>);
  expect((await courses(request("", "other"))).status).toBe(403);
  expect(listCourses).not.toHaveBeenCalled();
  vi.mocked(listCourses).mockResolvedValue([]);
  const response = await courses(request(""));
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ courses: [] });
  expect(listCourses).toHaveBeenCalledWith("owner");
});

it("uses the existing guarded history read with the expected owner and exact continuation cursor", async () => {
  vi.mocked(readRepoGradeHistoryAction).mockResolvedValue({ status: "loaded", nextBefore: null, rows: [] });
  expect((await history(request("course=c&before=0"))).status).toBe(400);
  expect(readRepoGradeHistoryAction).not.toHaveBeenCalled();
  const response = await history(request("course=c&before=57"));
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(readRepoGradeHistoryAction).toHaveBeenCalledWith("c", "owner", 57);
  expect(await response.json()).toEqual({ status: "loaded", nextBefore: null, rows: [] });
});
