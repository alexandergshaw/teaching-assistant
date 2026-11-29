import { describe, expect, it } from "vitest";
import { lectureOutputInput, saveLectureOutputResult } from "./lecture-output-inputs";
import { emptyProject, keepCurrentLectureExports, type LecturePart } from "./lectureProject";
const part: LecturePart = { id: "selected", title: "Selected", focus: "", source: new File(["original"], "original.mp4"), duration: 8, cues: [], audioMode: "source", watchUrl: "" };
const upload = { ...part, id: "upload", title: "Upload", source: new File(["upload"], "upload.mp4") };
const output = new Blob(["output"], { type: "video/mp4" });
const project = { ...emptyProject(), selectedId: part.id, parts: [part, upload], outputInputIds: { narration: upload.id } };
describe("independent tile source ownership", () => {
  it("resolves per-tile IDs without duplicating persisted source blobs or changing another tile", () => {
    expect(lectureOutputInput(project, "narration")).toBe(upload);
    expect(lectureOutputInput(project, "captions")).toBe(part);
    expect(lectureOutputInput({ ...project, outputInputIds: { narration: "removed" } }, "narration")).toBe(part);
    expect(lectureOutputInput({ ...project, outputInputIds: {} }, "narration")).toBe(part);
  });
  it("stores generated output on its actual uploaded source while preserving selected video and metadata edits", () => {
    const current = { ...project, parts: [part, { ...upload, title: "Edited title", watchUrl: "https://watch.example.org" }] };
    const result = { ...upload, audioMode: "cues" as const, output };
    const saved = saveLectureOutputResult(current, "narration", upload, result);
    expect(saved.selectedId).toBe(part.id); expect(saved.parts[0]).toBe(part);
    expect(saved.parts[1]).toMatchObject({ title: "Edited title", watchUrl: "https://watch.example.org", audioMode: "cues", output });
    expect(saved.parts[1].source).toBe(upload.source);
  });
  it("rejects stale work if an input is reset, replaced, or edited during generation", () => {
    const result = { ...upload, output };
    expect(saveLectureOutputResult({ ...project, outputInputIds: {} }, "narration", upload, result)).toMatchObject({ parts: project.parts });
    const changed = { ...project, parts: [part, { ...upload, cues: [{ id: "new", start: "0", end: "1", text: "New script" }] }] };
    expect(saveLectureOutputResult(changed, "narration", upload, result)).toBe(changed);
    const captionProject = { ...project, outputInputIds: { captions: upload.id }, parts: [part, { ...upload, output }] };
    expect(saveLectureOutputResult(captionProject, "captions", upload, result)).toBe(captionProject);
  });
  it("retains a newly burned video atomically with its captions and still invalidates previous exports", () => {
    const old = { ...part, captionedOriginal: new Blob(["old"]) };
    const captions = { mode: "custom" as const, custom: [{ id: "c", start: "0", end: "1", text: "Visible event" }] };
    const generated = { ...old, captions, captionBasis: "screens" as const, captionedOriginal: output };
    expect(keepCurrentLectureExports(old, generated).captionedOriginal).toBe(output);
    expect(keepCurrentLectureExports(old, { ...old, captions }).captionedOriginal).toBeUndefined();
    expect(keepCurrentLectureExports(old, { ...generated, source: upload.source }).captionedOriginal).toBeUndefined();
  });
  it("retains newly rendered narration and its captions on the rendered variant atomically", () => {
    const old = { ...part, audioMode: "cues" as const, output, captionedNarrated: new Blob(["old captioned"]) };
    const captions = { mode: "custom" as const, custom: [{ id: "c", start: "0", end: "1", text: "Spoken words" }] };
    const captionedNarrated = new Blob(["new captions"]);
    expect(keepCurrentLectureExports(old, { ...old, captions, captionedNarrated }).captionedNarrated).toBe(captionedNarrated);
    expect(keepCurrentLectureExports(old, { ...old, captions }).captionedNarrated).toBeUndefined();
  });
});
