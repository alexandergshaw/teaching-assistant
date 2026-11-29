import { afterEach, describe, expect, it, vi } from "vitest";
import { lectureAnnouncementDownload, requestLectureFileDownload } from "./lecture-output-downloads";
import { emptyProject, type LecturePart } from "./lectureProject";
vi.mock("@/app/actions/lecture-recording-announcement", () => ({ readLectureAnnouncementEvidenceAction: vi.fn(), draftLectureRecordingAnnouncementAction: vi.fn() }));
vi.mock("@/app/actions/media", () => ({ generateSlidesAction: vi.fn() }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const part: LecturePart = { id: "one", title: "Source", focus: "", source: new File(["source"], "source.mp4"), duration: 3, cues: [], audioMode: "source", watchUrl: "https://watch.example.org/one" };
describe("generated output downloads", () => {
  it("downloads the edited announcement as Markdown with real links from its saved recording scope", async () => {
    const project = { ...emptyProject(), announcementTitle: "Rize / Practice", announcementBody: "## What to do\n\n- **Explore** the concepts.\n- Read `notes.md`.",
      parts: [part, { ...part, id: "other", watchUrl: "https://watch.example.org/other" }], announcementPartIds: ["one"] };
    const file = lectureAnnouncementDownload(project)!;
    expect(file.fileName).toBe("Rize - Practice.md"); expect(file.blob.type).toBe("text/markdown;charset=utf-8");
    const text = await file.blob.text();
    expect(text).toContain(project.announcementBody); expect(text).toContain("Watch: Source — https://watch.example.org/one");
    expect(text).not.toContain("https://watch.example.org/other"); expect(text).not.toContain("[Add");
    expect(lectureAnnouncementDownload(emptyProject())).toBeUndefined();
  });
  it("requests a real blob download and releases its URL after the browser can consume it", () => {
    vi.useFakeTimers();
    const anchor = { href: "", download: "", hidden: false, click: vi.fn(), remove: vi.fn() };
    const append = vi.fn();
    vi.stubGlobal("document", { createElement: vi.fn(() => anchor), body: { append } });
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:generated");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const file = lectureAnnouncementDownload({ ...emptyProject(), announcementBody: "Instructions" })!;
    requestLectureFileDownload(file);
    expect(create).toHaveBeenCalledWith(file.blob); expect(anchor.download).toBe("announcement.md");
    expect(anchor.href).toBe("blob:generated"); expect(append).toHaveBeenCalledWith(anchor);
    expect(anchor.click).toHaveBeenCalledOnce(); expect(anchor.remove).toHaveBeenCalledOnce();
    expect(revoke).not.toHaveBeenCalled(); vi.advanceTimersByTime(30000);
    expect(revoke).toHaveBeenCalledWith("blob:generated");
  });
  it("renders the subject at the exemplar's heading level in the automatic Markdown download", async () => {
    const project = { ...emptyProject(), announcementTitle: "A new concept", announcementBody: "A friendly note.", announcementExemplar: { name: "style.md", text: "## A previous title\n\n### A previous section" } };
    const file = lectureAnnouncementDownload(project)!;
    expect(file.fileName).toBe("A new concept.md");
    expect(await file.blob.text()).toBe("## A new concept\n\nA friendly note.\n");
  });
});
