import { describe, expect, it, vi } from "vitest";
import { normalizeWorkflowUrl } from "@/lib/recorded-workflow-manager";
import { workflowSaveAttempt } from "./workflow-save-attempt";

describe("workflow URL save retry identity", () => {
  const input = () => ({ epoch: Symbol(), content: "reviewed recipe", file: null, sourceId: null });
  it("preserves the request ID for absent, null and empty normalized legacy URLs", () => {
    const createId = vi.fn(() => "id");
    const draft = input();
    const attempt = workflowSaveAttempt(undefined, draft, createId);
    for (const raw of [undefined, null, "", "  "]) {
      expect(workflowSaveAttempt(attempt, { ...draft, url: normalizeWorkflowUrl(raw) }, createId)).toBe(attempt);
    }
    expect(createId).toHaveBeenCalledTimes(1);
  });
  it("preserves a completed request on equivalent normalized URL retries", () => {
    const createId = vi.fn(() => "id");
    const draft = input();
    const attempt = workflowSaveAttempt(undefined, { ...draft, url: normalizeWorkflowUrl("https://EXAMPLE.edu:443") }, createId);
    attempt.complete = true;
    expect(workflowSaveAttempt(attempt, { ...draft, url: normalizeWorkflowUrl(" https://example.edu/ ") }, createId)).toBe(attempt);
    expect(createId).toHaveBeenCalledTimes(1);
  });
  it("uses a new request ID for an edited or cleared URL instead of replaying a completed save", () => {
    let id = 0;
    const createId = () => String(++id);
    const draft = input();
    const first = workflowSaveAttempt(undefined, { ...draft, url: "https://example.edu/one" }, createId);
    first.complete = true;
    const edited = workflowSaveAttempt(first, { ...draft, url: "https://example.edu/two" }, createId);
    const cleared = workflowSaveAttempt(first, { ...draft, url: null }, createId);
    expect(edited.id).not.toBe(first.id); expect(cleared.id).not.toBe(first.id);
    expect(edited.complete).toBe(false); expect(cleared.complete).toBe(false);
  });
  it("does not reuse the old account's URL save after a sign-in transition", () => {
    let id = 0;
    const createId = () => String(++id);
    const draft = { ...input(), url: "https://example.edu/" };
    const first = workflowSaveAttempt(undefined, draft, createId);
    expect(workflowSaveAttempt(first, { ...draft, epoch: Symbol() }, createId).id).not.toBe(first.id);
  });
});
