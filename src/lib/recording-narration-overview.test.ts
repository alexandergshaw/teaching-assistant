import { describe, expect, it } from "vitest";
import { readRecordingNarration, recordingNarrationReviewIssue } from "./recording-narration-overview";

const evidence = [
  { frame: 1, detail: "The first comparison lists route prices." },
  { frame: 3, detail: "The final chart removes routes above the budget cap." },
];
const opening = { text: "Ever wondered how a budget cap changes your route choice?", topic: "budget cap", evidence };
const closing = { text: "Notice how the cap rules out fast routes before you compare times.", takeaway: "the cap rules out fast routes", evidence: evidence.slice(1) };
const draft = {
  opening,
  closing,
  segments: [{ start: 0, end: 8, text: opening.text }, { start: 17, end: 24.847, text: closing.text }],
};

describe("recording narration bookends", () => {
  it("checks actual spoken order, meaningful topics, and source sample IDs", () => {
    expect(readRecordingNarration(draft, 24.847, 3, false)).toHaveProperty("segments", draft.segments);
    expect(readRecordingNarration({ ...draft, opening: { ...opening, evidence: evidence.slice(0, 1) } }, 24.847, 3, false))
      .toHaveProperty("issue", expect.stringContaining("later source"));
    expect(readRecordingNarration({ ...draft, segments: [{ start: 0, end: 8, text: `First, open the table. ${opening.text}` }, draft.segments[1]] },
      24.847, 3, false)).toHaveProperty("issue", expect.stringContaining("Begin"));
  });

  it("rejects late introductions, early closers, and an overfull cue even with a short closer", () => {
    expect(readRecordingNarration({ ...draft, segments: [{ ...draft.segments[0], start: 5 }, draft.segments[1]] }, 24.847, 3, false))
      .toHaveProperty("issue", expect.stringContaining("near the start"));
    expect(readRecordingNarration({ ...draft, segments: [draft.segments[0], { ...draft.segments[1], start: 14 }] }, 24.847, 3, false))
      .toHaveProperty("issue", expect.stringContaining("near the end"));
    expect(readRecordingNarration({ ...draft, segments: [draft.segments[0], { ...draft.segments[1], text: `${"word ".repeat(120)}${closing.text}` }] },
      24.847, 3, false)).toHaveProperty("issue", expect.stringContaining("fit both bookends"));
  });

  it("allows natural wording in the supplied language without requiring English phrasing or spaces", () => {
    const start = "我们看看预算上限怎样改变路线选择。";
    const end = "先排除超支路线，再比较可行路线的时间。";
    const segments = [{ start: 0, end: 8, text: `${start}这两条路线的成本不同。` }, { start: 17, end: 24.847, text: end }];
    const result = readRecordingNarration({
      segments,
      opening: { text: start, topic: "预算上限", evidence },
      closing: { text: end, takeaway: "先排除超支路线", evidence: evidence.slice(1) },
    }, 24.847, 3, false);
    expect(result).toHaveProperty("segments", segments);
  });

  it("rejects generic commands as either bookend and only shares a sentence on short clips", () => {
    const first = "Review the final phase.";
    const last = "Submit promptly.";
    expect(readRecordingNarration({ ...draft, opening: { ...opening, text: first, topic: "final phase" },
      segments: [{ ...draft.segments[0], text: first }, draft.segments[1]] }, 24.847, 3, false))
      .toHaveProperty("issue", expect.stringContaining("whole-recording idea"));
    expect(readRecordingNarration({ ...draft, closing: { ...closing, text: last, takeaway: "Submit promptly" },
      segments: [draft.segments[0], { ...draft.segments[1], text: last }] }, 24.847, 3, false))
      .toHaveProperty("issue", expect.stringContaining("consolidates"));
    const text = "Parallax shifts apparent positions.";
    const combined = { opening: { text, topic: "Parallax", evidence }, closing: { ...closing, text, takeaway: "shifts apparent positions" } };
    expect(readRecordingNarration({ ...combined, segments: [{ start: 0, end: 5, text }] }, 5, 3, false)).toHaveProperty("segments");
    expect(readRecordingNarration({ ...combined, segments: [{ start: 0, end: 15, text }] }, 15, 3, false)).toHaveProperty("issue");
  });

  it("does not treat malformed or negative source reviews as approvals", () => {
    expect(recordingNarrationReviewIssue({ issues: [] })).toBeUndefined();
    expect(recordingNarrationReviewIssue({ issues: ["closing_source"] })).toContain("preserve optional");
    expect(recordingNarrationReviewIssue({ issues: ["nothing"] })).toMatch(/valid bookend assessment/);
  });
});
