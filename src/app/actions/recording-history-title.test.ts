import { afterEach, describe, expect, it, vi } from "vitest";
import { titleRecordingAction } from "./recording-history-title";
import { requireOwner } from "@/lib/supabase/auth";
import { callLlm } from "@/lib/llm";

vi.mock("@/lib/supabase/auth", () => ({ requireOwner: vi.fn(async () => ({ id: "teacher" })) }));
vi.mock("@/lib/llm", () => ({ callLlm: vi.fn() }));
afterEach(() => vi.clearAllMocks());

describe("recording titles", () => {
  it("does not spend a model call on absent or oversized evidence", async () => {
    expect(await titleRecordingAction([], " ")).toBe("");
    await expect(titleRecordingAction([], "x".repeat(2001))).rejects.toThrow("Invalid");
    expect(callLlm).not.toHaveBeenCalled();
  });
  it.each([["UNKNOWN", ""], ["two\nlines", ""], ['"Constraint-aware decisions"', "Constraint-aware decisions"]])("checks returned title %s", async (text, expected) => {
    vi.mocked(callLlm).mockResolvedValueOnce({ ok: true, text } as Awaited<ReturnType<typeof callLlm>>);
    expect(await titleRecordingAction([], "Decision constraints")).toBe(expected);
    expect(requireOwner).toHaveBeenCalled();
    expect(callLlm).toHaveBeenCalledWith(expect.anything(), "gemini", expect.objectContaining({ deadlineMs: expect.any(Number) }));
  });
});
