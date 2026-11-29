import { describe, expect, it } from "vitest";
import { recordingTeachingIssue } from "./recording-teaching-quality";

const facts = {
  evidence: [{ quote: "Include README.md and requirements.txt", frame: 1 }, { quote: "Extra credit: career fair", frame: 2 }],
  requiredFiles: ["README.md", "requirements.txt"], optionalActivities: ["Career fair"], conceptual: true,
};
const slides = [
  { title: "Worked example: applying a budget", bullets: ["Rule out an option that exceeds the budget."] },
  { title: "Check your understanding", bullets: ["What changes if the budget rises? Reconsider the previously excluded option."] },
  { title: "Submission", bullets: ["Include README.md and requirements.txt."] },
  { title: "Optional: Career fair", bullets: ["Reflect on the experience."] },
];
const check = (entries = slides, source = facts) => recordingTeachingIssue(source, entries, "", 2);

describe("recording slide teaching review", () => {
  it("accepts an explanatory sequence with complete requirements and explicit optionality", () => {
    expect(check()).toBeUndefined();
  });
  it("rejects missing evidence, invented frame references, and a missing-content slide", () => {
    expect(check(slides, { ...facts, evidence: [] })).toMatch(/not enough usable/);
    expect(check(slides, { ...facts, evidence: [{ quote: "Not captured", frame: 3 }] })).toMatch(/valid supplied frame/);
    expect(check([{ title: "Missing Instructional Content", bullets: ["Upload another recording."] }])).toMatch(/not enough usable/);
  });
  it("checks the delivered slides for examples, completeness, optionality and unattributed comparisons", () => {
    expect(check(slides.slice(1))).toMatch(/worked example/);
    expect(check(slides.filter((s) => s.title !== "Submission"))).toMatch(/required file/);
    expect(check(slides.map((s) => ({ ...s, title: s.title.replace("Optional: ", "") })))).toMatch(/optional/);
    expect(check([...slides, { title: "Benefits", bullets: ["2x more leads"] }])).toMatch(/comparative benefit/);
  });
  it("requires a verbatim transcript quote when the model cites spoken evidence", () => {
    expect(recordingTeachingIssue({ ...facts, evidence: [{ quote: "Invisible speech", frame: 0 }] }, slides, "Original spoken transcript: Something else.", 0)).toMatch(/matching original transcript/);
  });
});
