import { describe, expect, it, vi } from "vitest";
import { generateCaptionedLectureVideo, generateNarratedLectureVideo, runCombinedLectureVideoOutput } from "./lecture-output-generation";
import { emptyProject, type LecturePart } from "./lectureProject";
import type { renderNarratedVideo } from "@/lib/narrate-video";
import type { generateLectureCaptionDrafts } from "./lecture-caption-generation";
import type { draftPartCues, synthesizeCue } from "./lectureWorkflow";
vi.mock("./lecture-caption-generation", () => ({ generateLectureCaptionDrafts: vi.fn() }));
vi.mock("./lectureWorkflow", () => ({ draftPartCues: vi.fn(), synthesizeCue: vi.fn() }));
vi.mock("@/lib/narrate-video", () => ({ renderNarratedVideo: vi.fn() }));
const cue = { id: "cue", start: "0", end: "3", text: "Explain the page" };
const part: LecturePart = { id: "source", title: "Demo", focus: "", source: new File(["original"], "demo.mp4", { type: "video/mp4" }), duration: 8, cues: [], audioMode: "source", watchUrl: "" };
const output = new Blob(["rendered"], { type: "video/mp4" });
function runtime() {
  const context = { resume: vi.fn(async () => {}), close: vi.fn(async () => {}), state: "running" } as unknown as AudioContext;
  return {
    context: vi.fn(() => context),
    captions: vi.fn<typeof generateLectureCaptionDrafts>().mockResolvedValue({ drafts: [cue], basis: "speech" }),
    draft: vi.fn<typeof draftPartCues>().mockResolvedValue([cue]),
    voice: vi.fn<typeof synthesizeCue>().mockResolvedValue({ blob: new Blob(["voice"], { type: "audio/mpeg" }), name: "Voice", duration: 2 }),
    render: vi.fn<typeof renderNarratedVideo>().mockResolvedValue(output), base64: vi.fn(async () => "voice-base64"),
  };
}
const signal = () => new AbortController().signal;

describe("combined narration and captions", () => {
  it("starts both jobs on independent uploads without waiting", async () => {
    const captionInput = { ...part, id: "separate" };
    const voice = Promise.withResolvers<LecturePart>();
    const narrate = vi.fn(() => voice.promise);
    const caption = vi.fn(async (source: LecturePart) => source);
    const finished = runCombinedLectureVideoOutput(captionInput, part, narrate, caption, signal());
    expect(narrate).toHaveBeenCalledWith(part);
    expect(caption).toHaveBeenCalledWith(captionInput);
    voice.resolve(part);
    await finished;
  });

  it("still captions the original if a same-source narration fails", async () => {
    const narrate = vi.fn(async () => { throw new Error("Voice unavailable."); });
    const caption = vi.fn(async (source: LecturePart) => source);
    await expect(runCombinedLectureVideoOutput(part, part, narrate, caption, signal())).rejects.toThrow("Narration: Voice unavailable.");
    expect(caption).toHaveBeenCalledWith(part);
  });
});

