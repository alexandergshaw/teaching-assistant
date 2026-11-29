import { beforeEach, describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => ({ cookie: vi.fn(), getUser: vi.fn(), account: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: auth.cookie, createServiceClient: vi.fn() }));
vi.mock("@/lib/supabase/app-users", async (original) => ({
  ...await original<typeof import("@/lib/supabase/app-users")>(),
  getAppUser: auth.account, ensureAppUser: vi.fn(), ensureAppUserRowExists: vi.fn(),
}));
vi.mock("@/lib/llm", () => ({ callLlm: vi.fn() }));
import { callLlm } from "@/lib/llm";
import { generateVisualLectureCaptionsAction } from "./lecture-visual-captions";
const image = "/9j/" + "A".repeat(32);
const input = { duration: 10, frames: [{ timeSec: 0, base64: image }, { timeSec: 3, base64: image }, { timeSec: 8, base64: image }] };
const cue = { kind: "visual", frameId: 2, text: "The assignment checklist appears." };
const result = (value: unknown) => ({ ok: true as const, text: JSON.stringify(value), finishReason: "STOP" });
beforeEach(() => {
  vi.resetAllMocks();
  auth.getUser.mockResolvedValue({ data: { user: { id: "owner", email: "instructor@example.com" } }, error: null });
  auth.cookie.mockResolvedValue({ auth: { getUser: auth.getUser, mfa: {
    getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }),
  } } });
  auth.account.mockResolvedValue({ id: "owner", email: "instructor@example.com", displayName: null, role: "instructor", status: "active" });
  vi.mocked(callLlm).mockResolvedValueOnce(result({ cues: [cue] })).mockResolvedValueOnce(result({ accepted: true }));
});
describe("visual lecture caption action", () => {
  it("grounds intervals at actual sampled screens and audits them against the images", async () => {
    const response = await generateVisualLectureCaptionsAction(input);
    expect(response).toEqual({ drafts: [{ id: expect.any(String), start: "3", end: "8", text: cue.text }] });
    expect(callLlm).toHaveBeenCalledTimes(2);
    expect(vi.mocked(callLlm).mock.calls[1][0].contents[0].parts).toEqual(expect.arrayContaining([{ inlineData: { mimeType: "image/jpeg", data: image } }]));
    expect(vi.mocked(callLlm).mock.calls[0][0].systemInstruction).toContain("Never invent speech");
    expect(vi.mocked(callLlm).mock.calls[1][0].systemInstruction).toContain('Return JSON only: {"accepted":true}');
    expect(vi.mocked(callLlm).mock.calls[1][0].systemInstruction).not.toContain('"cues"');
  });
  it("keeps descriptions readable across duplicate dense samples until the next meaningful cue", async () => {
    const dense = { duration: 10, frames: Array.from({ length: 20 }, (_, index) => ({ timeSec: index / 2, base64: image })) };
    vi.mocked(callLlm).mockReset().mockResolvedValueOnce(result({ cues: [{ ...cue, frameId: 1 }, { ...cue, frameId: 9 }] })).mockResolvedValueOnce(result({ accepted: true }));
    expect(await generateVisualLectureCaptionsAction(dense)).toEqual({ drafts: [
      { id: expect.any(String), start: "0", end: "4", text: cue.text },
      { id: expect.any(String), start: "4", end: "9", text: cue.text },
    ] });
  });
  it("requires structured cues, corrects an invalid frame value, and audits the corrected content", async () => {
    const invalid = { cues: [{ ...cue, frameId: "2" }] };
    vi.mocked(callLlm).mockReset()
      .mockResolvedValueOnce(result(invalid))
      .mockResolvedValueOnce(result({ cues: [cue] }))
      .mockResolvedValueOnce(result({ accepted: true }));
    expect(await generateVisualLectureCaptionsAction(input)).toEqual({ drafts: [{ id: expect.any(String), start: "3", end: "8", text: cue.text }] });
    const [initial, repair, review] = vi.mocked(callLlm).mock.calls;
    expect(initial[0].generationConfig?.responseJsonSchema).toMatchObject({ required: ["cues"], properties: { cues: { maxItems: input.frames.length, items: { required: ["kind", "frameId", "text"], properties: { frameId: { type: "integer" } } } } } });
    expect(repair[0].generationConfig).toEqual(initial[0].generationConfig);
    expect(repair[0].contents[0].parts[0]).toEqual({ text: expect.stringContaining("exact ordered frame IDs") });
    expect(review[0].generationConfig?.responseJsonSchema).toMatchObject({ required: ["accepted"], properties: { accepted: { type: "boolean" } } });
    expect(review[0].contents[0].parts[0]).toEqual({ text: expect.stringContaining(JSON.stringify([cue])) });
    expect(new Set([initial, repair, review].map((call) => call[2]?.deadlineMs)).size).toBe(1);
  });
  it.each([
    [{ ...cue, frameId: 99 }], [{ ...cue, kind: "speech" }], [cue, cue], [{ ...cue, text: "x".repeat(501) }], [],
  ])("rejects invalid/unbound cue sets %#", async (...items) => {
    vi.mocked(callLlm).mockReset().mockResolvedValue(result({ cues: items }));
    expect(await generateVisualLectureCaptionsAction(input)).toHaveProperty("error");
  });
  it("rejects unsupported visible claims identified by audit", async () => {
    vi.mocked(callLlm).mockReset().mockResolvedValueOnce(result({ cues: [cue] })).mockResolvedValueOnce(result({ accepted: false }));
    expect(await generateVisualLectureCaptionsAction(input)).toHaveProperty("error", expect.stringContaining("verified"));
  });
  it("requires authorization and does not invoke a provider without it", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await generateVisualLectureCaptionsAction(input)).toEqual({ error: "Not authorized. Sign in with an approved account." });
    expect(callLlm).not.toHaveBeenCalled();
  });
  it("rejects unsorted/out-of-range frame evidence before dispatch", async () => {
    expect(await generateVisualLectureCaptionsAction({ ...input, frames: [...input.frames].reverse() })).toHaveProperty("error");
    expect(await generateVisualLectureCaptionsAction({ ...input, frames: [{ timeSec: 10, base64: image }] })).toHaveProperty("error");
    expect(callLlm).not.toHaveBeenCalled();
  });
  it("rejects incomplete provider responses without substituting generated text", async () => {
    vi.mocked(callLlm).mockReset().mockResolvedValue({ ...result({ cues: [cue] }), finishReason: "MAX_TOKENS" });
    expect(await generateVisualLectureCaptionsAction(input)).toHaveProperty("error");
  });
  it("checks the account before provider dispatch and before returning captions", async () => {
    vi.mocked(callLlm).mockImplementationOnce(async (_request, _provider, options) => {
      if (options && "beforeDispatch" in options) await options.beforeDispatch?.(new AbortController().signal);
      return result({ cues: [cue] });
    });
    auth.getUser.mockResolvedValueOnce({ data: { user: { id: "owner", email: "instructor@example.com" } }, error: null }).mockResolvedValue({ data: { user: { id: "other", email: "instructor@example.com" } }, error: null });
    expect(await generateVisualLectureCaptionsAction(input)).toHaveProperty("error", expect.stringContaining("account changed"));
  });
});
