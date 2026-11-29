import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestLectureOutput } from "@/lib/lecture-output-transport";
import { audioFromBase64 } from "./lectureMedia";
import { previewNarrationPhrase, synthesizeCue } from "./lectureWorkflow";

vi.mock("@/lib/lecture-output-transport", () => ({ requestLectureOutput: vi.fn() }));
vi.mock("./lectureMedia", () => ({ audioFromBase64: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requestLectureOutput).mockResolvedValue({ base64: "voice", mimeType: "audio/mpeg" });
  vi.mocked(audioFromBase64).mockResolvedValue({ blob: new Blob(["preview"]), name: "Voice", duration: 1 });
});

describe("lecture cue synthesis and previews", () => {
  const phrase = { text: "Check the result.", direction: "restart" as const };

  it("previews only the requested phrase in the chosen voice", async () => {
    const { signal } = new AbortController();
    await previewNarrationPhrase(phrase, "instructor-voice", signal);
    expect(requestLectureOutput).toHaveBeenCalledExactlyOnceWith("voice", [phrase.text, "instructor-voice", { phrases: [phrase], expressive: true }], signal);
  });

  it("excludes empty edits when voicing a cue and marks the delivery that produced it", async () => {
    const { signal } = new AbortController();
    const cue = { id: "cue", text: phrase.text, phrases: [{ text: "" }, phrase], start: "0", end: "2" };
    const audio = await synthesizeCue(cue, "instructor-voice", signal, { mode: "neutral" });
    expect(requestLectureOutput).toHaveBeenCalledExactlyOnceWith("voice", [phrase.text, "instructor-voice", { phrases: [phrase], expressive: false }], signal);
    expect(audio.deliveryMode).toBe("neutral");
  });

  it("rejects stale preview audio after cancellation during media decoding", async () => {
    const controller = new AbortController();
    const pending = Promise.withResolvers<{ blob: Blob; name: string; duration: number }>();
    vi.mocked(audioFromBase64).mockReturnValueOnce(pending.promise);
    const preview = previewNarrationPhrase(phrase, "instructor-voice", controller.signal);
    await vi.waitFor(() => expect(audioFromBase64).toHaveBeenCalled());
    controller.abort();
    pending.resolve({ blob: new Blob(["stale"]), name: "Voice", duration: 1 });
    await expect(preview).rejects.toHaveProperty("name", "AbortError");
  });
});
