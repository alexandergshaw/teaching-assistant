import { expect, it } from "vitest";
import { applyDiagramSpans, diagramPassages } from "./recording-diagram-spans";
import { completeRecordingSlides, recordingTeachingIssue } from "./recording-teaching-quality";
import type { ProcessGraphic } from "../slide-graphics";

const bad: ProcessGraphic = { kind: "process", steps: ["invent alpha", "invent beta", "invent gamma"].map((label) => ({ label })) };
const check = { title: "Check your understanding", bullets: ["Which input changes the decision? Explain your answer."] };

it.each<[string, string, string[]]>([
  ["Decision policy", "First filter infeasible routes, then rank feasible routes, finally explain the recommendation.", ["filter infeasible routes", "rank feasible routes", "explain the recommendation"]],
  ["Music production", "First isolate the vocal; next attenuate the hum; finally blend the tracks.", ["isolate the vocal", "attenuate the hum", "blend the tracks"]],
  ["Textile restoration", "First examine the seam, then reinforce the edge, afterwards stitch the patch.", ["examine the seam", "reinforce the edge", "stitch the patch"]],
])("recovers explicit ordered subclauses for %s and discards an unrelated rejected proposal", (title, quote, labels) => {
  const teaching = { conceptual: true, requiredFiles: [], optionalActivities: [], evidence: [{ quote, frame: 0 }] };
  const draft = [{ title: "Setup", bullets: ["Background context."], graphic: bad }, { title: "Worked example: " + title, bullets: [quote], graphic: bad }, check];
  const completed = completeRecordingSlides(draft, teaching, [], { transcript: quote, frames: 0 })!;
  expect(completed[0].graphic).toBeUndefined();
  expect(completed[1].graphic?.steps.map(({ label }) => label)).toEqual(labels);
  expect(recordingTeachingIssue(teaching, completed, quote, 0, [], true)).toBeUndefined();
});

it("binds ranged stages to one teaching passage, keeps its exact explanation, and rejects out-of-order or unsafe ranges", () => {
  const slides = [{ title: "Worked example: pottery restoration", bullets: ["A cracked pot needs restoration."] }, check];
  const quote = "The potter inspects the crack before she stabilizes the pottery and then she joins the pieces.";
  const groups = diagramPassages(slides, [{ quote, frame: 4 }, { quote: "Upload the pottery photographs to the submission folder.", frame: 6 }]);
  expect(groups).toHaveLength(2);
  const pick = { group: 2, steps: [{ line: 1, first: 3, last: 5 }, { line: 1, first: 8, last: 10 }, { line: 1, first: 14, last: 16 }] };
  const result = applyDiagramSpans(slides, groups, pick)!;
  expect(result[0].graphic?.steps).toEqual(["inspects the crack", "stabilizes the pottery", "joins the pieces"].map((label) => ({ label })));
  expect(result[0].bullets).toEqual([...slides[0].bullets, quote]);
  expect(result[0].graphicSources?.map((span) => [span.frame, span.quote.slice(span.start, span.end)])).toEqual([
    [4, "inspects the crack"], [4, "stabilizes the pottery"], [4, "joins the pieces"],
  ]);
  expect(applyDiagramSpans(slides, groups, { ...pick, steps: pick.steps.toReversed() })).toBeUndefined();
  expect(applyDiagramSpans(slides, groups, { ...pick, steps: pick.steps.toReversed(), alternatives: [pick] })).toEqual(result);
  expect(applyDiagramSpans(slides, groups, { ...pick, steps: [...pick.steps.slice(0, 2), { line: 1, first: 999, last: 999 }] })).toBeUndefined();
  const negativeSlides = [{ title: "Worked example", bullets: ["Do not select the damaged pot.", "Repair the crack.", "Test the seal."] }];
  expect(applyDiagramSpans(negativeSlides, diagramPassages(negativeSlides, []), { group: 1, steps: [
    { line: 1, first: 3, last: 6 }, { line: 2, first: 1, last: 3 }, { line: 3, first: 1, last: 3 },
  ] })).toBeUndefined();
});
