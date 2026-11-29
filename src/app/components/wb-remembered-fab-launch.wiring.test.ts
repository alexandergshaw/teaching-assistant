import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// CRLF-safe line-comment removal (the end-of-line form is CRLF-blind).
function withoutLineComments(text: string): string {
  return text.replace(/\/\/[^\n\r]*/g, "");
}

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("W-B-3: AiChatFab handler lands on the remembered sub-view", () => {
  const src = read("src/app/components/AiChatFab.tsx");
  const start = src.indexOf("const handleOpenRecordingTools");
  const end = src.indexOf("}, []);", start);

  it("both slice anchors resolve", () => {
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
  });

  it("no longer forces record, sends the remembered sentinel", () => {
    const slice = withoutLineComments(src.slice(start, end));
    expect(slice).not.toMatch(/navigateToRecordingTool\("record"\)/);
    expect(slice).toMatch(/navigateToRecordingTool\("remembered"\)/);
  });
});

describe("W-B-4: the page resolves the sentinel through account navigation", () => {
  const src = read("src/app/page.tsx");
  const start = src.indexOf("const handler = (e: Event) => {");
  const end = src.indexOf("window.addEventListener(RECORDING_LAUNCH_EVENT, handler);", start);

  it("both slice anchors resolve", () => {
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
  });

  it("handles the sentinel separately from explicit Recording launches", () => {
    const slice = withoutLineComments(src.slice(start, end));
    expect(slice).toMatch(/if \(isRecView\(detail\.view\)\) setRecordingView\(detail\.view\);/);
    expect(slice).toMatch(/if \(detail\.view === "remembered"\) restoreRememberedRecordingView\(\);/);
    expect(slice).not.toMatch(/setRecordingView\("record"\)/);
  });
});
