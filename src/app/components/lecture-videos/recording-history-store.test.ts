import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database } from "@/lib/supabase/types";
import { emptyProject, type LecturePart } from "./lectureProject";
import { RecordingHistoryStore, type RecordingHistoryFile } from "./recording-history-store";
import { recordingProjectMedia } from "./lecture-project-media";

const owner = "6f18690a-24a8-4c1a-a564-2ab61c3172b1";
function response(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}
function fixture(handle: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => handle(new URL(String(url)), init ?? {}));
  const client = createClient<Database>("https://fixture.invalid", "test-key", {
    global: { fetch }, auth: { autoRefreshToken: false, persistSession: false },
  });
  return { store: new RecordingHistoryStore(client, owner), client, fetch };
}
function part(id: string): LecturePart {
  return { id, title: "River systems", duration: 12, focus: "", watchUrl: "", audioMode: "cues", cues: [],
    source: new File(["recorded"], "lecture.webm", { type: "video/webm", lastModified: 1000 }) };
}
const fileRow = { id: "v2", recording_id: "p", kind: "slides", variant: "slides", label: "Slides", file_name: "slides.pptx",
  version: 2, created_at: "2026-11-01T00:00:00Z", prompt: "Compare the examples", previous_id: null };

describe("recording history SDK requests", () => {
  it("searches all owner metadata with literal input, stable ordering and server pagination without reading media", async () => {
    const { store, fetch } = fixture((url, init) => {
      expect(url.pathname).toBe("/rest/v1/rpc/search_recording_history");
      expect(JSON.parse(String(init.body))).toEqual({ p_query: '%_(*,"' });
      expect(url.searchParams.get("user_id")).toBe(`eq.${owner}`);
      expect(url.searchParams.get("order")).toBe("title_sort.asc,id.asc");
      expect(url.searchParams.get("select")?.split(",")).toContain("title_sort");
      expect(url.searchParams.get("offset")).toBe("25");
      expect(url.searchParams.get("select")).not.toContain("source_ref");
      return response([{ id: "second", title: "River systems", original_name: "lecture.webm", duration: 12,
        created_at: "2026-11-01", date_basis: "file-modified" }], 200, { "Content-Range": "25-25/26" });
    });
    const result = await store.list({ query: ' %_(*," ', sort: "name", ascending: true, page: 1 });
    expect(result.total).toBe(26);
    expect(result.rows[0]).toMatchObject({ id: "second", originalName: "lecture.webm", dateBasis: "file-modified" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("loads only the requested parent's child metadata across a server page boundary", async () => {
    const { store, fetch } = fixture(url => {
      expect(url.searchParams.get("recording_id")).toBe("eq.p");
      expect(url.searchParams.get("user_id")).toBe(`eq.${owner}`);
      expect(url.searchParams.get("select")).not.toContain("media_ref");
      return response(Array.from({ length: url.searchParams.get("offset") === "0" ? 100 : 2 }, () => fileRow));
    });
    expect(await store.children("p")).toHaveLength(102);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("reuses uploaded editor media and saves an imported title and modification date once", async () => {
    let entry: Record<string, unknown> | undefined;
    let uploads = 0;
    const { store, client } = fixture((url, init) => {
      if (url.pathname.includes("/storage/")) { uploads++; return response({ Key: url.pathname }); }
      if (init.method === "POST") { entry = JSON.parse(String(init.body)); return response(null, 201); }
      return response(entry ? [{ id: "p" }] : []);
    });
    const source = part("p");
    await recordingProjectMedia(client, owner).encode(source.source);
    expect(await store.saveSource(source, true)).toBe(true);
    expect(await store.saveSource(source, true)).toBe(false);
    expect(uploads).toBe(1);
    expect(entry).toMatchObject({ id: "p", user_id: owner, title_origin: "manual", original_name: "lecture.webm",
      date_basis: "file-modified", created_at: "1970-01-01T00:00:01.000Z" });
  });

  it("conditionally applies an automatic title to a provisional record and leaves a manual title untouched", async () => {
    const { store } = fixture((url, init) => {
      expect(url.searchParams.get("title_origin")).toBe("eq.filename");
      expect(url.searchParams.get("id")).toBe("eq.p");
      expect(JSON.parse(String(init.body))).toEqual({ title: "River systems", title_origin: "suggested" });
      return response([]);
    });
    expect(await store.suggestTitle("p", " River systems ")).toBe(false);
    await expect(store.rename("p", "   ")).rejects.toThrow(/title/i);
  });

  it("validates archived media authority before any storage download", async () => {
    const { store, fetch } = fixture(() => response({ id: "p", title: "Legacy", original_name: "legacy", duration: 12,
      source_ref: { libraryPath: "another-owner/source.webm" } }));
    await expect(store.loadPart("p")).rejects.toThrow(/path/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reuses an acknowledged artifact after a lost response and returns its existing version", async () => {
    let media: unknown;
    let uploads = 0;
    let commits = 0;
    const { store } = fixture((url, init) => {
      if (url.pathname.includes("/storage/")) { uploads++; return response({ Key: url.pathname }); }
      if (url.pathname.endsWith("/rpc/save_recording_history_output")) {
        const body = JSON.parse(String(init.body));
        expect(body).toMatchObject({ p_recording: "p", p_request: "request-a", p_kind: "slides", p_variant: "slides", p_prompt: fileRow.prompt });
        if (media) expect(body.p_media).toEqual(media);
        media = body.p_media;
        return ++commits === 1 ? response({ message: "Response lost" }, 500) : response(fileRow);
      }
      return response(media ? [{ media_ref: media }] : []);
    });
    const write = { recordingId: "p", requestId: "request-a", kind: "slides" as const, prompt: fileRow.prompt,
      file: { id: "generated", kind: "slides" as const, label: "Slides", fileName: "slides.pptx", blob: new Blob(["deck"]) } };
    await expect(store.saveOutput(write)).rejects.toMatchObject({ message: "Response lost" });
    const saved = await store.saveOutput({ ...write, file: { ...write.file, blob: new Blob(["deck"]) } });
    expect(saved).toMatchObject({ recordingId: "p", version: 2, id: "v2" });
    expect(uploads).toBe(1);
  });

  it("imports surviving artifacts once and links announcements to every explicitly identified source", async () => {
    let completed = false;
    const { store } = fixture((_url, init) => {
      if (init.method === "POST") { completed = true; return response(null, 201); }
      return response(completed ? [{ user_id: owner }] : []);
    });
    const source = vi.spyOn(store, "saveSource").mockResolvedValue(true);
    vi.spyOn(store, "children").mockResolvedValue([]);
    const save = vi.spyOn(store, "saveOutput").mockResolvedValue({} as RecordingHistoryFile);
    const parts = [part("p"), part("q")];
    parts[0].slideDeck = { title: "River slides", warnings: [], blob: new Blob(["slides"]) };
    const project = { ...emptyProject(), parts, announcementTitle: "Both", announcementBody: "Read both lessons.", announcementPartIds: ["p", "q"] };
    await store.importProject(project);
    await store.importProject(project);
    expect(source.mock.calls.map(([item]) => item.id)).toEqual(["p", "q"]);
    expect(save.mock.calls.map(([write]) => [write.recordingId, write.kind, write.requestId])).toEqual([["p", "slides", "legacy-current"], ["p", "announcement", "legacy-current"], ["q", "announcement", "legacy-current"]]);
  });
});
