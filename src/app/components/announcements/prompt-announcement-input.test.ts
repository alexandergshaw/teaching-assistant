import { describe, expect, it, vi } from "vitest";
import { announcementExampleText, readAnnouncementExample, standaloneAnnouncementRequest } from "./prompt-announcement-input";
import { EMPTY_ANNOUNCEMENT_OUTLINE } from "@/lib/announcement-outline-types";

describe("standalone prompt announcement input", () => {
  it("builds a course-independent request with the existing prompt contract", () => {
    const request = standaloneAnnouncementRequest("Tell students office hours moved to Thursday.", "", "");
    expect(request).toMatchObject({ promptText: "Tell students office hours moved to Thursday.", courseLabel: "", provider: "gemini", resolvedTemplate: { kind: "none" } });
    expect(request.outline).toBe(EMPTY_ANNOUNCEMENT_OUTLINE); expect(request).not.toHaveProperty("courseId"); expect(request).not.toHaveProperty("exemplarText");
  });
  it("threads the uploaded example separately from the authoritative new prompt facts", () => {
    const example = "Hello class,\n\nPlease complete the old project by April 1.\n\nThank you.";
    const request = standaloneAnnouncementRequest("Announce the new project due June 10.", "  CIS376  ", example);
    expect(request.exemplarText).toBe(example); expect(request.courseLabel).toBe("CIS376"); expect(request.promptText).not.toContain("April 1");
    expect(request.resolvedTemplate).toEqual({ kind: "pasted" }); expect(request.outline).not.toBe(EMPTY_ANNOUNCEMENT_OUTLINE);
  });
  it("reads Markdown and text locally through shared admission and preserves their content", async () => {
    for (const name of ["example.md", "EXAMPLE.TXT"]) {
      const file = new File(["# Weekly note\n\nNew instructions."], name, { type: "text/plain" });
      expect(await readAnnouncementExample(file)).toBe("# Weekly note\n\nNew instructions.");
    }
  });
  it("rejects oversized, unreadable and unsupported examples without silently truncating", async () => {
    expect(() => announcementExampleText("x".repeat(16001))).toThrow(/Nothing was truncated/);
    expect(() => announcementExampleText(" ")).toThrow(/no readable text/);
    expect(() => announcementExampleText("text\u0000binary")).toThrow(/readable text/);
    const read = vi.fn(async () => "should not be read");
    await expect(readAnnouncementExample({ name: "example.pdf", size: 100, text: read } as unknown as File)).rejects.toThrow(/TXT, MD, or DOCX/);
    await expect(readAnnouncementExample({ name: "example.md", size: 3 * 1024 * 1024, text: read } as unknown as File)).rejects.toThrow(/2.5 MB/);
    expect(read).not.toHaveBeenCalled();
  });
  it("keeps the existing prompt bound and refuses a blank brief", () => {
    expect(() => standaloneAnnouncementRequest(" ", "", "")).toThrow(/Describe/);
    expect(() => standaloneAnnouncementRequest("x".repeat(4001), "", "")).toThrow(/4,000/);
  });
});
