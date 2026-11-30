import { expect, it, vi } from "vitest";
import { RecordingHistoryArchiveQueue } from "./recording-history-archive";
import type { LectureDownload } from "./lecture-downloads";
import type { LecturePart } from "./lectureProject";
import type { RecordingHistoryFile } from "./recording-history-store";

const source = (id: string): LecturePart => ({
  id, title: id, source: new File([id], id + ".mp4"), duration: 10, focus: "",
  audioMode: "source", watchUrl: "", cues: [],
});

const announcement: LectureDownload = {
  id: "announcement", kind: "announcement", label: "Announcement", fileName: "draft.md",
  blob: new Blob(["# Accepted subject\n\nExact editor text."]),
};

const ready: RecordingHistoryFile = {
  id: "archived", recordingId: "first", kind: "announcement", variant: "announcement",
  label: "Announcement", fileName: "draft.md", version: 2, createdAt: "2026-11-30", prompt: "", previousId: null,
};

it("archives the same announcement under its ordered sources and retries only the link whose save was unconfirmed", async () => {
  const first = source("first");
  const second = source("second");
  const store = {
    saveSource: vi.fn().mockResolvedValue(false),
    saveOutput: vi.fn().mockResolvedValueOnce(ready).mockRejectedValueOnce(new Error("Lost acknowledgement")).mockResolvedValueOnce(ready),
  };
  const encoded = { sourceRecordingIds: ["first", "second"], title: "Exact settings" };
  const encodeSettings = vi.fn().mockResolvedValue(encoded);
  const changed = vi.fn();
  const saved = vi.fn();
  const queue = new RecordingHistoryArchiveQueue(store, changed, saved);
  const job = {
    requestId: "stable-id", kind: "announcement" as const, files: [announcement],
    resolveSources: async () => [first, second], encodeSettings,
    previousIds: new Map([["first", "version-one-a"], ["second", "version-one-b"]]),
  };
  await expect(queue.enqueue(job)).resolves.toBe(false);
  expect(changed).toHaveBeenLastCalledWith(1);
  expect(saved).toHaveBeenCalledTimes(1);
  const unconfirmed = store.saveOutput.mock.calls[1][0];

  await Promise.all([queue.retry(), queue.retry()]);
  expect(store.saveSource.mock.calls).toEqual([[first], [second]]);
  expect(encodeSettings).toHaveBeenCalledTimes(1);
  expect(store.saveOutput).toHaveBeenCalledTimes(3);
  expect(store.saveOutput.mock.calls.map(([write]) => [write.recordingId, write.previousId]))
    .toEqual([["first", "version-one-a"], ["second", "version-one-b"], ["second", "version-one-b"]]);
  expect(store.saveOutput.mock.calls[2][0]).toEqual(unconfirmed);
  expect(store.saveOutput.mock.calls[2][0].file.blob).toBe(announcement.blob);
  expect(store.saveOutput.mock.calls[2][0].settings).toBe(encoded);
  expect(store.saveOutput.mock.calls[2][0].requestId).toBe("stable-id");
  expect(changed).toHaveBeenLastCalledWith(0);
  expect(saved).toHaveBeenCalledTimes(2);
});

it("retains the existing generated file when saving its source fails before any archive write", async () => {
  const part = source("first");
  const store = {
    saveSource: vi.fn().mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValueOnce(false),
    saveOutput: vi.fn().mockResolvedValue(ready),
  };
  const changed = vi.fn();
  const queue = new RecordingHistoryArchiveQueue(store, changed, vi.fn());
  const resolveSources = vi.fn().mockResolvedValue([part]);
  await queue.enqueue({ requestId: "original-request", kind: "announcement", files: [announcement],
    resolveSources, encodeSettings: async () => ({ sourceRecordingIds: [part.id] }) });
  expect(changed).toHaveBeenLastCalledWith(1);
  expect(store.saveOutput).not.toHaveBeenCalled();
  await queue.retry();
  expect(resolveSources).toHaveBeenCalledTimes(1);
  expect(store.saveOutput).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    requestId: "original-request", recordingId: part.id, file: announcement,
  }));
  expect(changed).toHaveBeenLastCalledWith(0);
});
