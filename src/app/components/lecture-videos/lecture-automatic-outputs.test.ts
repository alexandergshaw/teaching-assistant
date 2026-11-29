import { describe, expect, it, vi } from "vitest";
import { runAutomaticLectureOutputs } from "./lecture-automatic-outputs";

describe("automatic recording outputs", () => {
  it("starts every checked output before another completes and leaves unchecked outputs idle", async () => {
    const video = Promise.withResolvers<void>();
    const slides = Promise.withResolvers<void>();
    const tasks = {
      video: vi.fn(() => video.promise),
      slides: vi.fn(() => slides.promise),
      announcement: vi.fn(async () => {}),
    };
    const report = vi.fn();
    const finished = runAutomaticLectureOutputs(
      { video: true, slides: true, announcement: false }, tasks, new AbortController().signal, report,
    );
    expect(tasks.video).toHaveBeenCalledOnce();
    expect(tasks.slides).toHaveBeenCalledOnce();
    expect(tasks.announcement).not.toHaveBeenCalled();
    video.reject(new Error("Voice unavailable."));
    slides.resolve();
    await finished;
    expect(report).toHaveBeenCalledWith("video", "Voice unavailable.");
    expect(report).toHaveBeenCalledWith("slides", "Ready. Download requested.");
  });

  it.each([
    [], ["video"], ["slides"], ["announcement"],
    ["video", "slides"], ["video", "announcement"], ["slides", "announcement"],
    ["video", "slides", "announcement"],
  ].map((enabled) => ({ enabled })))("runs precisely the enabled deliverables $enabled", async ({ enabled }) => {
    const tasks = { video: vi.fn(), slides: vi.fn(), announcement: vi.fn() };
    const settings = Object.fromEntries(enabled.map((kind) => [kind, true]));
    await runAutomaticLectureOutputs(settings, tasks, new AbortController().signal, vi.fn());
    for (const [kind, task] of Object.entries(tasks)) {
      expect(task).toHaveBeenCalledTimes(enabled.includes(kind) ? 1 : 0);
    }
  });

  it("does not run old projects' unchecked tasks or report progress after abort", async () => {
    const controller = new AbortController();
    const report = vi.fn();
    const task = vi.fn(async (progress: (message: string) => void) => {
      controller.abort();
      progress("Late status");
    });
    const tasks = { video: task, slides: task, announcement: task };
    await runAutomaticLectureOutputs(undefined, tasks, controller.signal, report);
    expect(task).not.toHaveBeenCalled();
    await runAutomaticLectureOutputs({ video: true, announcement: true }, tasks, controller.signal, report);
    expect(task).toHaveBeenCalledOnce();
    expect(report.mock.calls).toEqual([["video", "Starting…"]]);
  });
});
