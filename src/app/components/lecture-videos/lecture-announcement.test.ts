import { describe, expect, it, vi } from "vitest";
import { lectureAnnouncementInstruction } from "./lecture-announcement";
import { emptyProject, type LecturePart } from "./lectureProject";
vi.mock("@/app/actions/media", () => ({ generateSlidesAction: vi.fn() }));

const part: LecturePart = { id: "p", title: "Loops", focus: "", source: new File(["video"], "recording.webm"), duration: 15, cues: [], audioMode: "source", watchUrl: "https://watch.example.test" };
const speech = () => ({ speech: vi.fn(async () => ({ text: "Repeat four times.", truncated: false })),
  frames: vi.fn(async () => [{ timeSec: 1, base64: "frame" }]),
  readFrames: vi.fn(async () => ({ presentationTitle: "Loops", slides: [{ title: "A loop", bullets: ["Repeat operations"] }] })) });
const signal = () => new AbortController().signal;

describe("recording announcement evidence", () => {
  it("uses saved captions without another recording/model read and separates exemplar facts", async () => {
    const runtime = speech();
    const project = { ...emptyProject(), parts: [{ ...part, captions: { mode: "custom" as const, custom: [{ id: "c", start: "0", end: "2", text: "Recording facts" }] } }],
      announcementExemplar: { name: "Example.md", text: "# Weekly news\n- Example deadlines" } };
    const prompt = await lectureAnnouncementInstruction(project, signal(), vi.fn(), runtime);
    expect(prompt).toContain("Recording facts");
    expect(prompt).toContain("STYLE AND STRUCTURE ONLY");
    expect(prompt).toContain("Do not copy its names, dates, links, topics, or factual claims");
    expect(prompt).toContain("# Weekly news");
    expect(prompt).not.toContain(part.watchUrl);
    expect(runtime.speech).not.toHaveBeenCalled();
    expect(runtime.readFrames).not.toHaveBeenCalled();
  });

  it("derives content from source audio even when there is no narration", async () => {
    const runtime = speech();
    const prompt = await lectureAnnouncementInstruction({ ...emptyProject(), parts: [part] }, signal(), vi.fn(), runtime);
    expect(prompt).toContain("Repeat four times.");
    expect(prompt).toContain("recording series");
    expect(runtime.speech).toHaveBeenCalledOnce();
    expect(runtime.frames).not.toHaveBeenCalled();
  });

  it("ignores retained narration in source mode and preserves instructor notes beyond automatic media limits", async () => {
    const runtime = speech();
    const source = { ...part, cues: [{ id: "old", start: "0", end: "1", text: "Stale narration" }] };
    const prompt = await lectureAnnouncementInstruction({ ...emptyProject(), parts: [source] }, signal(), vi.fn(), runtime);
    expect(prompt).not.toContain("Stale narration");
    expect(prompt).toContain("Repeat four times.");
    runtime.speech.mockClear();
    const long = { ...part, duration: 4000, focus: "Instructor says: solve practice problems" };
    const notes = await lectureAnnouncementInstruction({ ...emptyProject(), parts: [long] }, signal(), vi.fn(), runtime);
    expect(notes).toContain("Instructor-provided notes only; recorded content unavailable");
    expect(notes).toContain("solve practice problems");
    expect(runtime.speech).not.toHaveBeenCalled();
    expect(runtime.frames).not.toHaveBeenCalled();
  });

  it("reads sampled visible content only if speech is unavailable and fails if all evidence is empty", async () => {
    const runtime = speech();
    runtime.speech.mockRejectedValue(new Error("silent"));
    const project = { ...emptyProject(), parts: [part] };
    expect(await lectureAnnouncementInstruction(project, signal(), vi.fn(), runtime)).toContain("Repeat operations");
    expect(runtime.readFrames).toHaveBeenCalledWith(expect.any(String), "gemini", { frames: [{ timeSec: 1, base64: "frame" }] });
    runtime.frames.mockResolvedValue([]);
    await expect(lectureAnnouncementInstruction(project, signal(), vi.fn(), runtime)).rejects.toThrow("No spoken or visible content");
  });

  it("balances a bounded excerpt across every recording and discloses shortened coverage", async () => {
    const runtime = speech();
    const parts = Array.from({ length: 12 }, (_, i) => ({ ...part, audioMode: "cues" as const, id: String(i), title: `Recording ${i + 1}`, cues: [{ id: "c", start: "0", end: "1", text: "x".repeat(10000) }] }));
    const prompt = await lectureAnnouncementInstruction({ ...emptyProject(), parts }, signal(), vi.fn(), runtime);
    expect(prompt.length).toBeLessThan(30000);
    expect(prompt).toContain("Part 12: Recording 12");
    expect(prompt).toContain("shortened excerpt");
    expect(runtime.speech).not.toHaveBeenCalled();
  });
});
