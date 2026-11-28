import { describe, expect, it, vi } from "vitest";
import { announcementParts, buildLectureAnnouncement, copiedLectureAnnouncement, watchLink } from "./lecture-announcement";
import { announcementFrameTimes } from "@/lib/announcement-frame-selection";
import { emptyProject, type LecturePart } from "./lectureProject";
import type { AnnouncementSection } from "@/lib/lecture-recording-announcement";
vi.mock("@/app/actions/lecture-recording-announcement", () => ({ readLectureAnnouncementEvidenceAction: vi.fn(), draftLectureRecordingAnnouncementAction: vi.fn() }));
vi.mock("@/app/actions/media", () => ({ generateSlidesAction: vi.fn() }));
const part: LecturePart = { id: "p", title: "Screen recording", focus: "Include the extra practice", source: new File(["video"], "recording.webm"), duration: 24.848, cues: [], audioMode: "source", watchUrl: "https://watch.example.test/one" };
const section: AnnouncementSection = { id: "one", kind: "assignment", title: "Explore Rize", instructions: ["Read pages 1-3"], anchors: ["pages 1-3"], evidence: [{ source: "frame", timeSec: 3, quote: "Read pages 1-3" }] };
const runtime = () => ({
  speech: vi.fn(async () => ({ text: "[0-12 s] Browse the page", truncated: false })),
  frames: vi.fn(async () => [{ timeSec: 3, base64: "screen" }]),
  read: vi.fn(async () => ({ sections: [section], issues: [{ message: "Small text needs review", timeSec: 3 }] })),
  draft: vi.fn(async () => ({ title: "Rize practice", message: "Read pages 1-3", issues: [] })),
});
const signal = () => new AbortController().signal;
describe("recording announcement evidence", () => {
  it("always reads screens alongside timestamped speech and explicit notes", async () => {
    const io = runtime();
    const result = await buildLectureAnnouncement({ ...emptyProject(), title: "Unrelated finance", parts: [part] }, signal(), vi.fn(), io);
    expect(io.frames).toHaveBeenCalledOnce();
    expect(io.speech).toHaveBeenCalledOnce();
    expect(io.read).toHaveBeenCalledWith({ frames: [{ timeSec: 3, base64: "screen" }], speech: "[0-12 s] Browse the page", notes: part.focus, duration: part.duration });
    expect(result.issues).toContainEqual({ message: "Screen recording: Small text needs review", timeSec: 3 });
    expect(result.evidence[0].recordingTitle).toBe(part.title);
    expect(io.draft.mock.calls[0]).toBeDefined();
    expect(JSON.stringify(io.draft.mock.calls)).not.toContain("Unrelated finance");
  });
  it("keeps visible instructions and timestamps on silent recordings without converting them to a slide outline", async () => {
    const io = runtime();
    io.speech.mockRejectedValue(new Error("silent"));
    const result = await buildLectureAnnouncement({ ...emptyProject(), parts: [part] }, signal(), vi.fn(), io);
    expect(result.message).toContain("pages 1-3");
    expect(result.evidence[0].sections[0].evidence[0]).toEqual(section.evidence[0]);
    expect(io.read).toHaveBeenCalledWith(expect.objectContaining({ speech: "", frames: [{ timeSec: 3, base64: "screen" }] }));
    expect(result.issues.some((issue) => issue.message.includes("Audio could not"))).toBe(true);
  });
  it("preserves caption timestamps and still samples screens", async () => {
    const io = runtime();
    await buildLectureAnnouncement({ ...emptyProject(), parts: [{ ...part, captions: { mode: "custom", custom: [{ id: "c", start: "2", end: "5", text: "Read the handout" }] } }] }, signal(), vi.fn(), io);
    expect(io.speech).not.toHaveBeenCalled();
    expect(io.frames).toHaveBeenCalledOnce();
    expect(io.read).toHaveBeenCalledWith(expect.objectContaining({ speech: "[2-5 s] Read the handout" }));
  });
  it("uses notes beyond media limits, reports missing visuals and fails with no evidence", async () => {
    const io = runtime();
    const result = await buildLectureAnnouncement({ ...emptyProject(), parts: [{ ...part, duration: 4000 }] }, signal(), vi.fn(), io);
    expect(io.frames).not.toHaveBeenCalled();
    expect(io.speech).not.toHaveBeenCalled();
    expect(result.issues.some((issue) => issue.message.includes("Instructor notes only"))).toBe(true);
    io.frames.mockResolvedValue([]);
    io.speech.mockRejectedValue(new Error("unreadable"));
    await expect(buildLectureAnnouncement({ ...emptyProject(), parts: [{ ...part, focus: "" }] }, signal(), vi.fn(), io)).rejects.toThrow("No spoken or visible content");
  });
  it("uses unique valid section IDs across recordings and aborts before drafting", async () => {
    const io = runtime();
    const result = await buildLectureAnnouncement({ ...emptyProject(), parts: [part, { ...part, id: "other" }] }, signal(), vi.fn(), io);
    expect(result.evidence.flatMap((item) => item.sections.map((s) => s.id))).toEqual(["part_0_section_0", "part_1_section_0"]);
    const controller = new AbortController();
    io.frames.mockImplementation(async () => { controller.abort(); return []; });
    io.draft.mockClear();
    await expect(buildLectureAnnouncement({ ...emptyProject(), parts: [part] }, controller.signal, vi.fn(), io)).rejects.toThrow();
    expect(io.draft).not.toHaveBeenCalled();
  });
  it("samples short vertical screen recordings within 0.6 seconds of each relevant screen", () => {
    const times = announcementFrameTimes(24.848, 24, []);
    for (const target of [0, 3, 5, 11, 13, 14, 15, 16, 17, 19, 20, 21, 22]) expect(Math.min(...times.map((time) => Math.abs(time - target)))).toBeLessThan(0.6);
    expect(times).toHaveLength(24);
  });
});
describe("announcement watch links", () => {
  const other = { ...part, id: "other", title: "Unrelated lecture", watchUrl: "https://watch.example.test/two" };
  it("copies only validated links with a singular Watch label and no placeholders", () => {
    const project = { ...emptyProject(), parts: [part, { ...other, watchUrl: "javascript:alert(1)" }], announcementBody: "Instructions" };
    expect(copiedLectureAnnouncement(project)).toContain("Watch: Screen recording");
    expect(copiedLectureAnnouncement(project)).not.toContain("Watch in this order");
    expect(copiedLectureAnnouncement(project)).not.toContain("[Add");
    expect(watchLink("not a link")).toBe("");
  });
  it("persists selected scope and preserves legacy all-recordings order", () => {
    const project = { ...emptyProject(), parts: [part, other], announcementPartIds: ["other"], announcementBody: "Instructions" };
    expect(announcementParts(project)).toEqual([other]);
    expect(copiedLectureAnnouncement(project)).not.toContain(part.watchUrl);
    expect(copiedLectureAnnouncement({ ...project, announcementPartIds: undefined })).toContain(`Watch in this order:\n1. ${part.title}`);
    expect(announcementParts({ ...project, announcementPartIds: ["removed"] })).toEqual([]);
  });
});
