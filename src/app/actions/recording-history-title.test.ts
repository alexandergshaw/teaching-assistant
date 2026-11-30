import { beforeEach, describe, expect, it, vi } from "vitest";
import { titleRecordingAction } from "./recording-history-title";

import { callLlm } from "@/lib/llm";

const auth = vi.hoisted(() => ({ getUser: vi.fn(), account: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: auth.getUser, mfa: {
  getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }),
} } }) }));
vi.mock("@/lib/supabase/app-users", async (original) => ({
  ...await original<typeof import("@/lib/supabase/app-users")>(), getAppUser: auth.account,
}));
vi.mock("@/lib/llm", () => ({ callLlm: vi.fn() }));
beforeEach(() => {
  vi.resetAllMocks();
  auth.getUser.mockResolvedValue({ data: { user: { id: "teacher", email: "teacher@example.com" } }, error: null });
  auth.account.mockResolvedValue({ id: "teacher", email: "teacher@example.com", role: "instructor", status: "active" });
});

describe("recording titles", () => {
  it("requires a signed-in account before model dispatch", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(titleRecordingAction([], "A topic")).rejects.toThrow();
    expect(callLlm).not.toHaveBeenCalled();
  });
  it("does not spend a model call on absent or oversized evidence", async () => {
    expect(await titleRecordingAction([], " ")).toBe("");
    await expect(titleRecordingAction([], "x".repeat(2001))).rejects.toThrow("Invalid");
    expect(callLlm).not.toHaveBeenCalled();
  });
  it.each([["UNKNOWN", ""], ["two\nlines", ""], ['"Constraint-aware decisions"', "Constraint-aware decisions"]])("checks returned title %s", async (text, expected) => {
    vi.mocked(callLlm).mockResolvedValueOnce({ ok: true, text } as Awaited<ReturnType<typeof callLlm>>);
    expect(await titleRecordingAction([], "Decision constraints")).toBe(expected);
    expect(auth.getUser).toHaveBeenCalled();
    expect(callLlm).toHaveBeenCalledWith(expect.anything(), "gemini", expect.objectContaining({ deadlineMs: expect.any(Number) }));
  });
});
