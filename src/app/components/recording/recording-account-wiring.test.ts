import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (name: string) => readFileSync(resolve(process.cwd(), "src/app/components", name), "utf8");

describe("active Recording sibling account persistence", () => {
  it.each([
    ["module-deck-capture/ModuleDeckCapturePanel.tsx", "moduledeck", "ModuleDeckCaptureSession"],
    ["recording/DiscussionRepliesPanel.tsx", "discussions", "DiscussionRepliesSession"],
  ])("hydrates and isolates %s before mounting session hooks", (path, namespace, session) => {
    const text = source(path);
    expect(text).toContain(`RecordingAccountBoundary namespace="${namespace}" legacyKeys={`);
    expect(text).toMatch(new RegExp(`<${session} active=\\{active\\} />\\s*</RecordingAccountBoundary>`));
    expect(text).toContain(`function ${session}(`);
  });

  it.each([
    "module-deck-capture/ModuleDeckCapturePanel.tsx",
    "recording/discussion-persisted-controls.ts",
    "recording/useReplyRows.ts",
    "recording/useDiscussionReplyFiltering.ts",
    "recording/useDiscussionKnowledgeContext.ts",
    "recording/useDiscussionReplies.ts",
  ])("binds every durable read/write in %s to the account adapter", (path) => {
    const text = source(path);
    expect(text).toContain("useRecordingAccountStorage()");
    expect(text).not.toMatch(/window\.localStorage|globalThis\.localStorage|indexedDB/);
    expect(text).not.toMatch(/import\s*\{[^}]*\b(?:readLocalStorage|writeLocalStorage)\b[^}]*\}\s*from\s*["']\.\/discussion-draft-loop["']/);
    if (/localStorage\.(?:getItem|setItem|removeItem)/.test(text)) {
      expect(text).toContain("const localStorage = useRecordingAccountStorage();");
    }
  });
});
