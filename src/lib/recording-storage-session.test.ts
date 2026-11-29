import { describe, expect, it, vi } from "vitest";
import { RecordingAccountConflict } from "./recording-account-state";
import { createRecordingStorageSession } from "./recording-storage-session";

describe("recording account preferences", () => {
  it("coalesces pending edits and persists a cleared value as a tombstone", async () => {
    let finishFirst!: (revision: number) => void;
    const write = vi.fn().mockImplementationOnce(() => new Promise<number>((resolve) => { finishFirst = resolve; }))
      .mockResolvedValueOnce(3).mockResolvedValueOnce(4);
    const status = vi.fn();
    const session = createRecordingStorageSession([["voice", { value: "old", revision: 1 }]], vi.fn(), write, status);
    session.storage.setItem("voice", "first");
    session.storage.setItem("voice", "intermediate");
    session.storage.setItem("voice", "latest");
    expect(session.storage.getItem("voice")).toBe("latest");
    finishFirst(2);
    await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("saved"));
    expect(write.mock.calls).toEqual([["voice", "first", 1], ["voice", "latest", 2]]);
    session.storage.removeItem("voice");
    await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("saved"));
    expect(write).toHaveBeenLastCalledWith("voice", false, 3);
    expect(session.storage.getItem("voice")).toBeNull();
    expect(createRecordingStorageSession([["voice", { value: false, revision: 4 }]], vi.fn(), vi.fn(), vi.fn())
      .storage.getItem("voice")).toBeNull();
  });

  it("keeps a stale device edit from overwriting the current revision", async () => {
    const write = vi.fn().mockRejectedValue(new RecordingAccountConflict());
    const read = vi.fn().mockResolvedValue({ value: "remote", revision: 2 });
    const status = vi.fn();
    const session = createRecordingStorageSession([["voice", { value: "old", revision: 1 }]], read, write, status);
    session.storage.setItem("voice", "stale edit");
    await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("conflict"));
    session.retry();
    expect(write).toHaveBeenCalledExactlyOnceWith("voice", "stale edit", 1);
    expect(read).toHaveBeenCalledExactlyOnceWith("voice");
  });

  it("resumes from the committed revision after losing the write response", async () => {
    const write = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(3);
    const read = vi.fn().mockResolvedValue({ value: "first", revision: 2 });
    const status = vi.fn();
    const session = createRecordingStorageSession([["voice", { value: "old", revision: 1 }]], read, write, status);
    session.storage.setItem("voice", "first");
    session.storage.setItem("voice", "next");
    await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("saved"));
    expect(write.mock.calls).toEqual([["voice", "first", 1], ["voice", "next", 2]]);
  });

  it("retries an unsaved edit without adopting another account's settings", async () => {
    const write = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(2);
    const read = vi.fn().mockRejectedValue(new Error("offline"));
    const status = vi.fn();
    const session = createRecordingStorageSession([["voice", { value: "account a", revision: 1 }]], read, write, status);
    const other = createRecordingStorageSession([["voice", { value: "account b", revision: 9 }]], vi.fn(), vi.fn(), vi.fn());
    session.storage.setItem("voice", "account a edit");
    await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("failed"));
    session.retry();
    await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("saved"));
    expect(write.mock.calls).toEqual([["voice", "account a edit", 1], ["voice", "account a edit", 1]]);
    expect(other.storage.getItem("voice")).toBe("account b");
  });
});
