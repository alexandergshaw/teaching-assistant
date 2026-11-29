import { afterEach, describe, expect, it, vi } from "vitest";
import { extractVideoFrames } from "./narrate-video";
import { UPLOAD_WIRE_BUDGET_BYTES } from "./upload-budget";

vi.mock("./caption-burn", () => ({
  awaitVideoMetadata: vi.fn(async () => undefined),
  ensureFiniteDuration: vi.fn(async () => 24.85),
  seekVideoTo: vi.fn(async (video, time) => { video.currentTime = time; return "seeked"; }),
  awaitVideoFrameData: vi.fn(async () => undefined),
}));
vi.mock("./narration-frame-selection", () => ({
  narrationProbeTimes: () => [0],
  narrationFrameChange: () => 0,
  narrationNoteTimes: () => [],
  selectNarrationFrameTimes: () => [0, 5],
}));

const budget = Math.floor((UPLOAD_WIRE_BUDGET_BYTES - 384 * 1024) / 36);
type Encoding = { type: string; quality: number; width: number; height: number; time: number };
function browser(encode: (call: Encoding) => { type?: string; length: number }) {
  const calls: Encoding[] = [];
  const video = { currentTime: 0, videoWidth: 1080, videoHeight: 1920, removeAttribute: vi.fn(), load: vi.fn() };
  const canvases: object[] = [];
  vi.stubGlobal("document", { createElement: (tag: string) => {
    if (tag === "video") return video;
    const canvas = {
      width: 0, height: 0, time: 0,
      getContext: () => ({
        drawImage: (source: { currentTime?: number; time?: number }) => { canvas.time = source.currentTime ?? source.time ?? 0; },
        getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      }),
      toDataURL: (type: string, quality: number) => {
        const call = { type, quality, width: canvas.width, height: canvas.height, time: canvas.time };
        calls.push(call);
        const output = encode(call);
        return `data:${output.type ?? type};base64,${"A".repeat(output.length)}`;
      },
    };
    canvases.push(canvas);
    return canvas;
  } });
  return { calls, video, canvases };
}
afterEach(() => vi.unstubAllGlobals());
const options = (profile?: "announcement") => ({ profile, timestampNotes: "", signal: new AbortController().signal });

describe("announcement screen encoding", () => {
  it("retains high resolution JPEG when it already fits", async () => {
    const io = browser(() => ({ length: 100 }));
    expect((await extractVideoFrames("blob:recording", 36, options("announcement"))).frames).toHaveLength(36);
    expect(io.calls).toHaveLength(36);
    expect(io.calls.every(({ type, quality, height }) => type === "image/jpeg" && quality === 0.86 && height === 1440)).toBe(true);
    expect(io.canvases).toHaveLength(1);
  });
  it("keeps all 36 screens and their timestamps when JPEG exceeds the wire budget", async () => {
    const io = browser(({ type, quality }) => ({ length: type === "image/webp" && quality <= 0.72 ? budget : budget + 100 }));
    const result = await extractVideoFrames("blob:recording", 36, options("announcement"));
    expect(result.frames).toHaveLength(36);
    expect(result.frames[7].timeSec).toBe(4.95);
    expect(result.frames[28].timeSec).toBe(19.8);
    expect(result.frames.at(-1)?.timeSec).toBe(24.75);
    expect(result.frames.every((frame) => frame.base64.length <= budget)).toBe(true);
    expect(result.frames.reduce((sum, frame) => sum + frame.base64.length, 384 * 1024)).toBeLessThanOrEqual(UPLOAD_WIRE_BUDGET_BYTES);
    expect(io.calls.slice(0, 5).map(({ type, quality }) => [type, quality])).toEqual([
      ["image/jpeg", 0.86], ["image/jpeg", 0.65], ["image/jpeg", 0.45], ["image/webp", 0.8], ["image/webp", 0.72],
    ]);
    expect(io.canvases).toHaveLength(1);
    expect(io.video.load).toHaveBeenCalledOnce();
  });
  it("scales only oversized screens and restores full screen dimensions on the next frame", async () => {
    const io = browser(({ time, height }) => ({ length: time > 0 || height <= 1224 ? 100 : budget + 100 }));
    const result = await extractVideoFrames("blob:recording", 36, options("announcement"));
    expect(result.frames).toHaveLength(36);
    expect(io.calls.some(({ height }) => height === 1224)).toBe(true);
    expect(io.calls.find(({ time }) => time > 0)).toMatchObject({ width: 810, height: 1440, type: "image/jpeg", quality: 0.86 });
  });
  it("ignores unsupported WebP output and uses bounded JPEG resizing", async () => {
    const io = browser(({ type, height }) => ({ type: type === "image/webp" ? "image/png" : type, length: type === "image/webp" || height <= 1008 ? 100 : budget + 100 }));
    expect((await extractVideoFrames("blob:recording", 36, options("announcement"))).frames).toHaveLength(36);
    expect(io.calls.some(({ type, height }) => type === "image/jpeg" && height === 1008)).toBe(true);
  });
  it("reports screens that cannot fit after bounded attempts and releases the video", async () => {
    const io = browser(() => ({ length: budget + 100 }));
    await expect(extractVideoFrames("blob:recording", 36, options("announcement"))).rejects.toThrow("A screen image exceeds the announcement upload limit");
    expect(Math.min(...io.calls.map(({ height }) => height))).toBe(792);
    expect(io.video.load).toHaveBeenCalledOnce();
  });
  it("keeps the original narration JPEG fallback and failure behavior", async () => {
    const io = browser(({ quality }) => ({ length: quality === 0.35 ? 100 : UPLOAD_WIRE_BUDGET_BYTES }));
    expect((await extractVideoFrames("blob:recording", 24, options())).frames).toHaveLength(2);
    expect(io.calls.map(({ type, quality, height }) => [type, quality, height])).toEqual([
      ["image/jpeg", 0.6, 640], ["image/jpeg", 0.35, 640], ["image/jpeg", 0.6, 640], ["image/jpeg", 0.35, 640],
    ]);
    browser(() => ({ length: UPLOAD_WIRE_BUDGET_BYTES }));
    await expect(extractVideoFrames("blob:recording", 24, options())).rejects.toThrow("A video frame is too large to draft narration");
  });
});
