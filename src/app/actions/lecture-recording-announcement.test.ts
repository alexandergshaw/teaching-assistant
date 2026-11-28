import { beforeEach, describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => ({ cookie: vi.fn(), getUser: vi.fn(), account: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: auth.cookie, createServiceClient: vi.fn() }));
vi.mock("@/lib/supabase/app-users", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/supabase/app-users")>(),
  getAppUser: auth.account, ensureAppUser: vi.fn(), ensureAppUserRowExists: vi.fn(),
}));
vi.mock("@/lib/llm", () => ({ callLlm: vi.fn() }));
import { callLlm } from "@/lib/llm";
import { draftLectureRecordingAnnouncementAction, readLectureAnnouncementEvidenceAction } from "./lecture-recording-announcement";
import type { AnnouncementSection } from "@/lib/lecture-recording-announcement";

const section: AnnouncementSection = { id: "reflection", kind: "assignment", title: "Workshop reflection", instructions: ["Submit a 120-180-word reflection and photo."], anchors: ["120-180", "photo"], evidence: [{ source: "notes", quote: "Submit a 120-180-word reflection and photo." }] };
const input = { duration: 12, frames: [], speech: "", notes: section.evidence[0].quote };
const result = (body: unknown) => ({ ok: true as const, text: JSON.stringify(body), finishReason: "STOP" });

