import { expect, it } from "vitest";
import { applyDiagramSpans, diagramPassages, recoverDiagramSpans } from "./recording-diagram-spans";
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

it.each<[string, string[]]>([
  ["The potter inspects the crack before she stabilizes the pottery and then she joins the pieces.", ["The potter inspects the crack", "she stabilizes the pottery", "she joins the pieces"]],
  ["Register: the technician connects the sensor to a channel and activates the collector. Wait: the channel keeps its configuration as readings arrive. Respond: the collector saves each reading to the active buffer.", ["Register", "Wait", "Respond"]],
  ["1. Switch the sensor off. 2. Replace the sensor seal. 3. Wait unless the housing is dry.", ["Switch the sensor off", "Replace the sensor seal", "Wait unless the housing is dry"]],
])("uses explicitly ordered quoted stages and keeps their full passage and exact offsets", (quote, expected) => {
  const slides = [{ title: "Worked example", bullets: ["The potter inspects each damaged item. The sensor collector is ready."] }, check];
  const teaching = { evidence: [{ quote, frame: 1 }], conceptual: true, optionalActivities: [], requiredFiles: [] };
  const groups = diagramPassages(slides, teaching.evidence);
  const selected = recoverDiagramSpans(slides, groups, (candidate) => !recordingTeachingIssue(teaching, candidate, "", 1, [], true));
  expect(selected?.[0].graphic?.steps.map(({ label }) => label)).toEqual(expected);
  expect(selected?.[0].graphicSources?.map((item) => [item.frame, item.quote.slice(item.start, item.end)])).toEqual(expected.map((label) => [1, label]));
  expect(selected?.[0].bullets).toContain(quote);
  expect(slides[0].bullets).not.toContain(quote);
});

it("requires a single verified process and retains conditions that limit its stages", () => {
  const slides = [{ title: "Worked example: camera setup", bullets: ["Mount the camera before taking a trial shot and then inspect the picture."] }, check];
  const scattered = ["Mount the camera to a suitable tripod.", "Take a trial shot with the camera.", "Inspect the picture taken by the camera."].map((quote, i) => ({ quote, frame: i + 1 }));
  expect(recoverDiagramSpans(slides, diagramPassages(slides, scattered), () => true)).toBeUndefined();
  const conditional = "Do not expose the camera before it is secured and then check the image.";
  expect(recoverDiagramSpans(slides, diagramPassages(slides, [{ quote: conditional, frame: 1 }]), () => true)).toBeUndefined();
  const labels = "Register: photograph each camera position and record its distance from the mark. Wait: leave it untouched unless the attachment is firmly fastened. Respond: tag the archived exposure alongside the position log.";
  expect(recoverDiagramSpans(slides, diagramPassages(slides, [{ quote: labels, frame: 1 }]), () => true)).toBeUndefined();
  const summary = "Price: the camera costs ten tokens. Distance: the lens is twenty centimeters away. Brand: the supplier makes two models.";
  expect(recoverDiagramSpans(slides, diagramPassages(slides, [{ quote: summary, frame: 1 }]), () => true)).toBeUndefined();
});
