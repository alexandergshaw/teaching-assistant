import { describe, expect, it } from "vitest";
import { narrationBookendTiming, readCanonicalRecordingNarration, readRecordingNarration, recordingNarrationReviewIssue, recordingNarrationSchema } from "./recording-narration-overview";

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
  it.each([
    [8, 8, 0, 12, 12],
    [10, 5, 6, 7, 6],
    [25, 12, 17, 18, 12],
    [65, 12, 57, 18, 12],
  ])("budgets the actual speaker windows at %i seconds", (duration, openingEnd, closingStart, openingWords, closingWords) => {
    expect(narrationBookendTiming(duration)).toEqual({ combined: duration <= 8, openingEnd, closingStart, openingWords, closingWords });
  });

  it("accepts valid speech at the exact 10s budget and rejects a single extra word without truncating", () => {
    const raw = {
      opening: { text: "Let's explore what happens after clicking points.", evidence },
      closing: { text: "Each click reveals one point label.", evidence: evidence.slice(1) },
      segments: [],
    };
    expect(readCanonicalRecordingNarration(raw, 10, 3, false)).toHaveProperty("segments", [
      { start: 0, end: 5, text: raw.opening.text }, { start: 6, end: 10, text: raw.closing.text },
    ]);
    const tooLong = { ...raw, closing: { ...raw.closing, text: "Each click reveals one more point label." } };
    expect(readCanonicalRecordingNarration(tooLong, 10, 3, false)).toHaveProperty("issue", expect.stringContaining("6"));
  });

  it("accepts a body cue exactly between reserved windows and rejects overlap on either side", () => {
    const raw = {
      opening: { text: "Let's explore the route options.", evidence },
      closing: { text: "The budget cap filters expensive routes.", evidence: evidence.slice(1) },
    };
    const read = (start: number, end: number) => readCanonicalRecordingNarration({
      ...raw, segments: [{ start, end, text: "Compare the highlighted route." }],
    }, 25, 3, false);
    expect(read(12, 17)).toHaveProperty("segments");
    expect(read(11.99, 17)).toHaveProperty("issue");
    expect(read(12, 17.01)).toHaveProperty("issue");
  });

  it.each([1, 2, 3, 5])("constrains Gemini's evidence to the %i attached images", (count) => {
    const { opening, closing } = recordingNarrationSchema(true, count).properties;
    for (const bookend of [opening, closing]) {
      const schema = bookend.properties.evidence;
      expect(schema.items.properties.frame).toMatchObject({ type: "integer", minimum: 1, maximum: count });
      expect(schema.maxItems).toBe(Math.min(3, count));
    }
    expect(opening.properties.evidence.minItems).toBe(Math.min(2, count));
    expect(closing.properties.evidence.minItems).toBe(1);
    const middle = Math.ceil(count / 2);
    const later = { type: "integer", minimum: count === 1 ? 1 : middle + 1, maximum: count };
    expect(opening.properties.evidence.prefixItems.map(entry => entry.properties.frame))
      .toEqual(count === 1 ? [later] : [{ type: "integer", minimum: 1, maximum: middle }, later]);
    expect(closing.properties.evidence.prefixItems.map(entry => entry.properties.frame)).toEqual([later]);
  });

  it("checks both sides of an odd-sized frame inventory even when the middle sample is cited", () => {
    const entries = (ids: number[]) => ids.map(frame => ({ frame, detail: "The route map shows the budget cap." }));
    const check = (openingIds: number[], closingIds: number[]) => readRecordingNarration({
      ...draft, opening: { ...opening, evidence: entries(openingIds) }, closing: { ...closing, evidence: entries(closingIds) },
    }, 24.847, 5, false);
    expect(check([3, 4], [5])).toHaveProperty("segments", draft.segments);
    expect(check([1, 3], [5])).toHaveProperty("issue");
    expect(check([4, 5], [5])).toHaveProperty("issue");
    expect(check([3, 4], [3])).toHaveProperty("issue");
  });

  it.each([
    [{ frame: 0, detail: "Costs increase" }],
    [{ frame: 4, detail: "Costs increase" }],
    [{ frame: 2.5, detail: "Costs increase" }],
    [{ frame: 1, detail: "Costs increase" }, { frame: 1, detail: "The route changes" }],
    [{ frame: 1, detail: "Costs increase" }, { frame: 3, detail: "the video" }],
    [{ frame: 1, detail: "x".repeat(181) }, { frame: 3, detail: "Costs increase" }],
  ].map(entries => [entries]))("rejects invalid provider evidence before accepting the script (%j)", (entries) => {
    expect(readRecordingNarration({ ...draft, opening: { ...opening, evidence: entries } }, 24.847, 3, false))
      .toHaveProperty("issue");
  });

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
    const correction = "Frame 5 shows route costs, not a fuel economy chart.";
    expect(recordingNarrationReviewIssue({ issues: ["opening_source"], correction })).toContain(correction);
    expect(recordingNarrationReviewIssue({ issues: [], correction })).toBeTruthy();
  });
});