beforeEach(() => {
  vi.resetAllMocks();
  auth.getUser.mockResolvedValue({ data: { user: { id: "owner", email: "instructor@example.com" } }, error: null });
  auth.cookie.mockResolvedValue({ auth: { getUser: auth.getUser, mfa: {
    getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }),
  } } });
  auth.account.mockResolvedValue({ id: "owner", email: "instructor@example.com", displayName: null, role: "instructor", status: "active" });
});
describe("recording evidence actions", () => {
  it("extracts and audits concurrent focused windows with stable global frame IDs", async () => {
    const manifests: number[][] = [];
    vi.mocked(callLlm).mockImplementation(async (request) => {
      const metadata = request.contents[0].parts.find((part) => "text" in part && part.text.startsWith('{"speech":'));
      const frames = JSON.parse((metadata as { text: string }).text).capturedFrames as { frameId: number; timeSec: number }[];
      manifests.push(frames.map((frame) => frame.frameId));
      const title = `Topic ${String.fromCharCode(65 + Math.floor((frames[0].frameId - 1) / 8))}`;
      const instruction = "Upload the topic screenshot.";
      return result({ sections: [{ id: "topic", kind: "assignment", title, instructions: [instruction], anchors: ["screenshot"], evidence: [{ source: "frame", frameId: frames[0].frameId, quote: `${title}\n${instruction}` }] }], issues: [], coverage: frames.map((frame) => ({ frameId: frame.frameId, covered: true })) });
    });
    const response = await readLectureAnnouncementEvidenceAction({ duration: 30, speech: "", notes: "", frames: Array.from({ length: 24 }, (_, index) => ({ timeSec: index + 0.123, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" })) });
    expect(callLlm).toHaveBeenCalledTimes(6);
    expect(manifests.filter((ids) => ids[0] === 1)).toHaveLength(2);
    expect(manifests.filter((ids) => ids[0] === 9)).toHaveLength(2);
    expect(manifests.filter((ids) => ids[0] === 17)).toHaveLength(2);
    expect(manifests.every((ids) => ids.length === 8)).toBe(true);
    expect(response).toMatchObject({ sections: [expect.objectContaining({ title: "Topic A", evidence: [expect.objectContaining({ timeSec: 0.123 })] }), expect.objectContaining({ title: "Topic B", evidence: [expect.objectContaining({ timeSec: 8.123 })] }), expect.objectContaining({ title: "Topic C", evidence: [expect.objectContaining({ timeSec: 16.123 })] })], issues: [] });
  });
  it("rejects evidence that cites a global image not sent in its focused window", async () => {
    vi.mocked(callLlm).mockImplementation(async (request) => {
      const metadata = request.contents[0].parts.find((part) => "text" in part && part.text.startsWith('{"speech":'));
      const frames = JSON.parse((metadata as { text: string }).text).capturedFrames as { frameId: number }[];
      return result({ sections: [{ id: "topic", kind: "assignment", title: "Topic", instructions: ["Upload the screenshot."], anchors: ["screenshot"], evidence: [{ source: "frame", frameId: 9, quote: "Upload the screenshot." }] }], issues: [], coverage: frames.map((frame) => ({ frameId: frame.frameId, covered: true })) });
    });
    const response = await readLectureAnnouncementEvidenceAction({ duration: 30, speech: "", notes: "", frames: Array.from({ length: 16 }, (_, index) => ({ timeSec: index, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" })) });
    expect(response).toMatchObject({ sections: [expect.objectContaining({ evidence: [expect.objectContaining({ timeSec: 8 })] })], issues: expect.arrayContaining([expect.objectContaining({ timeSec: 0, message: expect.stringContaining("[citation]") })]) });
  });
  it("extracts then audits original sources via Gemini with a shared deadline", async () => {
    vi.mocked(callLlm).mockResolvedValueOnce(result({ sections: [section], issues: [] })).mockResolvedValueOnce(result({ sections: [section], issues: [], coverage: [] }));
    expect(await readLectureAnnouncementEvidenceAction(input)).toEqual({ sections: [section], issues: [] });
    expect(callLlm).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(callLlm).mock.calls;
    expect(calls.map((call) => call[1])).toEqual(["gemini", "gemini"]);
    expect(calls[0][2]).toMatchObject({ deadlineMs: (calls[1][2] as { deadlineMs: number }).deadlineMs });
    expect(JSON.stringify(calls[1][0])).toContain(input.notes);
    expect(JSON.stringify(calls[1][0])).toContain("ORIGINAL IMAGES");
  });

  it("does not substitute an unsupported draft when evidence JSON fails", async () => {
    vi.mocked(callLlm).mockResolvedValue({ ok: true, text: "not json" });
    expect(await readLectureAnnouncementEvidenceAction(input)).toHaveProperty("error");
  });
  it("returns actionable validation reasons when no source-native actions survive", async () => {
    const body = { sections: [{ ...section, evidence: [{ source: "notes", quote: "Unprovided quote" }] }], issues: [] };
    vi.mocked(callLlm).mockResolvedValue(result(body));
    const response = await readLectureAnnouncementEvidenceAction(input);
    expect(response).toHaveProperty("error", expect.stringContaining("[evidence]"));
    expect(response).toHaveProperty("error", expect.stringContaining("quote supplied source text"));
  });

  it("repairs malformed initial rows instead of rejecting them before the image audit", async () => {
    vi.mocked(callLlm).mockResolvedValueOnce(result({ sections: [{ ...section, anchors: ["not in evidence"] }], issues: [] })).mockResolvedValueOnce(result({ sections: [section], issues: [], coverage: [] }));
    expect(await readLectureAnnouncementEvidenceAction(input)).toMatchObject({ sections: [section], issues: [expect.objectContaining({ message: expect.stringContaining("[anchor]") })] });
    expect(callLlm).toHaveBeenCalledTimes(2);
  });

  it("retains original timestamped images in repair and reports unresolved screens", async () => {
    const frameInput = { ...input, frames: [{ timeSec: 4.125, base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" }] };
    vi.mocked(callLlm).mockResolvedValueOnce(result({ sections: [section], issues: [] })).mockResolvedValueOnce(result({ sections: [section], issues: [], coverage: [{ timeSec: 4.125, covered: false }] }));
    const response = await readLectureAnnouncementEvidenceAction(frameInput);
    expect(response).toMatchObject({ issues: [expect.objectContaining({ timeSec: 4.125 })] });
    const parts = vi.mocked(callLlm).mock.calls[1][0].contents[0].parts;
    expect(parts).toContainEqual({ inlineData: { mimeType: "image/png", data: frameInput.frames[0].base64 } });
    expect(parts).toContainEqual({ text: "Captured recording frame at 4.125 seconds:" });
  });

  it("authenticates before spending and rejects malformed frame input", async () => {
    auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    expect(await readLectureAnnouncementEvidenceAction(input)).toEqual({ error: "Not authorized. Sign in with an approved account." });
    expect(callLlm).not.toHaveBeenCalled();
    expect(await readLectureAnnouncementEvidenceAction({ ...input, frames: [{ timeSec: 99, base64: "bad" }] })).toHaveProperty("error");
    expect(callLlm).not.toHaveBeenCalled();
  });

  it("blocks a changed owner before returning a draft", async () => {
    auth.getUser.mockResolvedValueOnce({ data: { user: { id: "owner", email: "instructor@example.com" } }, error: null }).mockResolvedValueOnce({ data: { user: { id: "other", email: "other@example.com" } }, error: null });
    vi.mocked(callLlm).mockResolvedValue(result({ tone: "direct" }));
    expect(await draftLectureRecordingAnnouncementAction({ sections: [section] })).toHaveProperty("error");
  });

  it("executes the real guard and denies suspended accounts before model work", async () => {
    auth.account.mockResolvedValue({ id: "owner", email: "instructor@example.com", role: "instructor", status: "suspended" });
    expect(await readLectureAnnouncementEvidenceAction(input)).toEqual({ error: "Not authorized. Sign in with an approved account." });
    expect(await draftLectureRecordingAnnouncementAction({ sections: [section] })).toHaveProperty("error");
    expect(callLlm).not.toHaveBeenCalled();
  });

  it("cannot import facts from an exemplar or model style output", async () => {
    vi.mocked(callLlm).mockResolvedValue(result({ tone: "warm", message: "An unrelated forum and holiday https://unrelated.example" }));
    const draft = await draftLectureRecordingAnnouncementAction({ sections: [section], exemplar: "Use the forum by Friday; https://unrelated.example" });
    expect(draft).toHaveProperty("message", expect.stringContaining(section.instructions[0]));
    expect(JSON.stringify(draft)).not.toMatch(/Friday|unrelated|forum/);
  });
});
