import { describe, expect, it } from "vitest";
import { DeckRequirementValidationError, deckRequirementIssue, readDeckRequirements, recordingTeachingIssue } from "./recording-teaching-quality";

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
    expect(check(slides.map((s) => ({ ...s, title: s.title.replace("Optional: ", "Not optional: ") })))).toMatch(/optional/);
    expect(check([...slides, { title: "Benefits", bullets: ["2x more leads"] }])).toMatch(/comparative benefit/);
  });
  it("requires a verbatim transcript quote when the model cites spoken evidence", () => {
    expect(recordingTeachingIssue({ ...facts, evidence: [{ quote: "Invisible speech", frame: 0 }] }, slides, "Something else.", 0)).toMatch(/matching original transcript/);
  });
});

describe("independent slide requirement inventory", () => {
  const items = [
    { kind: "alternative", markedQuote: "Present <anchor>online</anchor> or <anchor>on campus</anchor>", frame: 1, activity: "Showcase" },
    { kind: "submission", markedQuote: "Include <anchor>revision history</anchor>", frame: 2, activity: "" },
    { kind: "criterion", markedQuote: "Assess <anchor>system adaptability</anchor>", frame: 2, activity: "" },
  ];
  const inventory = readDeckRequirements({ items }, "", 2);
  const complete = [
    { title: "Optional: Showcase", bullets: ["Present online or on campus."] },
    { title: "Submission and rubric", bullets: ["Include revision history.", "Assess system adaptability."] },
  ];
  it("traces requirements to source and verifies their complete coverage in the actual slide text", () => {
    expect(inventory[0]).toEqual({ kind: "alternative", quote: "Present online or on campus", frame: 1, anchors: ["online", "on campus"], activity: "Showcase" });
    expect(deckRequirementIssue(inventory, complete)).toBeUndefined();
    expect(() => readDeckRequirements({ items: [{ ...items[1], markedQuote: "Include <anchor>revision history" }] }, "", 2)).toThrow(/traced.*item 1.*markedQuote/);
    const incomplete = [{ title: "Optional: Showcase", bullets: ["Present on campus."] }];
    const issue = deckRequirementIssue(inventory, incomplete);
    for (const missing of ["online", "revision history", "system adaptability"]) expect(issue).toContain(missing);
  });
  it("keeps optional activity alternatives grouped on the named optional slide", () => {
    expect(deckRequirementIssue(inventory, [
      { title: "Showcase", bullets: ["Present online or on campus."] },
      { title: "Optional: Unrelated activity", bullets: ["Present online or on campus."] }, complete[1],
    ])).toContain("Showcase");
    expect(deckRequirementIssue(inventory, [
      { title: "Optional: Showcase", bullets: ["Present online or on", "campus"] }, complete[1],
    ])).toContain("on campus");
  });
  it("checks the whole unmarked spoken quote and preserves punctuation in the slide anchors", () => {
    const item = { kind: "submission", markedQuote: "Submit <anchor>README.md</anchor> and <anchor>source/</anchor>.", frame: 0, activity: "" };
    const transcript = "Submit README.md and source/.";
    const [requirement] = readDeckRequirements({ items: [item] }, transcript, 0);
    expect(requirement).toMatchObject({ quote: transcript, anchors: ["README.md", "source/"] });
    expect(() => readDeckRequirements({ items: [{ ...item, markedQuote: item.markedQuote.replace(" and ", " or ") }] }, transcript, 0)).toThrow(/item 1.*original spoken transcript/);
    expect(() => readDeckRequirements({ items: [{ ...item, markedQuote: "<anchor>Submit <anchor>README.md</anchor></anchor>" }] }, transcript, 0)).toThrow(/item 1.*markedQuote/);
  });
  it("rejects dropped or misidentified repair items and retains rows that already passed", () => {
    let repair: unknown;
    try {
      readDeckRequirements({ items: [items[0], { ...items[1], frame: 20 }, { ...items[2], activity: null }] }, "", 2);
    } catch (error) { repair = error; }
    expect(repair).toBeInstanceOf(DeckRequirementValidationError);
    if (!(repair instanceof DeckRequirementValidationError)) throw new Error("Expected item-specific requirement errors");
    expect(repair.message).toMatch(/item 2.*Frame ID.*item 3.*activity/);
    expect(() => readDeckRequirements({ items: [] }, "", 2, repair)).toThrow(/every flagged item/);
    expect(() => readDeckRequirements({ items: [{ frame: 2, item: 3 }, { activity: "", item: 2 }] }, "", 2, repair)).toThrow(/identify item 2/);
    expect(() => readDeckRequirements({ items: [{ frame: 2, item: 2, activity: "Wrong activity" }, { activity: "", item: 3 }] }, "", 2, repair)).toThrow(/changed supported details in item 2/);
    expect(readDeckRequirements({ items: [{ frame: 2, item: 2 }, { activity: "", item: 3 }] }, "", 2, repair)).toEqual(inventory);
  });
  it("can repair a visual quote incorrectly cited as transcript on a silent recording", () => {
    let repair: unknown;
    try {
      readDeckRequirements({ items: [{ ...items[0], frame: 0 }] }, "", 2);
    } catch (error) { repair = error; }
    expect(repair).toBeInstanceOf(DeckRequirementValidationError);
    if (!(repair instanceof DeckRequirementValidationError)) throw new Error("Expected an invalid source citation");
    expect(repair.issues[0].invalidFields).toEqual(["frame"]);
    expect(readDeckRequirements({ items: [{ item: 1, frame: 1 }] }, "", 2, repair)).toEqual([inventory[0]]);
  });
});
