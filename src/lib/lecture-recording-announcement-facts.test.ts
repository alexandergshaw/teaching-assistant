import { describe, expect, it } from "vitest";
import { parseAnnouncementSourceFacts as readSourceFacts } from "./lecture-recording-announcement-facts";
import { assembleLectureAnnouncement, mergeAnnouncementWindows } from "./lecture-recording-announcement";

function parseAnnouncementSourceFacts(raw: Record<string, unknown>, input: Parameters<typeof readSourceFacts>[1], frameIds: number[]) {
  return readSourceFacts({ ...raw, participationScreens: raw.participationScreens ?? frameIds.map((frameId) => ({ frameId, status: "none" })), minimumScreens: raw.minimumScreens ?? frameIds.map((frameId) => ({ frameId, quotes: [] })) }, input, frameIds);
}
const input = { duration: 30, speech: "", notes: "", frames: [{ timeSec: 5.25, base64: "image" }, { timeSec: 19.75, base64: "image" }] };
describe("independent announcement source facts", () => {
  it.each(["18_scatter", "Tarjeta de vocabulario", "Scatter plot"])("excludes an ordinary page title classified as a rubric: %s", quote => {
    for (const rubricContext of [undefined, "+ Rubric", "Student View"]) {
      const result = parseAnnouncementSourceFacts({ facts: [{ kind: "rubric", quote, rubricContext, frameId: 1 }] }, input, [1]);
      expect(result.sections).toHaveLength(0);
    }
  });
  it("retains the brief visible modality from each screen readout even when the selected facts omit it", () => {
    const clip = { duration: 25, speech: "", notes: "", frames: [19.1, 19.8, 22.6].map((timeSec) => ({ timeSec, base64: "image" })) };
    const marker = "This extra credit opportunity gets you in the room where those opportunities are born.";
    const mode = "Then, find a virtual or in-person career fair to attend by using the strategies outlined after the video.";
    const result = parseAnnouncementSourceFacts({ facts: [{ kind: "participation", quote: marker, frameId: 1 }], participationScreens: [{ frameId: 1, status: "none" }, { frameId: 2, status: "visible", quote: mode }, { frameId: 3, status: "none" }], issues: [] }, clip, [1, 2, 3]);
    expect(result.issues).toEqual([]);
    expect(result.sections.find((section) => section.instructions.includes(mode))).toMatchObject({ kind: "optional", evidence: [{ source: "frame", quote: mode, timeSec: 19.8 }, { source: "frame", quote: marker, timeSec: 19.1 }] });
  });
  it("reports missing/unreadable or invalid screen readouts without inventing attendance alternatives", () => {
    const missing = readSourceFacts({ facts: [], issues: [] }, input, [1, 2]);
    expect(missing.sections).toEqual([]);
    expect(missing.issues.filter((issue) => issue.message.includes("attendance/eligibility"))).toHaveLength(2);
    expect(missing.issues.filter((issue) => issue.message.includes("required-minimum"))).toHaveLength(2);
    const invalid = readSourceFacts({ facts: [], participationScreens: [{ frameId: 1, status: "visible", quote: "Upload a photo." }, { frameId: 2, status: "unreadable" }, { frameId: 99, status: "visible", quote: "Attend virtually." }], issues: [] }, input, [1, 2]);
    expect(invalid.sections).toEqual([]);
    expect(invalid.issues.length).toBeGreaterThanOrEqual(3);
  });
  it("links only a closest preceding same-window activity marker and retains its actual captured timestamp", () => {
    const clip = { duration: 25, speech: "", notes: "", frames: [18.4, 19.1, 19.8].map((timeSec) => ({ timeSec, base64: "image" })) };
    const marker = "This extra credit opportunity gets you in the room where those opportunities are born.";
    const mode = "Then, find a virtual or in-person career fair to attend.";
    const facts = [{ kind: "participation", quote: marker, frameId: 1 }, { kind: "participation", quote: marker, frameId: 2 }, { kind: "participation", quote: mode, frameId: 3 }];
    const result = parseAnnouncementSourceFacts({ facts, issues: [] }, clip, [1, 2, 3]);
    const activity = result.sections.find((section) => section.instructions.includes(mode));
    expect(activity?.kind).toBe("optional");
    expect(activity?.evidence).toContainEqual({ source: "frame", quote: marker, timeSec: 19.1 });
    expect(parseAnnouncementSourceFacts({ facts, issues: [] }, clip, [3]).sections.find((section) => section.instructions.includes(mode))?.kind).toBe("context");
    const conflicting = [...facts, { kind: "participation", quote: "This activity is not optional", frameId: 2 }];
    expect(parseAnnouncementSourceFacts({ facts: conflicting, issues: [] }, clip, [1, 2, 3]).sections.find((section) => section.instructions.includes(mode))?.kind).toBe("context");
    expect(parseAnnouncementSourceFacts({ facts: [...facts.slice(0, 2), { kind: "participation", quote: "Attendance is required; choose virtual or in-person.", frameId: 3 }], issues: [] }, clip, [1, 2, 3]).sections.at(-1)?.kind).toBe("context");
    expect(parseAnnouncementSourceFacts({ facts: [{ kind: "participation", quote: "This extra credit opportunity is the end-of-semester survey.", frameId: 2 }, facts[2]], issues: [] }, clip, [1, 2, 3]).sections.find((section) => section.instructions.includes(mode))?.kind).toBe("context");
  });
  it("grounds optional attendance in validated same-frame activity context and filters participation debris", () => {
    const marker = "This extra credit opportunity gets you in the room where those opportunities are born.";
    const mode = "Then, find a virtual or in-person career fair to attend.";
    const parsed = parseAnnouncementSourceFacts({ facts: [{ kind: "participation", quote: marker, frameId: 1 }, { kind: "participation", quote: mode, frameId: 1 }, { kind: "participation", quote: "Student View", frameId: 1 }, { kind: "participation", quote: "Submit your public GitHub repository", frameId: 1 }], issues: [] }, input, [1]);
    const attendance = parsed.sections.find((section) => section.instructions.includes(mode));
    expect(attendance?.kind).toBe("optional");
    expect(attendance?.evidence.some((item) => item.quote === marker)).toBe(true);
    expect(parsed.sections.flatMap((section) => section.instructions)).not.toContain("Student View");
    for (const invalid of [
      { kind: "participation", quote: marker, frameId: 1, invented: true },
      { kind: "participation", quote: "This activity is not optional", frameId: 1 },
      { kind: "participation", quote: "Extra credit survey", frameId: 1 },
    ]) {
      const result = parseAnnouncementSourceFacts({ facts: [invalid, { kind: "participation", quote: mode, frameId: 1 }], issues: [] }, input, [1]);
      expect(result.sections.find((section) => section.instructions.includes(mode))?.kind).toBe("context");
    }
    const required = "Attendance is required; choose virtual or in-person.";
    const mixed = parseAnnouncementSourceFacts({ facts: [{ kind: "participation", quote: marker, frameId: 1 }, { kind: "participation", quote: mode, frameId: 1 }, { kind: "participation", quote: required, frameId: 1 }], issues: [] }, input, [1]);
    expect(mixed.sections.find((section) => section.instructions.includes(mode))?.title).toBe("Optional participation alternatives");
    expect(mergeAnnouncementWindows([mixed]).sections.find((section) => section.instructions.includes(required))?.kind).toBe("context");
  });
  it("retains a title-only rubric label and full qualified declarative sentence", () => {
    const quote = "Responses are anonymous, but do not include identifying details.";
    const parsed = parseAnnouncementSourceFacts({ facts: [{ kind: "rubric", quote: "Executive communication", rubricContext: "Grading criteria: 10 points possible", frameId: 1 }, { kind: "privacy", quote, frameId: 2 }], issues: [] }, input, [1, 2]);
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
      { kind: "rubric", quote: "Clear explanation", rubricContext: "Grading criteria: 10 points possible", frameId: 1 },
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