describe("complete video output generation", () => {
  it("resumes audio at the gesture then drafts, voices, renders, and returns an atomic narration result", async () => {
    const io = runtime(); const project = { ...emptyProject(), parts: [part], voice: { id: "teacher", name: "Teacher" } };
    const result = await generateNarratedLectureVideo(part, 0, project, signal(), vi.fn(), io);
    expect(io.context().resume).toHaveBeenCalledOnce();
    expect(vi.mocked(io.context().resume).mock.invocationCallOrder[0]).toBeLessThan(io.draft.mock.invocationCallOrder[0]);
    expect(io.voice).toHaveBeenCalledWith(cue, "teacher", expect.any(AbortSignal));
    expect(io.render).toHaveBeenCalledWith(part.source, [{ startSec: 0, base64: "voice-base64", mimeType: "audio/mpeg" }], "replace", expect.any(Function), expect.objectContaining({ audioContext: io.context(), strict: true }));
    expect(result).toMatchObject({ audioMode: "cues", output, cues: [expect.objectContaining({ text: cue.text, audio: expect.anything() })] });
    expect(part.cues).toEqual([]); expect(part.output).toBeUndefined();
    expect(io.context().close).toHaveBeenCalledOnce();
  });
  it("reuses voiced script cues and keeps the source-audio mix setting", async () => {
    const io = runtime(); const audio = await io.voice(cue, undefined, signal()); io.voice.mockClear();
    const saved = { ...part, cues: [{ ...cue, audio }], mixSourceAudio: true };
    const result = await generateNarratedLectureVideo(saved, 0, emptyProject(), signal(), vi.fn(), io);
    expect(io.draft).not.toHaveBeenCalled(); expect(io.voice).not.toHaveBeenCalled();
    expect(io.render.mock.calls[0][2]).toBe("mix"); expect(result.cues).toEqual(saved.cues);
  });
  it("captions the current rendered media and burns onto exactly that same blob", async () => {
    const io = runtime(); const rendered = { ...part, output, audioMode: "cues" as const };
    const result = await generateCaptionedLectureVideo(rendered, signal(), vi.fn(), io);
    const sampled = io.captions.mock.calls[0][0];
    expect(await sampled.source.text()).toBe(await output.text());
    expect(sampled).toMatchObject({ audioMode: "source", output: undefined, cues: [] });
    expect(io.render.mock.calls[0][0]).toBe(output);
    expect(result.captionedNarrated).toBe(output); expect(result.captionBasis).toBe("speech");
    expect(result.source).toBe(part.source);
    expect(io.context().close).toHaveBeenCalledOnce();
  });
  it("creates a captioned original video from timed visible events without prerequisite narration", async () => {
    const io = runtime(); io.captions.mockResolvedValue({ drafts: [cue], basis: "screens" });
    const progress = vi.fn(); const result = await generateCaptionedLectureVideo(part, signal(), progress, io);
    expect(io.captions.mock.calls[0][0].source).toBe(part.source);
    expect(io.render.mock.calls[0][0]).toBe(part.source);
    expect(io.render.mock.calls[0][4]?.drawOverlay).toBeTypeOf("function");
    expect(result.captionedOriginal).toBe(output); expect(result.captionBasis).toBe("screens");
    expect(progress).toHaveBeenCalledWith("Rendering captions describing visible events…");
    expect(io.draft).not.toHaveBeenCalled(); expect(io.voice).not.toHaveBeenCalled();
  });
  it("rejects invalid caption timing before rendering", async () => {
    const io = runtime(); io.captions.mockResolvedValue({ drafts: [{ ...cue, end: "90" }], basis: "screens" });
    await expect(generateCaptionedLectureVideo(part, signal(), vi.fn(), io)).rejects.toThrow("valid start and end");
    expect(io.render).not.toHaveBeenCalled(); expect(io.context().close).toHaveBeenCalledOnce();
  });
  it("cleans up a failed audio resume before invoking providers", async () => {
    const io = runtime(); vi.mocked(io.context().resume).mockRejectedValue(new Error("Gesture required"));
    await expect(generateNarratedLectureVideo(part, 0, emptyProject(), signal(), vi.fn(), io)).rejects.toThrow("Gesture required");
    expect(io.draft).not.toHaveBeenCalled(); expect(io.context().close).toHaveBeenCalledOnce();
  });
  it("leaves existing outputs intact when synthesis fails", async () => {
    const io = runtime(); io.voice.mockRejectedValue(new Error("Provider unavailable"));
    const saved = { ...part, output };
    await expect(generateNarratedLectureVideo(saved, 0, emptyProject(), signal(), vi.fn(), io)).rejects.toThrow("Provider unavailable");
    expect(saved.output).toBe(output); expect(saved.cues).toEqual([]); expect(io.render).not.toHaveBeenCalled();
    expect(io.context().close).toHaveBeenCalledOnce();
  });
  it("rejects a cancelled render without returning replacement output", async () => {
    const io = runtime(); const controller = new AbortController();
    io.render.mockImplementation(async () => { controller.abort(); return output; });
    await expect(generateCaptionedLectureVideo(part, controller.signal, vi.fn(), io)).rejects.toThrow();
    expect(part.captionedOriginal).toBeUndefined(); expect(io.context().close).toHaveBeenCalledOnce();
  });
  it("ignores provider and renderer callbacks after the caption primitive has completed", async () => {
    const io = runtime(); const progress = vi.fn();
    await generateCaptionedLectureVideo(part, signal(), progress, io);
    progress.mockClear();
    io.captions.mock.calls[0][2]("Late source callback");
    io.render.mock.calls[0][3]?.(50);
    expect(progress).not.toHaveBeenCalled();
  });
});
