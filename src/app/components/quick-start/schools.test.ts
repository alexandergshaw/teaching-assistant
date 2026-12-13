import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionAuthClient, actionAuthUser } from "@/app/actions/action-auth.fixtures";
import { listQuickStartAction } from "@/app/actions/quick-start";

const mocks = vi.hoisted(() => ({ identity: vi.fn(), profile: vi.fn(), service: vi.fn(), directory: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => actionAuthClient(mocks.identity), createServiceClient: mocks.service }));
vi.mock("@/lib/supabase/app-users", async original => ({
  ...await original<typeof import("@/lib/supabase/app-users")>(),
  getAppUser: mocks.profile,
}));
vi.mock("@/lib/institution-directory-storage", () => ({ listInstitutionDirectory: mocks.directory }));

const day = "2026-10-01";
const entry = {
  profile: { acronym: "NORTH", fullName: "North College" },
  commonValues: { lmsUrl: "https://north.example.test/", lmsType: "canvas", email: "hidden@example.test" },
  values: { notes: "private directory value" },
};
const row = {
  id: "a", name: "Biology", institution: "NORTH", canvas_url: "https://north.example.test/courses/42",
  roster: "private roster", notes: "private notes", email: "hidden@example.test",
};
function setup() {
  const range = vi.fn().mockResolvedValue({ data: [row], error: null, count: 1 });
  const q = { from: vi.fn(), select: vi.fn(), eq: vi.fn(), order: vi.fn(), range };
  for (const fn of [q.from, q.select, q.eq, q.order]) fn.mockReturnValue(q);
  mocks.service.mockReturnValue(q);
  return q;
}

describe("Loading Quick Start schools from the approved account", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.identity.mockResolvedValue({ id: "alpha" });
    mocks.profile.mockResolvedValue(actionAuthUser("alpha", "instructor"));
    mocks.directory.mockResolvedValue({ records: [entry], columns: [] });
  });

  it("rejects a wrong owner or signed-out session before accessing storage", async () => {
    expect(await listQuickStartAction("beta", day)).toMatchObject({ ownerId: null, schools: [] });
    mocks.identity.mockResolvedValueOnce(null);
    expect(await listQuickStartAction("alpha", day)).toMatchObject({ ownerId: null, schools: [] });
    expect(mocks.service).not.toHaveBeenCalled();
    expect(mocks.directory).not.toHaveBeenCalled();
  });

  it("distinguishes a failed profile read from a signed-out session without disclosing the failure", async () => {
    mocks.profile.mockRejectedValueOnce(new Error("private backend error"));
    expect(await listQuickStartAction("alpha", day)).toEqual({
      ownerId: null, schools: [], errors: ["The account service is temporarily unavailable. Please try again in a moment."],
    });
    expect(mocks.service).not.toHaveBeenCalled();
  });

  it("uses the authenticated ID for both sources, returns only the projection and pages in a stable order", async () => {
    const q = setup();
    const rows = Array.from({ length: 250 }, (_, i) => ({ ...row, id: "row-" + i }));
    q.range.mockResolvedValueOnce({ data: rows, error: null, count: 251 })
      .mockResolvedValueOnce({ data: [row], error: null, count: 251 });
    const value = await listQuickStartAction("alpha", day);
    expect(mocks.directory).toHaveBeenCalledWith(q, "alpha");
    expect(q.from.mock.calls).toEqual([["course_hub"], ["course_hub"]]);
    expect(q.eq.mock.calls).toEqual([["user_id", "alpha"], ["user_id", "alpha"]]);
    expect(q.range.mock.calls).toEqual([[0, 249], [250, 499]]);
    expect(q.order).toHaveBeenCalledWith("id");
    expect(q.select.mock.calls[0][0].split(",")).not.toEqual(expect.arrayContaining(["roster"]));
    expect(value.schools[0].courses).toHaveLength(251);
    expect(value.errors).toEqual([]);
    expect(JSON.stringify(value)).not.toMatch(/hidden@|private roster|private notes|private directory/);
  });

  it("retains courses after a directory failure and directory links after a course failure", async () => {
    const q = setup();
    mocks.directory.mockRejectedValueOnce(new Error("private directory error"));
    const courseOnly = await listQuickStartAction("alpha", day);
    expect(courseOnly.errors).toEqual(["Could not load your institution directory."]);
    expect(courseOnly.schools[0].courses[0].links).toContainEqual({ label: "Gradebook", href: "https://north.example.test/courses/42/gradebook" });
    q.range.mockResolvedValueOnce({ data: null, count: null, error: { message: "private database error" } });
    const directoryOnly = await listQuickStartAction("alpha", day);
    expect(directoryOnly.errors).toEqual(["Could not load your courses."]);
    expect(directoryOnly.schools[0].links).toContainEqual({ label: "Canvas inbox", href: "https://north.example.test/conversations" });
    expect(directoryOnly.schools[0].courses).toEqual([]);
  });

  it("fails visibly on an incomplete course read instead of presenting an empty success", async () => {
    const q = setup();
    q.range.mockResolvedValueOnce({ data: [row], error: null, count: 2 })
      .mockResolvedValueOnce({ data: [], error: null, count: 2 });
    expect((await listQuickStartAction("alpha", day)).errors).toEqual(["Could not load your courses."]);
  });

  it("bounds an independently stalled source", async () => {
    vi.useFakeTimers();
    try {
      setup();
      mocks.directory.mockReturnValueOnce(new Promise(() => {}));
      const pending = listQuickStartAction("alpha", day);
      await vi.advanceTimersByTimeAsync(10_000);
      const value = await pending;
      expect(value.errors).toEqual(["Could not load your institution directory."]);
      expect(value.schools[0].courses[0].id).toBe("a");
    } finally { vi.useRealTimers(); }
  });
});
