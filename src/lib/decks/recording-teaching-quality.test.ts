import { describe, expect, it } from "vitest";
import { deckRequirementIssue, readDeckRequirements, recordingTeachingIssue } from "./recording-teaching-quality";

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

describe("independent slide requirement inventory", () => {
  const items = [
    { kind: "alternative", quote: "Present online or on campus", frame: 1, anchors: ["online", "on campus"], activity: "Showcase" },
    { kind: "submission", quote: "Include revision history", frame: 2, anchors: ["revision history"], activity: "" },
    { kind: "criterion", quote: "Assess system adaptability", frame: 2, anchors: ["system adaptability"], activity: "" },
  ];
  const inventory = readDeckRequirements({ items }, "", 2);
  const complete = [
    { title: "Optional: Showcase", bullets: ["Present online or on campus."] },
    { title: "Submission and rubric", bullets: ["Include revision history.", "Assess system adaptability."] },
  ];
  it("traces requirements to source and verifies their complete coverage in the actual slide text", () => {
    expect(deckRequirementIssue(inventory, complete)).toBeUndefined();
    expect(() => readDeckRequirements({ items: [{ ...items[1], anchors: ["unknown"] }] }, "", 2)).toThrow(/traced/);
    const incomplete = [{ title: "Optional: Showcase", bullets: ["Present on campus."] }];
    const issue = deckRequirementIssue(inventory, incomplete);
    for (const missing of ["online", "revision history", "system adaptability"]) expect(issue).toContain(missing);
  });
  it("keeps optional activity alternatives grouped on the named optional slide", () => {
    expect(deckRequirementIssue(inventory, [
      { title: "Showcase", bullets: ["Present online or on campus."] },
      { title: "Optional: Unrelated activity", bullets: ["Present online or on campus."] }, complete[1],
    ])).toContain("Showcase");
  });
});
