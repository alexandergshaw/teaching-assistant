import { describe, expect, it, vi } from "vitest";
vi.mock("@/app/actions/lecture-visual-captions", () => ({ generateVisualLectureCaptionsAction: vi.fn() }));
vi.mock("@/app/actions/media", () => ({ generateSlidesAction: vi.fn() }));
import { generateLectureCaptionDrafts } from "./lecture-caption-generation";
import { NoLectureSpeechError, transcribeLectureCaptions } from "./lecture-caption-transcription";
import type { LecturePart } from "./lectureProject";
const part: LecturePart = { id: "p", title: "Silent recording", source: new File(["video"], "input.webm"), duration: 2, focus: "", cues: [], audioMode: "cues", watchUrl: "" };
const drafts = [{ id: "caption", start: "0", end: "2", text: "The checklist appears." }];
const signal = () => new AbortController().signal;
const runtime = () => ({ speech: vi.fn(async () => drafts), frames: vi.fn(async () => [{ timeSec: 0, base64: "screen" }]), visual: vi.fn(async () => ({ drafts })) });
describe("direct lecture captions", () => {
  it("transcribes the selected source without requiring narration or using a separate take", async () => {
    const io = runtime();
    expect(await generateLectureCaptionDrafts(part, signal(), vi.fn(), io)).toEqual({ drafts, basis: "speech" });
    expect(io.speech).toHaveBeenCalledWith({ blob: part.source, duration: 2, kind: "video" }, expect.any(AbortSignal), expect.any(Function), undefined, true);
    expect(io.frames).not.toHaveBeenCalled();
  });
  it("honors spoken-caption length revisions and retains every word", async () => {
    const io = runtime();
    const result = await generateLectureCaptionDrafts({ ...part, revisionInstructions: "10 characters per cue" }, signal(), vi.fn(), io);
    expect(result.drafts.map(cue => cue.text).join(" ")).toBe(drafts[0].text);
    expect(result.drafts.every(cue => cue.text.length <= 10)).toBe(true);
    expect(result.drafts[0].start).toBe("0");
    expect(result.drafts.at(-1)?.end).toBe("2");
    await expect(generateLectureCaptionDrafts({ ...part, revisionInstructions: "Invent extra speech" }, signal(), vi.fn(), io)).rejects.toThrow("preserve the recorded words");
  });
  it("describes the same selected source only after verified absence of speech", async () => {
    const io = runtime();
    io.speech.mockRejectedValue(new NoLectureSpeechError());
    const abort = signal();
    expect(await generateLectureCaptionDrafts(part, abort, vi.fn(), io)).toEqual({ drafts, basis: "screens" });
    expect(io.frames).toHaveBeenCalledWith(part.source, abort, part.duration);
    expect(io.visual).toHaveBeenCalledWith({ frames: [{ timeSec: 0, base64: "screen" }], duration: 2 });
  });
  it.each(["Unauthorized", "Provider failed", "The browser could not read this audio"])("preserves %s errors instead of treating them as silence", async (message) => {
    const io = runtime(); io.speech.mockRejectedValue(new Error(message));
    await expect(generateLectureCaptionDrafts(part, signal(), vi.fn(), io)).rejects.toThrow(message);
    expect(io.frames).not.toHaveBeenCalled();
  });
  it("does not send encoded PCM silence to speech recognition", async () => {
    const transcribe = vi.fn();
    const close = vi.fn(async () => undefined);
    await expect(transcribeLectureCaptions({ blob: part.source, duration: 2, kind: "video" }, signal(), vi.fn(), {
      context: () => ({ state: "running", close }) as unknown as AudioContext,
      decode: vi.fn(async () => new Float32Array(48000).fill(1e-12)),
      extract: vi.fn(), transcribe,
    }, true)).rejects.toBeInstanceOf(NoLectureSpeechError);
    expect(transcribe).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });
  it("distinguishes a successful empty speech result from a provider authorization failure", async () => {
    const transcribe = vi.fn(async (): Promise<{ text: string } | { error: string }> => ({ text: "" }));
    const audio = {
      context: () => ({ state: "running", close: vi.fn(async () => undefined) }) as unknown as AudioContext,
      decode: vi.fn(async () => new Float32Array(48000).fill(0.1)), extract: vi.fn(), transcribe,
    };
    await expect(transcribeLectureCaptions({ blob: part.source, duration: 2, kind: "video" }, signal(), vi.fn(), audio, true)).rejects.toBeInstanceOf(NoLectureSpeechError);
    transcribe.mockResolvedValue({ error: "Not authorized" });
    await expect(transcribeLectureCaptions({ blob: part.source, duration: 2, kind: "video" }, signal(), vi.fn(), audio, true)).rejects.toThrow("Not authorized");
  });
});
