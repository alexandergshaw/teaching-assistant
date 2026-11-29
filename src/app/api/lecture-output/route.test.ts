import { beforeEach, describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => ({ cookie: vi.fn(), user: vi.fn(), account: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: auth.cookie, createServiceClient: vi.fn() }));
vi.mock("@/lib/supabase/app-users", async (original) => ({ ...await original<typeof import("@/lib/supabase/app-users")>(), getAppUser: auth.account, ensureAppUser: vi.fn(), ensureAppUserRowExists: vi.fn() }));
vi.mock("@/app/actions/media", () => ({ generateSlidesAction: vi.fn(), generateVideoNarrationAction: vi.fn() }));
vi.mock("@/app/actions/media-voice", () => ({ synthesizeNarrationAction: vi.fn() }));
vi.mock("@/app/actions/lecture-visual-captions", () => ({ generateVisualLectureCaptionsAction: vi.fn() }));
vi.mock("@/app/actions/lecture-recording-announcement", () => ({ readLectureAnnouncementEvidenceAction: vi.fn(), draftLectureRecordingAnnouncementAction: vi.fn() }));
import { generateSlidesAction, generateVideoNarrationAction } from "@/app/actions/media";
import { synthesizeNarrationAction } from "@/app/actions/media-voice";
import { generateVisualLectureCaptionsAction } from "@/app/actions/lecture-visual-captions";
import { readLectureAnnouncementEvidenceAction, draftLectureRecordingAnnouncementAction } from "@/app/actions/lecture-recording-announcement";
import { POST } from "./route";
const request = (operation: string, args: unknown[], headers: Record<string, string> = {}) => new Request("https://app.test/api/lecture-output", { method: "POST", headers: { "content-type": "application/json", origin: "https://app.test", ...headers }, body: JSON.stringify({ operation, args }) });
beforeEach(() => {
  vi.resetAllMocks();
  auth.user.mockResolvedValue({ data: { user: { id: "owner", email: "instructor@example.com" } }, error: null });
  auth.cookie.mockResolvedValue({ auth: { getUser: auth.user, mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }) } } });
  auth.account.mockResolvedValue({ id: "owner", email: "instructor@example.com", displayName: null, role: "instructor", status: "active" });
  for (const action of [generateSlidesAction, generateVideoNarrationAction, synthesizeNarrationAction, generateVisualLectureCaptionsAction, readLectureAnnouncementEvidenceAction, draftLectureRecordingAnnouncementAction]) vi.mocked(action).mockResolvedValue({ error: "Existing validation" });
});
describe("recording output JSON route", () => {
  it("forwards only allowed operations to existing authenticated actions with fixed providers", async () => {
    const inputs = [{ duration: 5, frames: [] }];
    for (const operation of ["visual", "evidence", "announcement"]) expect((await POST(request(operation, inputs))).status).toBe(200);
    await POST(request("narration", [[], 5, "Context"]));
    await POST(request("voice", ["Words", null]));
    await POST(request("slides", ["Context", { frames: [] }]));
    expect(generateVisualLectureCaptionsAction).toHaveBeenCalledWith(inputs[0]);
    expect(readLectureAnnouncementEvidenceAction).toHaveBeenCalledWith(inputs[0]);
    expect(draftLectureRecordingAnnouncementAction).toHaveBeenCalledWith(inputs[0]);
    expect(generateVideoNarrationAction).toHaveBeenCalledWith([], 5, "Context", "gemini", "general");
    expect(synthesizeNarrationAction).toHaveBeenCalledWith("Words", undefined);
    expect(generateSlidesAction).toHaveBeenCalledWith("Context", "gemini", { frames: [] });
  });
  it("denies unauthenticated requests before any action dispatch", async () => {
    auth.user.mockResolvedValue({ data: { user: null }, error: null });
    expect((await POST(request("voice", ["Words"]))).status).toBe(401);
    expect(synthesizeNarrationAction).not.toHaveBeenCalled();
  });
  it("dispatches only bounded delivery settings and phrase text matching the spoken script", async () => {
    const delivery = { mode: "custom", guidance: "Speak warmly" };
    const options = { phrases: [{ text: "Words", direction: "pause" }], expressive: true };
    expect((await POST(request("narration", [[], 5, "Context", delivery]))).status).toBe(200);
    expect(generateVideoNarrationAction).toHaveBeenCalledWith([], 5, "Context", "gemini", "general", delivery);
    expect((await POST(request("voice", ["Words", "chosen", options]))).status).toBe(200);
    expect(synthesizeNarrationAction).toHaveBeenCalledWith("Words", "chosen", options, expect.any(AbortSignal));
    expect((await POST(request("voice", ["Different", "chosen", options]))).status).toBe(400);
    expect((await POST(request("narration", [[], 5, "Context", { ...delivery, guidance: "x".repeat(1001) }]))).status).toBe(400);
    expect(synthesizeNarrationAction).toHaveBeenCalledTimes(1);
    expect(generateVideoNarrationAction).toHaveBeenCalledTimes(1);
  });
  it("denies cross-origin and unsupported operation/argument requests", async () => {
    expect((await POST(request("voice", ["Words"], { origin: "https://other.test" }))).status).toBe(403);
    for (const operation of ["__proto__", "constructor", "unknown"]) expect((await POST(request(operation, []))).status).toBe(400);
    expect((await POST(request("voice", ["x".repeat(4001)]))).status).toBe(400);
    expect(synthesizeNarrationAction).not.toHaveBeenCalled();
  });
  it("bounds the request stream even without trusted content-length", async () => {
    const response = await POST(request("voice", ["x".repeat(4 * 1024 * 1024)]));
    expect(response.status).toBe(400);
    expect(synthesizeNarrationAction).not.toHaveBeenCalled();
  });
  it("does not dispatch aborted work", async () => {
    const abort = new AbortController(); abort.abort();
    const response = await POST(new Request(request("voice", ["Words"]), { signal: abort.signal }));
    expect(response.status).not.toBe(200);
    expect(synthesizeNarrationAction).not.toHaveBeenCalled();
  });
});
