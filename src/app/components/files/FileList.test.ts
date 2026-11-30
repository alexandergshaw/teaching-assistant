import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { RecordingFile } from "@/lib/recording-files";
import { FileList } from "./FileList";
import type { FileRowSharedProps } from "./FileRow";

vi.mock("../CoursePicker", () => ({ default: () => null }));

const noop = () => {};
const row: FileRowSharedProps = {
  selected: new Set(), confirmDelete: null, stripping: null, nameDrafts: {}, expandedPlay: null,
  playUrls: {}, previewLoadingId: "2", addTarget: null, courseUrl: "", courseName: "",
  moduleId: "", modules: [], modulesStatus: "idle", adding: false, addNote: null, activeInstitution: null,
  onSelectToggle: noop, onDelete: noop, onDownload: noop, onStripAudio: noop, onNameChange: noop,
  onSaveRename: noop, onPlayToggle: noop, onPreview: noop, onPreviewTrigger: noop,
  onAddTargetToggle: noop, onModuleSelect: noop, onAddToModule: noop, onAddToModuleCancel: noop,
  onSelectCourse: noop,
};

const files = Array.from({ length: 1500 }, (_, index): RecordingFile => ({
  id: String(index), name: `Example ${index}.txt`, kind: "file", mimeType: "text/plain",
  sizeBytes: 100, durationSec: null, storagePath: String(index), source: null, origin: null,
  workflowName: "Example workflow", workflowId: "one", workflowRunId: index < 1200 ? "run" : null,
  createdAt: "2026-01-01T00:00:00Z",
}));

describe("large file libraries", () => {
  it.each(["flat", "grouped"] as const)("bounds %s rows and shows the busy state on the requested file", (groupBy) => {
    const html = renderToStaticMarkup(React.createElement(FileList, {
      files, shown: files, groupBy, allShownSelected: false,
      onToggleSelectAll: noop, listRef: noop, fileRowProps: row,
    }));
    expect(html.match(/aria-label="Select Example /g)).toHaveLength(25);
    expect(html).toContain("Go to next page");
    expect(html.replaceAll(",", "").includes("of 1500")).toBe(true);
    expect(html.match(/role="progressbar"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Select Example 2.txt"');
    expect(html).not.toContain('aria-label="Select Example 25.txt"');
  });
});
