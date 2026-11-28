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
    expect(prompt).toContain("Part 12 UI label: Recording 12");
    expect(prompt).toContain("shortened excerpt");
    expect(runtime.speech).not.toHaveBeenCalled();
  });

  it("leads with the actual frame topic and demotes conflicting project titles, materials, and exemplar facts", async () => {
    const runtime = speech();
    runtime.speech.mockResolvedValue({ text: "", truncated: false });
    runtime.readFrames.mockResolvedValue({ presentationTitle: "How a library checkout works", slides: [{ title: "Borrow a book", bullets: ["Scan the library card", "Check the due date"] }] });
    const prompt = await lectureAnnouncementInstruction({ ...emptyProject(), title: "Lecture 15", materials: "Understanding Personal Loans",
      parts: [{ ...part, title: "Lecture 15" }], announcementExemplar: { name: "example.txt", text: "Overview\nI've just posted Personal Loans.\nWhat to do" } }, signal(), vi.fn(), runtime);
    const primaryStart = prompt.indexOf("PRIMARY PER-PART EVIDENCE:");
    const primaryEnd = prompt.indexOf("END PRIMARY EVIDENCE.");
    const primary = prompt.slice(primaryStart, primaryEnd);
    expect(primary).toContain("Topic identified from visible recording evidence: How a library checkout works");
    expect(primary).toContain("Scan the library card");
    expect(primary).not.toContain("Lecture 15");
    expect(primary).not.toContain("Personal Loans");
    expect(prompt.indexOf("SECONDARY METADATA")).toBeGreaterThan(primaryEnd);
    expect(prompt.indexOf("SECONDARY PROJECT MATERIALS")).toBeGreaterThan(primaryEnd);
    expect(prompt.indexOf("STYLE AND STRUCTURE ONLY")).toBeGreaterThan(primaryEnd);
    expect(prompt).toContain("Discard conflicting metadata and all exemplar facts");
    expect(prompt).toContain("Do not claim the recordings were posted");
  });
});
