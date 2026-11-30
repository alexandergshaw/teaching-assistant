import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { HISTORY_OUTPUTS, historyDuration, historyVersions } from "./recording-history-presentation";
import type { RecordingHistoryFile, RecordingHistoryKind } from "./recording-history-store";

const file = (id: string, version: number, kind: RecordingHistoryKind = "captions", variant = "vtt"): RecordingHistoryFile => ({
  id, recordingId: "parent", kind, variant, version, label: variant, fileName: `${id}.${variant}`,
  createdAt: "2026-11-29T12:00:00Z", prompt: "", previousId: null,
});

describe("recording history presentation", () => {
  it("keeps the latest actual file of each kind/variant and preserves immutable earlier files", () => {
    const files = Object.freeze([file("vtt-old", 1), file("video", 1, "captions", "mp4"), file("vtt-new", 2), file("audio", 3, "narration", "wav")]);
    const input = [...files];
    expect(historyVersions(input, false).map((value) => value.id)).toEqual(["audio", "vtt-new", "video"]);
    expect(historyVersions(input, true).map((value) => value.id)).toEqual(["audio", "vtt-new", "video", "vtt-old"]);
    expect(input).toEqual(files);
  });
  it("handles zero, unknown and long durations without inventing a valid duration", () => {
    expect(historyDuration(0)).toBe("0:00");
    expect(historyDuration(125.7)).toBe("2:06");
    expect(historyDuration(3600)).toBe("60:00");
    for (const value of [NaN, Infinity, -1]) expect(historyDuration(value)).toBe("Duration unavailable");
  });
  it("offers every nonempty subset of the four supported generators", () => {
    const kinds = HISTORY_OUTPUTS.map((value) => value.kind);
    expect(new Set(kinds).size).toBe(4);
    const selections = Array.from({ length: 15 }, (_, mask) => kinds.filter((_, bit) => ((mask + 1) & (1 << bit)) !== 0));
    expect(new Set(selections.map((value) => value.join(","))).size).toBe(15);
    expect(selections.every((value) => value.length > 0)).toBe(true);
  });
});

const read = (file: string) => readFileSync(resolve(process.cwd(), "src/app/components/lecture-videos", file), "utf8");
const table = read("RecordingHistoryTable.tsx");
const dialog = read("RecordingHistoryDialog.tsx");
describe("history interaction wiring", () => {
  it("uses metadata listing and separately requested child files without eager media loads", () => {
    expect(table).toContain("store.list({ query: search, sort, ascending, page, pageSize })");
    expect(table).toContain("store.children(recordingId)");
    expect(table).not.toContain("store.loadPart(");
    expect(table).toContain("if (!current || !result) return");
    expect(table).toContain("childRequests.current.get(recordingId) === request");
  });
  it("preserves native table/sort/disclosure controls and exposes versions", () => {
    expect(table).toContain('<Table size="small" role="table"');
    expect(table.match(/TableSortLabel component="button" type="button"/g)).toHaveLength(2);
    expect(table).toContain('aria-sort={sort === "name"');
    expect(table).toContain('aria-expanded={expanded.has(row.id)}');
    expect(table).toContain('aria-label={`Generated files for ${row.title}`}');
    expect(table).toContain("Earlier versions (${olderCount})");
    // MUI numeric width:1 means100%, overflowing an indented absolute header.
    expect(table).toContain('position: "absolute", width: "1px", height: "1px"');
  });
  it("keeps output families independent and previous files intact on errors", () => {
    expect(table).toContain("Promise.allSettled(kinds.map");
    expect(table).toContain("controllers.current.has(row.id)");
    expect(table).toContain("controller.signal");
    expect(table).toContain("Completed files remain available");
    expect(table).not.toMatch(/delete\s+(?:files|file)\[/);
    expect(table).toContain("await loadChildren(row.id)");
  });
  it("identifies the exact previous file and instructions and restores focus", () => {
    expect(dialog).toContain('label="Instructions for this version"');
    expect(dialog).toContain("Previous instructions");
    expect(dialog).toContain("Reuse previous instructions");
    expect(dialog).toContain("editor.file.fileName");
    expect(table).toContain("value.prompt, editor.file");
    expect(dialog).toContain("<ModalShell label={label}");
    expect(dialog).toContain("if (!busy) onClose()");
    expect(table).toContain("restoreFocusRef={openButton} fallbackFocusRefs={[returnDisclosure]}");
    expect(table).not.toContain("requestAnimationFrame(");
  });
});


describe("independent history failure feedback", () => {
  it("does not clear a sibling generation failure when previewing or downloading a ready file", () => {
    const action = table.slice(table.indexOf("  const simpleAction ="), table.indexOf("  const generate ="));
    const isolated = (source: string) => source.includes("setActionErrors") && !source.includes("setRowErrors");
    expect(isolated(action)).toBe(true);
    expect(isolated(action.replaceAll("setActionErrors", "setRowErrors"))).toBe(false);
    expect(table).toContain('{rowErrors[row.id] && <Alert severity="error">{rowErrors[row.id]}</Alert>}');
    expect(table).toContain('{actionErrors[row.id] && <Alert severity="error">{actionErrors[row.id]}</Alert>}');
  });
});
