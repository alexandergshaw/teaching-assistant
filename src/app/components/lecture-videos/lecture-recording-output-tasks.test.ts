import { describe, expect, it, vi } from "vitest";
import { generateLectureAnnouncementOutput, newRecordingOutputTasks } from "./lecture-recording-output-tasks";
import { generateHistoryFiles } from "./recording-history-generation";
import { emptyProject, keepCurrentLectureExports, type LecturePart } from "./lectureProject";
import { buildLectureAnnouncement, copiedLectureAnnouncement } from "./lecture-announcement";
import { generateCaptionedLectureVideo, generateNarratedLectureVideo } from "./lecture-output-generation";

vi.mock("./lecture-output-generation", async (importOriginal) => ({
  ...await importOriginal<typeof import("./lecture-output-generation")>(),
  generateCaptionedLectureVideo: vi.fn(),
  generateNarratedLectureVideo: vi.fn(),
}));
vi.mock("./lecture-recording-deck", () => ({ buildLectureRecordingDeck: vi.fn() }));
vi.mock("./lecture-announcement", () => ({ buildLectureAnnouncement: vi.fn(), copiedLectureAnnouncement: vi.fn() }));

const part: LecturePart = {
  id: "new-recording", title: "New recording", source: new File(["recording"], "original.webm"),
  audioMode: "source", duration: 12, focus: "", watchUrl: "", cues: [],
};

describe("new recording output tasks", () => {
  it("captions the newly narrated recording in Both mode and keeps per-tile uploads", async () => {
    const narrated = new Blob(["narrated"]);
    const captioned = new Blob(["captioned"]);
    const caption = Promise.withResolvers<LecturePart>();
    const narration = Promise.withResolvers<LecturePart>();
    const override = { ...part, id: "upload", source: new File(["other media"], "override.webm") };
    const signal = new AbortController().signal;
    const download = vi.fn();
    let project = { ...emptyProject(), videoOutputMode: "both" as const, parts: [part, override], selectedId: part.id,
      outputInputIds: { captions: override.id, narration: override.id } };
    vi.mocked(generateCaptionedLectureVideo).mockReturnValue(caption.promise);
    vi.mocked(generateNarratedLectureVideo).mockReturnValue(narration.promise);
    const tasks = newRecordingOutputTasks(part, project, "account", signal, (change) => {
      const updated = change(project);
      project = { ...project, parts: updated.parts.map((next, i) => keepCurrentLectureExports(project.parts[i], next)) };
    }, download);
    const done = tasks.video(vi.fn());
    expect(generateCaptionedLectureVideo).not.toHaveBeenCalled();
    expect(generateNarratedLectureVideo).toHaveBeenCalledWith(part, 0, project, signal, expect.any(Function));
    const withNarration: LecturePart = { ...part, audioMode: "cues", output: narrated };
    narration.resolve(withNarration);
    await vi.waitFor(() => expect(generateCaptionedLectureVideo).toHaveBeenCalledWith(withNarration, signal, expect.any(Function)));
    caption.resolve({ ...withNarration, captions: { mode: "custom", custom: [{ id: "cue", start: "0", end: "5", text: "A screen title appears." }] },
      captionBasis: "speech", captionMedia: "narrated", captionedNarrated: captioned });
    await done;
    expect(project.parts[0]).toMatchObject({ audioMode: "cues", output: narrated, captionedNarrated: captioned, captionMedia: "narrated" });
    expect(project.parts[1]).toBe(override);
    expect(download.mock.calls.map(([file]) => file.kind)).toEqual(["narrated", "captioned-narrated"]);
  });
});

it("hands the generated editor file and its ordered exact source IDs to the archive callback", async () => {
  const second = { ...part, id: "second-recording" };
  const project = { ...emptyProject(), parts: [part, second] };
  const ids = [second.id, part.id];
  vi.mocked(buildLectureAnnouncement).mockResolvedValueOnce({
    title: "Review the assignment", message: "Use both recordings.", evidence: [], issues: [], partIds: ids,
  });
  vi.mocked(copiedLectureAnnouncement).mockReturnValueOnce("Review the assignment\n\nUse both recordings.");
  const download = vi.fn();
  await generateLectureAnnouncementOutput(project, new AbortController().signal, vi.fn(), vi.fn(), download);

  expect(download).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "announcement" }), ids);
  expect(await download.mock.calls[0][0].blob.text()).toBe("Review the assignment\n\nUse both recordings.\n");
});
it("uses every archived source in order when regenerating an announcement with new instructions", async () => {
  const second = { ...part, id: "earlier-recording" };
  const parts = [second, part];
  const signal = new AbortController().signal;
  const progress = vi.fn();
  vi.mocked(buildLectureAnnouncement).mockResolvedValueOnce({
    title: "Updated subject", message: "Both recordings covered.", evidence: [], issues: [], partIds: parts.map(({ id }) => id),
  });
  vi.mocked(copiedLectureAnnouncement).mockReturnValueOnce("Updated subject\n\nBoth recordings covered.");

  const files = await generateHistoryFiles("announcement", parts, emptyProject(), "account", "Make the deadline clear", signal, progress);
  expect(buildLectureAnnouncement).toHaveBeenLastCalledWith(
    expect.objectContaining({ parts, selectedId: second.id, revisionInstructions: "Make the deadline clear" }), signal, progress,
  );
  expect(files).toHaveLength(1);
  expect(await files[0].blob.text()).toContain("Both recordings covered.");
});