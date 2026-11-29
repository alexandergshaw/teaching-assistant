import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/types";
import { readRecordingAccountState, RecordingAccountConflict, saveRecordingAccountState } from "@/lib/recording-account-state";
import { emptyProject, loadLectureProject } from "./lectureProject";
import { LectureProjectCloud } from "./lecture-project-cloud";

vi.mock("@/lib/recording-account-state", async (original) => ({
  ...await original<typeof import("@/lib/recording-account-state")>(),
  readRecordingAccountState: vi.fn(), saveRecordingAccountState: vi.fn(),
}));
vi.mock("./lectureProject", async (original) => ({
  ...await original<typeof import("./lectureProject")>(), loadLectureProject: vi.fn(),
}));
const client = {} as SupabaseClient<Database>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("indexedDB", {});
});

describe("cloud lecture projects", () => {
  it("opens the cloud revision without reading or overwriting a local project", async () => {
    const project = { ...emptyProject(), title: "From another device", institutionAcronym: "WNCC", voice: { id: "v1", name: "Instructor" }, announcementScope: "selected", shareSystemAudio: true, narrationDelivery: { mode: "custom" as const, guidance: "Pause at transitions" } };
    vi.mocked(readRecordingAccountState).mockResolvedValue({ revision: 12, value: { version: 1, project: JSON.parse(JSON.stringify(project)) as Json } });
    expect(await new LectureProjectCloud(client, "account-a").load()).toEqual({ project, revision: 12 });
    expect(loadLectureProject).not.toHaveBeenCalled();
    expect(saveRecordingAccountState).not.toHaveBeenCalled();
  });

  it("imports only the same account key and only through a missing-row CAS", async () => {
    vi.mocked(readRecordingAccountState).mockResolvedValue(null);
    const project = { ...emptyProject(), title: "Local migration", narrationDelivery: { mode: "neutral" as const } };
    vi.mocked(loadLectureProject).mockResolvedValue({ project, revision: 19 });
    vi.mocked(saveRecordingAccountState).mockResolvedValue(1);
    expect(await new LectureProjectCloud(client, "account-a").load()).toEqual({ project, revision: 1 });
    expect(loadLectureProject).toHaveBeenCalledExactlyOnceWith("account-a");
    expect(saveRecordingAccountState).toHaveBeenCalledWith(client, "account-a", "lecture-project", "current", { version: 1, project }, 0);
  });

  it("reports a concurrent device save instead of overwriting it during import", async () => {
    vi.mocked(readRecordingAccountState).mockResolvedValue(null);
    vi.mocked(loadLectureProject).mockResolvedValue({ project: emptyProject(), revision: 5 });
    vi.mocked(saveRecordingAccountState).mockRejectedValue(new RecordingAccountConflict());
    await expect(new LectureProjectCloud(client, "account-a").load()).rejects.toBeInstanceOf(RecordingAccountConflict);
    expect(saveRecordingAccountState).toHaveBeenCalledTimes(1);
  });

  it("does not fall back to local data when cloud loading fails", async () => {
    vi.mocked(readRecordingAccountState).mockRejectedValue(new Error("offline"));
    await expect(new LectureProjectCloud(client, "account-a").load()).rejects.toThrow("offline");
    expect(loadLectureProject).not.toHaveBeenCalled();
    expect(saveRecordingAccountState).not.toHaveBeenCalled();
  });

  it("recovers a committed save when the response is lost and the database reordered keys", async () => {
    const project = { ...emptyProject(), title: "Saved project" };
    vi.mocked(saveRecordingAccountState).mockRejectedValue(new Error("network"));
    vi.mocked(readRecordingAccountState).mockResolvedValue({
      revision: 8,
      value: { project: Object.fromEntries(Object.entries(project).reverse()) as Json, version: 1 },
    });
    await expect(new LectureProjectCloud(client, "account-a").save(project, 7)).resolves.toBe(8);
  });
});
