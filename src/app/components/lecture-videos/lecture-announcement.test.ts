import { describe, expect, it, vi } from "vitest";
import { announcementParts, buildLectureAnnouncement, copiedLectureAnnouncement, watchLink } from "./lecture-announcement";
import { announcementFrameLimit, announcementFrameTimes, announcementOpeningDetail } from "@/lib/announcement-frame-selection";
import { emptyProject, type LecturePart } from "./lectureProject";
import type { AnnouncementSection } from "@/lib/lecture-recording-announcement";
vi.mock("@/app/actions/lecture-recording-announcement", () => ({ readLectureAnnouncementEvidenceAction: vi.fn(), draftLectureRecordingAnnouncementAction: vi.fn() }));
vi.mock("@/app/actions/media", () => ({ generateSlidesAction: vi.fn() }));
vi.mock("./lecture-caption-transcription", () => ({ transcribeLectureRecordingSpeech: vi.fn() }));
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
  it.each(["rejected", "empty"])("drafts from screenshots alone when audio is %s and notes and captions are absent", async (audio) => {
    const io = runtime();
    if (audio === "rejected") io.speech.mockRejectedValue(new Error("silent"));
    else io.speech.mockResolvedValue({ text: "", truncated: false });
    const result = await buildLectureAnnouncement({ ...emptyProject(), parts: [{ ...part, focus: "", cues: [], captions: undefined }] }, signal(), vi.fn(), io);
    expect(result.message).toContain("pages 1-3");
    expect(result.evidence[0].sections[0].evidence[0]).toEqual(section.evidence[0]);
    expect(io.speech).toHaveBeenCalledOnce();
    expect(io.read).toHaveBeenCalledWith({ speech: "", notes: "", duration: part.duration, frames: [{ timeSec: 3, base64: "screen" }] });
    expect(io.draft).toHaveBeenCalledWith({ sections: [expect.objectContaining({ evidence: section.evidence, instructions: section.instructions })], exemplar: undefined });
    expect(result.issues.some((issue) => issue.message.includes("Audio could not"))).toBe(audio === "rejected");
  });
  it("preserves caption timestamps and still samples screens", async () => {
    const io = runtime();
    await buildLectureAnnouncement({ ...emptyProject(), parts: [{ ...part, captions: { mode: "custom", custom: [{ id: "c", start: "2", end: "5", text: "Read the handout" }] } }] }, signal(), vi.fn(), io);
    expect(io.speech).not.toHaveBeenCalled();
    expect(io.frames).toHaveBeenCalledOnce();
    expect(io.read).toHaveBeenCalledWith(expect.objectContaining({ speech: "[2-5 s] Read the handout" }));
  });
  it("uses notes beyond media limits, reports missing visuals and returns a flagged draft with no evidence", async () => {
    const io = runtime();
    const result = await buildLectureAnnouncement({ ...emptyProject(), parts: [{ ...part, duration: 4000 }] }, signal(), vi.fn(), io);
    expect(io.frames).not.toHaveBeenCalled();
    expect(io.speech).not.toHaveBeenCalled();
    expect(result.issues.some((issue) => issue.message.includes("Instructor notes only"))).toBe(true);
    io.frames.mockResolvedValue([]);
    io.speech.mockRejectedValue(new Error("unreadable"));
    const fallback = await buildLectureAnnouncement({ ...emptyProject(), parts: [{ ...part, focus: "" }] }, signal(), vi.fn(), io);
    expect(fallback.message).toContain(part.title);
    expect(fallback.issues.some((issue) => issue.message.includes("Review before sharing"))).toBe(true);
  });
  it("keeps source instructions available for copying after a writer failure", async () => {
    const io = runtime();
    io.draft.mockRejectedValue(new Error("Writer unavailable"));
    const project = { ...emptyProject(), parts: [part] };
    const result = await buildLectureAnnouncement(project, signal(), vi.fn(), io);
    expect(result.issues).toContainEqual({ message: expect.stringContaining("Writer unavailable") });
    expect(copiedLectureAnnouncement({ ...project, announcementBody: result.message })).toContain("Read pages 1-3");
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
  it("distributes the short recording budget across brief screens without exceeding the duration", () => {
    const baseline = announcementFrameTimes(24.85, 36, []);
    const times = announcementFrameTimes(24.85, announcementFrameLimit(24.85), [], [6.01]);
    expect(times.length).toBeLessThanOrEqual(48);
    expect(times).toEqual(expect.arrayContaining(baseline));
    expect(times).toContain(6.01);
    expect(times[0]).toBe(0);
    expect(times.at(-1)).toBeCloseTo(24.75);
    expect(times.some((time) => Math.abs(time - 19.800) < 0.001)).toBe(true);
    expect(baseline.some((time) => time >= 3.05 && time <= 3.35)).toBe(false);
    expect(times.some((time) => time >= 3.05 && time <= 3.35 && announcementOpeningDetail(time, 24.85))).toBe(true);
    expect(times.every((time, index) => time >= 0 && time < 24.85 && (!index || time > times[index - 1]))).toBe(true);
    expect(Math.max(...times.slice(1).map((time, index) => time - times[index]))).toBeLessThan(0.71);
  });
  it("uses two samples per second on shorter clips and retains the longer recording budget", () => {
    expect(announcementFrameTimes(2.1, announcementFrameLimit(2.1), [])).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(announcementFrameTimes(0.05, announcementFrameLimit(0.05), [])).toEqual([0]);
    expect(announcementFrameTimes(0, announcementFrameLimit(0), [])).toEqual([0]);
    expect(announcementFrameLimit(30)).toBe(48);
    expect(announcementFrameLimit(30.01)).toBe(24);
    expect(announcementFrameTimes(120, announcementFrameLimit(120), Array.from({ length: 30 }, (_, i) => i + 1))).toHaveLength(24);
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
