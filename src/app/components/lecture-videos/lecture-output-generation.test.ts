import { describe, expect, it, vi } from "vitest";
import { generateCaptionedLectureVideo, generateNarratedLectureVideo, runCombinedLectureVideoOutput } from "./lecture-output-generation";
import { emptyProject, renderBlocker, type LecturePart } from "./lectureProject";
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
  it("fits six freshly drafted clips on a short recording despite overlapping proposed slots", async () => {
    const io = runtime();
    const starts = [0, 4, 8, 12, 16, 20];
    const lengths = [3.8, 4.2, 3.8, 3.7, 3.9, 4.7];
    io.draft.mockResolvedValue(starts.map((start, index) => ({ ...cue, id: String(index), start: String(start), end: String(start + 6) })));
    io.voice.mockImplementation(async (cue) => ({ blob: new Blob(["voice"]), name: "Voice", duration: lengths[Number(cue.id)] }));
    const result = await generateNarratedLectureVideo({ ...part, duration: 24.848 }, 0, emptyProject(), signal(), vi.fn(), io);
    expect(io.draft).toHaveBeenCalledOnce(); expect(io.voice).toHaveBeenCalledTimes(6);
    expect(renderBlocker(result)).toBeUndefined(); expect(io.render).toHaveBeenCalledOnce();
    result.cues.forEach((cue, index) => {
      expect(Number(cue.start)).toBeGreaterThanOrEqual(starts[index]);
      expect(Number(cue.start) - starts[index]).toBeLessThanOrEqual(0.75);
      expect(Number(cue.end)).toBeLessThanOrEqual(24.848);
    });
  });
  it("extends fresh slots into available gaps without moving fractional event starts earlier", async () => {
    const io = runtime();
    io.draft.mockResolvedValue([{ ...cue, start: "1.23456", end: "1.3" }]);
    const result = await generateNarratedLectureVideo(part, 0, emptyProject(), signal(), vi.fn(), io);
    expect(result.cues[0].start).toBe("1.235"); expect(Number(result.cues[0].end)).toBeGreaterThan(1.3);
    expect(renderBlocker(result)).toBeUndefined(); expect(io.draft).toHaveBeenCalledOnce();
  });
  it("uses one shorter Gemini draft and revoices only the replacement after measured audio cannot fit", async () => {
    const io = runtime();
    io.draft.mockResolvedValueOnce([{ ...cue, id: "first", start: "0", end: "2" }, { ...cue, id: "second", start: "2", end: "6" }])
      .mockResolvedValueOnce([{ ...cue, id: "new-first", start: "0", text: "Open" }, { ...cue, id: "new-second", start: "0", text: "Review" }]);
    io.voice.mockImplementation(async (cue) => ({ blob: new Blob(["voice"]), name: "Voice", duration: cue.id.startsWith("new-") ? 1 : 3.5 }));
    const progress = vi.fn();
    const result = await generateNarratedLectureVideo({ ...part, duration: 6 }, 0, emptyProject(), signal(), progress, io);
    expect(io.draft).toHaveBeenCalledTimes(2); expect(io.voice).toHaveBeenCalledTimes(4);
    expect(io.draft.mock.calls[1][2].guidance).toContain("ONE SHORTER NARRATION RETRY");
    expect(io.draft.mock.calls[1][2].guidance).toContain("overall opening before specific actions and a grounded closing");
    expect(io.draft.mock.calls[1][2].guidance).toContain("Cue 2: start 2 s");
    expect(result.cues.map((cue) => cue.start)).toEqual(["0", "2"]);
    expect(result.cues.map((cue) => cue.text)).toEqual(["Open", "Review"]);
    expect(progress).toHaveBeenCalledWith(expect.stringContaining("Shortening narration once"));
    expect(renderBlocker(result)).toBeUndefined();
  });
  it("stops after the single timing retry with measured diagnostics and retains prior saved output", async () => {
    const io = runtime(); io.voice.mockResolvedValue({ blob: new Blob(["voice"]), name: "Voice", duration: 9 });
    const saved = { ...part, output };
    await expect(generateNarratedLectureVideo(saved, 0, emptyProject(), signal(), vi.fn(), io))
      .rejects.toThrow("after one shorter draft. Cue 1 at 0.00 s needs 9.00 s of speech, but only 8.00 s remains");
    expect(io.draft).toHaveBeenCalledTimes(2); expect(io.voice).toHaveBeenCalledTimes(2);
    expect(io.render).not.toHaveBeenCalled(); expect(saved.output).toBe(output); expect(saved.cues).toEqual([]);
    expect(io.context().close).toHaveBeenCalledOnce();
  });
  it("keeps edited cue timing strict and never retimes or redrafts manual cues", async () => {
    const io = runtime();
    const edited = { ...part, cues: [{ ...cue, end: "1", audio: { blob: new Blob(["voice"]), name: "Voice", duration: 2 } }] };
    await expect(generateNarratedLectureVideo(edited, 0, emptyProject(), signal(), vi.fn(), io)).rejects.toThrow("Resolve cue timing");
    expect(io.draft).not.toHaveBeenCalled(); expect(io.voice).not.toHaveBeenCalled(); expect(io.render).not.toHaveBeenCalled();
    expect(edited.cues[0].end).toBe("1");
  });
  it("honors cancellation during the shorter draft without more voices or rendering", async () => {
    const io = runtime(); const controller = new AbortController();
    io.voice.mockResolvedValue({ blob: new Blob(["voice"]), name: "Voice", duration: 9 });
    io.draft.mockResolvedValueOnce([cue]).mockImplementationOnce(async () => { controller.abort(); return [cue]; });
    await expect(generateNarratedLectureVideo(part, 0, emptyProject(), controller.signal, vi.fn(), io)).rejects.toThrow();
    expect(io.draft).toHaveBeenCalledTimes(2); expect(io.voice).toHaveBeenCalledOnce(); expect(io.render).not.toHaveBeenCalled();
  });
  it("accepts a shorter cue inventory and clamps it forward to nearby original event anchors", async () => {
    const io = runtime();
    io.draft.mockResolvedValueOnce([0, 2, 5].map((start, index) => ({ ...cue, id: String(index), start: String(start) })))
      .mockResolvedValueOnce([{ ...cue, id: "short-one", start: "1.9" }, { ...cue, id: "short-two", start: "5.1" }]);
    io.voice.mockImplementation(async (cue) => ({ blob: new Blob(["voice"]), name: "Voice", duration: cue.id.startsWith("short-") ? 0.8 : 4 }));
    const result = await generateNarratedLectureVideo(part, 0, emptyProject(), signal(), vi.fn(), io);
    expect(result.cues.map((cue) => cue.start)).toEqual(["2", "5.1"]);
    expect(io.draft).toHaveBeenCalledTimes(2); expect(io.voice).toHaveBeenCalledTimes(5); expect(io.render).toHaveBeenCalledOnce();
    expect(renderBlocker(result)).toBeUndefined();
  });
  it("chooses the later event anchor when a combined retry cue is equally close to two events", async () => {
    const io = runtime();
    io.draft.mockResolvedValueOnce([{ ...cue, start: "0" }, { ...cue, id: "later", start: "4" }])
      .mockResolvedValueOnce([{ ...cue, id: "combined", start: "2" }]);
    io.voice.mockImplementation(async (cue) => ({ blob: new Blob(["voice"]), name: "Voice", duration: cue.id === "combined" ? 1 : 9 }));
    const result = await generateNarratedLectureVideo(part, 0, emptyProject(), signal(), vi.fn(), io);
    expect(result.cues[0].start).toBe("4"); expect(renderBlocker(result)).toBeUndefined();
  });
  it("resumes audio at the gesture then drafts, voices, renders, and returns an atomic narration result", async () => {
    const io = runtime(); const project = { ...emptyProject(), parts: [part], voice: { id: "teacher", name: "Teacher" } };
    const result = await generateNarratedLectureVideo(part, 0, project, signal(), vi.fn(), io);
    expect(io.context().resume).toHaveBeenCalledOnce();
    expect(vi.mocked(io.context().resume).mock.invocationCallOrder[0]).toBeLessThan(io.draft.mock.invocationCallOrder[0]);
    expect(io.voice).toHaveBeenCalledWith(cue, "teacher", expect.any(AbortSignal), { mode: "natural" });
    expect(io.render).toHaveBeenCalledWith(part.source, [{ startSec: 0, base64: "voice-base64", mimeType: "audio/mpeg" }], "replace", expect.any(Function), expect.objectContaining({ audioContext: io.context(), strict: true }));
    expect(result).toMatchObject({ audioMode: "cues", output, cues: [expect.objectContaining({ text: cue.text, audio: expect.anything() })] });
    expect(part.cues).toEqual([]); expect(part.output).toBeUndefined();
    expect(io.context().close).toHaveBeenCalledOnce();
  });
  it("voices the accepted opening and closing exactly as the first and last script lines", async () => {
    const io = runtime();
    const opening = "Ever wondered how the budget cap changes your route choice?";
    const closing = "Now you can compare only the routes that meet the cap.";
    const phrases = [{ text: closing, direction: "pause" as const }];
    io.draft.mockResolvedValueOnce([
      { ...cue, id: "opening", start: "0", end: "6", text: opening },
      { ...cue, id: "detail", start: "7", end: "12", text: "Check the listed route costs." },
      { ...cue, id: "closing", start: "15", end: "20", text: closing, phrases },
    ]);
    const narrated = await generateNarratedLectureVideo({ ...part, duration: 20 }, 0, emptyProject(), signal(), vi.fn(), io);
    expect(io.voice.mock.calls[0][0].text).toBe(opening);
    expect(io.voice.mock.calls.at(-1)?.[0]).toMatchObject({ text: closing, phrases });
    expect(narrated.cues.map(({ text }) => text)).toEqual([opening, "Check the listed route costs.", closing]);
    expect(io.render.mock.calls[0][1].map(({ startSec }) => startSec)).toEqual([0, 7, 15]);
  });
  it("reuses voiced script cues and keeps the source-audio mix setting", async () => {
    const io = runtime(); const audio = { ...await io.voice(cue, undefined, signal()), deliveryMode: "natural" as const }; io.voice.mockClear();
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
    expect(io.draft).toHaveBeenCalledOnce();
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
