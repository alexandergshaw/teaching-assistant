import { afterEach, describe, expect, it, vi } from "vitest";
import { requestLectureOutput, LECTURE_OUTPUT_RESPONSE_BYTES } from "./lecture-output-transport";
afterEach(() => vi.unstubAllGlobals());
describe("parallel recording output transport", () => {
  it("dispatches independent output requests before either response completes", async () => {
    const releases: ((response: Response) => void)[] = [];
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => releases.push(resolve)));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    const first = requestLectureOutput("narration", [[], 10, "Context"], signal);
    const second = requestLectureOutput("voice", ["Words", undefined], signal);
    expect(fetcher).toHaveBeenCalledTimes(2);
    releases[0](Response.json({ segments: [{ start: 0, end: 10, text: "Words" }] }));
    releases[1](Response.json({ base64: "AAAA", mimeType: "audio/mpeg" }));
    await expect(first).resolves.toHaveProperty("segments");
    await expect(second).resolves.toHaveProperty("base64", "AAAA");
    expect(fetcher.mock.calls[0]).toEqual(["/api/lecture-output", expect.objectContaining({ credentials: "same-origin", signal: expect.any(AbortSignal) })]);
  });
  it.each([{ slides: "bad" }, { segments: [{ start: 5, end: 2, text: "Words" }] }, []])("rejects malformed successful output %#", async (body) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(body)));
    await expect(requestLectureOutput("narration", [[], 10, ""])).rejects.toThrow("invalid");
  });
  it("preserves authenticated errors and rejects oversized responses and requests", async () => {
    const fetcher = vi.fn(async () => Response.json({ error: "Sign in" }, { status: 401 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(requestLectureOutput("voice", ["Words"])).rejects.toThrow("Sign in");
    fetcher.mockImplementation(async () => new Response("x".repeat(LECTURE_OUTPUT_RESPONSE_BYTES + 1)));
    await expect(requestLectureOutput("voice", ["Words"])).rejects.toThrow("too large");
    await expect(requestLectureOutput("voice", ["x".repeat(4 * 1024 * 1024)])).rejects.toThrow("too large");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("observes cancellation before dispatch and during response reading", async () => {
    const abort = new AbortController();
    const fetcher = vi.fn(async () => new Response(new ReadableStream({ start() {} })));
    vi.stubGlobal("fetch", fetcher);
    const pending = requestLectureOutput("voice", ["Words"], abort.signal);
    await Promise.resolve(); abort.abort();
    await expect(pending).rejects.toThrow();
    await expect(requestLectureOutput("voice", ["Words"], abort.signal)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
