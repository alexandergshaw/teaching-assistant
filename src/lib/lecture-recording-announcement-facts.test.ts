import { describe, expect, it } from "vitest";
import { parseAnnouncementSourceFacts } from "./lecture-recording-announcement-facts";
import { assembleLectureAnnouncement, mergeAnnouncementWindows } from "./lecture-recording-announcement";

const input = { duration: 30, speech: "", notes: "", frames: [{ timeSec: 5.25, base64: "image" }, { timeSec: 19.75, base64: "image" }] };
describe("independent announcement source facts", () => {
  it("retains a title-only rubric label and full qualified declarative sentence", () => {
    const quote = "Responses are anonymous, but do not include identifying details.";
    const parsed = parseAnnouncementSourceFacts({ facts: [{ kind: "rubric", quote: "Executive communication", frameId: 1 }, { kind: "privacy", quote, frameId: 2 }], issues: [] }, input, [1, 2]);
    expect(parsed.issues).toEqual([]);
    const merged = mergeAnnouncementWindows([parsed]);
    expect(assembleLectureAnnouncement(merged.sections, false).message).toContain(quote);
    expect(assembleLectureAnnouncement(merged.sections, false).message).toContain("Executive communication");
    expect(merged.sections[1].evidence).toEqual([{ source: "frame", quote, timeSec: 19.75 }]);
  });
  it("rejects unscoped citations, inferred extra details and unsafe URLs independently", () => {
    const parsed = parseAnnouncementSourceFacts({ facts: [
      { kind: "privacy", quote: "Anonymous responses", frameId: 2 },
      { kind: "privacy", quote: "Anonymous responses", frameId: 1, instructions: ["Submit tomorrow."] },
      { kind: "participation", quote: "Open javascript:alert(1)", frameId: 1 },
      { kind: "invented", quote: "Submit tomorrow.", frameId: 1 },
      { kind: "rubric", quote: "Clear explanation", frameId: 1 },
    ], issues: [] }, input, [1]);
    expect(parsed.sections).toHaveLength(1);
    expect(parsed.sections[0].instructions).toEqual(["Clear explanation"]);
    expect(parsed.issues).toHaveLength(4);
    expect(parsed.issues.every((issue) => issue.timeSec === 5.25)).toBe(true);
  });
  it("reports invalid and excessive collections without substituting facts", () => {
    for (const facts of [undefined, {}, Array.from({ length: 33 }, () => ({ kind: "rubric", quote: "Criterion", frameId: 1 }))]) {
      expect(parseAnnouncementSourceFacts({ facts, issues: [] }, input, [1])).toMatchObject({ sections: [], issues: [expect.objectContaining({ message: expect.stringContaining("Invalid focused transcription"), timeSec: 5.25 })] });
    }
  });
});
