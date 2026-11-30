import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/types";
import { LectureProjectMedia, LECTURE_MEDIA_CHUNK_BYTES, recordingProjectMedia } from "./lecture-project-media";

function fixture() {
  const objects = new Map<string, Blob>();
  const upload = vi.fn(async (path: string, blob: Blob) => { objects.set(path, blob); return { error: null }; });
  const download = vi.fn(async (path: string) => ({ data: objects.get(path), error: null }));
  const client = { storage: { from: () => ({ upload, download }) } } as unknown as SupabaseClient<Database>;
  return { client, upload, download, objects, media: new LectureProjectMedia(client, "account-a") };
}

describe("account project media", () => {
  it("retries a transient upload using the same immutable chunk and verifies an already-stored response", async () => {
    const { media, upload, download, objects } = fixture();
    const file = new Blob(["deck-bytes"]);
    upload.mockImplementationOnce(async (path, data) => {
      objects.set(path, data);
      throw new TypeError("Failed to fetch");
    });
    upload.mockResolvedValueOnce({ error: { message: "The resource already exists" } } as never);
    const reference = await media.encode(file);
    expect(upload.mock.calls.map(([path]) => path)).toEqual([upload.mock.calls[0][0], upload.mock.calls[0][0]]);
    expect(download).toHaveBeenCalledTimes(1);
    expect(await media.encode(file)).toEqual(reference);
    expect(upload).toHaveBeenCalledTimes(2);
  });
  it("rejects a same-size conflict with different bytes and does not retry permissions errors", async () => {
    const { media, upload, objects } = fixture();
    upload.mockImplementationOnce(async (path) => { objects.set(path, new Blob(["X"])); throw new TypeError("Failed to fetch"); });
    upload.mockResolvedValueOnce({ error: { message: "Object already exists" } } as never);
    await expect(media.encode(new Blob(["Y"]))).rejects.toThrow(/already exists/);
    upload.mockResolvedValueOnce({ error: { message: "Permission denied", statusCode: 403 } } as never);
    await expect(media.encode(new Blob(["Z"]))).rejects.toThrow(/Permission denied/);
    expect(upload).toHaveBeenCalledTimes(3);
  });
  it("shares an in-flight source upload between the current project and its history within one account", async () => {
    const { client, upload } = fixture();
    const source = new File(["source"], "River.webm");
    const [archive, editor] = await Promise.all([
      recordingProjectMedia(client, "account-a").encode(source),
      recordingProjectMedia(client, "account-a").encode(source),
    ]);
    expect(archive).toEqual(editor);
    expect(upload).toHaveBeenCalledTimes(1);
    await recordingProjectMedia(client, "account-b").encode(source);
    expect(upload).toHaveBeenCalledTimes(2);
  });
  it("round trips nested files, exports and settings with bounded chunks and warm references", async () => {
    const { media, upload, download, client } = fixture();
    const file = new File([new Uint8Array(LECTURE_MEDIA_CHUNK_BYTES + 19)], "lecture.webm", { type: "video/webm", lastModified: 12345 });
    const audio = new Blob(["voice"], { type: "audio/wav" });
    const input = { parts: [{ source: file, cues: [{ audio: { blob: audio } }], output: audio, slideDeck: { blob: audio } }], shareSystemAudio: true, announcementScope: "selected" };
    const encoded = await media.encode(input);
    expect(upload).toHaveBeenCalledTimes(3);
    expect(upload.mock.calls.every(([path, blob]) => path.startsWith("account-a/") && blob.size <= LECTURE_MEDIA_CHUNK_BYTES)).toBe(true);
    expect(await media.encode(input)).toEqual(encoded);
    expect(upload).toHaveBeenCalledTimes(3);
    const fresh = new LectureProjectMedia(client, "account-a");
    const decoded = await fresh.decode(encoded) as typeof input;
    expect(download).toHaveBeenCalledTimes(3);
    expect(decoded.parts[0].output).toBe(decoded.parts[0].slideDeck.blob);
    expect(decoded.parts[0].source).toBeInstanceOf(File);
    expect(decoded.parts[0].source.name).toBe(file.name);
    expect(decoded.parts[0].source.lastModified).toBe(12345);
    expect(decoded.parts[0].source.type).toBe("video/webm");
    expect(decoded.parts[0].source.size).toBe(file.size);
    expect(await decoded.parts[0].output.text()).toBe("voice");
    expect(decoded.announcementScope).toBe("selected");
    expect(decoded.shareSystemAudio).toBe(true);
    await fresh.encode(decoded);
    expect(upload).toHaveBeenCalledTimes(3);
  });

  it("rejects cross-account references before downloading", async () => {
    const { media, download } = fixture();
    await expect(media.decode({ __lectureMedia: 1, paths: ["other/asset/0"], size: 3, type: "video/webm" })).rejects.toThrow(/invalid/i);
    expect(download).not.toHaveBeenCalled();
  });

  it("fails on upload and incomplete downloads instead of marking files saved", async () => {
    const { media, upload, objects } = fixture();
    upload.mockResolvedValueOnce({ error: { message: "offline" } } as never);
    await expect(media.encode(new Blob(["video"]))).rejects.toThrow(/offline/);
    const encoded = await media.encode(new Blob(["video"])) as Json;
    objects.clear();
    await expect(media.decode(encoded)).rejects.toThrow(/missing/i);
  });
});
