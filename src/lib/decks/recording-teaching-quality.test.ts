import { describe, expect, it } from "vitest";
import type { ProcessGraphic } from "../slide-graphics";
import { completeRecordingSlides, DeckRequirementValidationError, deckRequirementIssue, readDeckRequirements, recordingTeachingIssue } from "./recording-teaching-quality";
const showcaseScope = [{ activity: "Showcase", quote: "Showcase [Extra Credit]", frame: 1 }];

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
  it("treats a count axis as discrete while allowing a genuinely continuous pair", () => {
    const evidence = (quote: string) => ({ evidence: [{ quote, frame: 1 }], conceptual: false, requiredFiles: [], optionalActivities: [] });
    const deck = [{ title: "Interpret a scatterplot", bullets: ["Identify the relationship between two continuous variables."] }];
    expect(recordingTeachingIssue(evidence("Scatterplot: Distance (km) and Count"), deck, "", 1)).toMatch(/discrete/);
    expect(recordingTeachingIssue(evidence("Scatterplot: Time and temperature"), deck, "", 1)).toBeUndefined();
  });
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
  it("replaces reversed negations, duplicates and overlong stages with complete ordered slide text", () => {
    const bullets = ["Do not select the nearest candidate.", "Compare the remaining candidates.", "Choose the lowest cost unless the limit is exceeded."];
    const graphic = (labels: string[]): ProcessGraphic => ({ kind: "process", steps: labels.map((label) => ({ label })) });
    for (const labels of [
      ["select the nearest candidate", "Compare the remaining candidates", "Choose the lowest cost"],
      ["Compare", "Compare", "Select the impossible candidate"],
      [bullets.join(" "), "Invent measured outcomes", "Third", "Fourth", "Fifth"],
    ]) {
      const draft = [{ ...slides[0], bullets, graphic: graphic(labels) }, ...slides.slice(1)];
      const completed = completeRecordingSlides(draft, facts, [], { transcript: "", frames: 2 })!;
      expect(completed[0].graphic).toEqual(graphic(bullets.map((line) => line.slice(0, -1))));
      expect(completed[0].bullets).toEqual(bullets);
      expect(recordingTeachingIssue(facts, completed, "", 2, [], true)).toBeUndefined();
    }
  });
  it("retains cited labels and supported captions and removes unsupported captions", () => {
    const bullets = ["Observe, Compare and Decide."];
    const graphic: ProcessGraphic = { kind: "process", steps: [{ label: "Observe", caption: "unsupported benefit" }, { label: "Compare", caption: "Include README.md" }, { label: "Decide" }] };
    const draft = [{ ...slides[0], bullets, graphic }, ...slides.slice(1)];
    const completed = completeRecordingSlides(draft, facts, [], { transcript: "", frames: 2 })!;
    expect(completed[0].graphic?.steps).toEqual([{ label: "Observe" }, graphic.steps[1], graphic.steps[2]]);
    expect(recordingTeachingIssue(facts, completed, "", 2, [], true)).toBeUndefined();
  });
  it("removes writer's art directions and replaces paragraph copies with an evidenced starting point, mechanism and outcome", () => {
    const context = "Phase 2 transitions from calculating Pareto frontiers to creating an agent that filters and ranks solutions.";
    const mechanism = "The process involves applying business logic to find feasible solutions in constrained environments.";
    const artDirection = "Graphic: The development process for building an intelligent, recommendation-ready decision support agent.";
    const graphic: ProcessGraphic = { kind: "process", steps: [
      { label: "Phase 2 transitions from calculating Pareto frontiers", caption: "to creating an agent that filters and ranks solutions" },
      { label: "The process involves applying business logic to find", caption: "feasible solutions in constrained environments" }, { label: "Graphic" },
    ] };
    const draft = [{ title: "Conceptual framework: building a decision agent", bullets: [context, mechanism, artDirection], graphic }, ...slides];
    const result = completeRecordingSlides(draft, facts, [])!;
    expect(result[0].bullets).toEqual([context, mechanism]);
    expect(result[0].graphic?.steps).toEqual(["calculating Pareto frontiers", "applying business logic", "find feasible solutions in constrained environments"].map((label) => ({ label })));
    expect(recordingTeachingIssue(facts, result, "", 2, [], true)).toBeUndefined();
    expect(recordingTeachingIssue(facts, draft, "", 2, [], true)).toMatch(/production notes/);
    expect(recordingTeachingIssue(facts, [{ ...result[0], graphic }, ...slides], "", 2, [], true)).toMatch(/concise action/);
    const noContent = [{ title: "Worked example", bullets: ["[Insert diagram here]", "Graphic: Read, Compare and Decide."] }, slides[1]];
    expect(completeRecordingSlides(noContent, { conceptual: true }, [])?.some((slide) => slide.graphic)).toBe(false);
  });
  it("does not assemble unrelated administrative facts or use a falsely cited sequence from a different recording", () => {
    const teaching = { ...facts, requiredFiles: [], optionalActivities: [], evidence: [{ quote: "Plan sites → Compare sites → Select sites.", frame: 0 }] };
    const draft = [{ title: "Worked example: sites", bullets: ["Study the sites."] },
      { title: "Submission checklist", bullets: ["Review, Compare and Select."] },
      { title: "Check your understanding", bullets: ["Which is best?"] }];
    const completed = completeRecordingSlides(draft, teaching, [], { transcript: "Different speech.", frames: 0 })!;
    expect(completed.every((slide) => !slide.graphic)).toBe(true);
    expect(recordingTeachingIssue(teaching, completed, "Different speech.", 0, [], true)).toMatch(/matching original transcript/);
    const valid = { ...teaching, evidence: [{ quote: "Study the sites.", frame: 0 }] };
    expect(recordingTeachingIssue(valid, completed, "Study the sites.", 0, [], true)).toMatch(/editable process graphic/);
  });
});

describe("independent slide requirement inventory", () => {
  const items = [
    { kind: "alternative", markedQuote: "Present <anchor>online</anchor> or <anchor>on campus</anchor>", frame: 1, activity: "Showcase" },
    { kind: "submission", markedQuote: "Include <anchor>revision history</anchor>", frame: 2, activity: "" },
    { kind: "criterion", markedQuote: "Assess <anchor>system adaptability</anchor>", frame: 2, activity: "" },
  ];
  const inventory = readDeckRequirements({ items, optionalActivities: showcaseScope }, "", 2);
  const complete = [
    { title: "Optional: Showcase", bullets: ["Present online or on campus."] },
    { title: "Submission and rubric", bullets: ["Include revision history.", "Assess system adaptability."] },
  ];
  it("traces requirements to source and verifies their complete coverage in the actual slide text", () => {
    expect(inventory[0]).toEqual({ kind: "alternative", quote: "Present online or on campus", frame: 1, anchors: ["online", "on campus"], activity: "Showcase", optional: true });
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
      readDeckRequirements({ items: [items[0], { ...items[1], frame: 20 }, { ...items[2], activity: null }], optionalActivities: showcaseScope }, "", 2);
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
      readDeckRequirements({ items: [{ ...items[0], frame: 0 }], optionalActivities: showcaseScope }, "", 2);
    } catch (error) { repair = error; }
    expect(repair).toBeInstanceOf(DeckRequirementValidationError);
    if (!(repair instanceof DeckRequirementValidationError)) throw new Error("Expected an invalid source citation");
    expect(repair.issues[0].invalidFields).toEqual(["frame"]);
    expect(readDeckRequirements({ items: [{ item: 1, frame: 1 }] }, "", 2, repair)).toEqual([inventory[0]]);
  });
});

describe("recovery from checked recording quotes", () => {
  const requirements = readDeckRequirements({ items: [{ kind: "submission", frame: 1, activity: "", markedQuote: "Submit <anchor>data/</anchor> and <anchor>README.md</anchor>." }] }, "", 1);
  const teaching = { evidence: [{ quote: "Follow the project workflow", frame: 1 }], conceptual: false, optionalActivities: [], requiredFiles: ["data/", "README.md"] };
  const submission = [{ title: "Submission", bullets: ["Attach `data/` and README.md."] }];

  it("uses checked source quotes for exact filenames without requiring a second transcription", () => {
    expect(recordingTeachingIssue(teaching, submission, "", 1)).toContain("data/");
    expect(recordingTeachingIssue(teaching, submission, "", 1, requirements)).toBeUndefined();
    expect(recordingTeachingIssue({ ...teaching, evidence: [] }, submission, "", 1, requirements)).toContain("not enough usable");
  });

  it.each(["metadata/", "old/data/", "DATA/", "data/bogus.txt", "README.md.bak", "invented.zip"])("does not accept %s as the checked submission path", (path) => {
    const draft = [{ title: "Submission", bullets: [`Submit ${path}.`] }];
    expect(deckRequirementIssue(requirements, draft)).toBeDefined();
    const completed = completeRecordingSlides(draft, { ...teaching, requiredFiles: [] }, requirements);
    expect(completed?.[0].bullets).toContain("Submit data/ and README.md.");
    expect(recordingTeachingIssue({ ...teaching, requiredFiles: [] }, completed ?? [], "", 1, requirements)).toContain(path);
  });

  it("allows ordinary time and participation wording alongside the checked submission files", () => {
    const withDueDate = [{ title: "Submission", bullets: [
      "Attach data/ and README.md.",
      "Submit your confirmation screenshot by 11:59 p.m. Sunday.",
      "Submit a photo from your virtual/in-person career fair and/or résumé workshop.",
    ] }];
    expect(recordingTeachingIssue(teaching, withDueDate, "", 1, requirements)).toBeUndefined();
  });

  it("keeps both participation alternatives on one optional slide when wrapping a source quote", () => {
    const intro = "During the final project showcase, ".repeat(6);
    const item = { kind: "alternative", frame: 1, activity: "Showcase", markedQuote: `${intro}attend <anchor>by virtual conference</anchor> or <anchor>in person on campus</anchor>. See the instructor for event details.` };
    const alternatives = readDeckRequirements({ items: [item], optionalActivities: showcaseScope }, "", 1);
    const draft = [{ title: "Project overview", bullets: ["Review the event details."] }];
    const completed = completeRecordingSlides(draft, teaching, alternatives);
    expect(completed).toHaveLength(2);
    expect(completed?.[1].title).toBe("Optional: Showcase");
    expect(completed?.[1].bullets.join(" ")).toBe(alternatives[0].quote);
    expect(deckRequirementIssue(alternatives, completed ?? [])).toBeUndefined();
    expect(deckRequirementIssue(alternatives, [...(completed ?? []), { title: "Showcase is not optional", bullets: ["Attend in person on campus."] }])).toContain("Showcase is not optional");
    expect(completeRecordingSlides([{ title: "Showcase", bullets: ["Attend by virtual conference or in person on campus."] }], teaching, alternatives)).toEqual([
      { title: "Optional: Showcase", bullets: ["Attend by virtual conference or in person on campus."] },
    ]);
  });

  it("rejects oversized opaque text and adds checked reference pages after a full logical outline", () => {
    expect(completeRecordingSlides([{ title: "Workflow", bullets: ["x".repeat(241)] }], teaching, requirements)).toBeUndefined();
    const full = Array.from({ length: 12 }, (_, index) => ({ title: `Lesson ${index + 1}`, bullets: ["Preserve this material."] }));
    expect(completeRecordingSlides(full, teaching, requirements)).toEqual([...full, { title: "Submission checklist", bullets: ["Submit data/ and README.md."] }]);
    expect(deckRequirementIssue(requirements, full)).toContain("data/");
  });

  it("keeps qualified permissions, minimums and instructor visibility intact after a shortened draft", () => {
    const checked = readDeckRequirements({ optionalActivities: [{ activity: "Studio", quote: "Extra credit: Studio", frame: 1 }], items: [
      { kind: "alternative", frame: 1, activity: "Studio", markedQuote: "Only approved groups may attend <anchor>online</anchor> or <anchor>in person</anchor>." },
      { kind: "privacy", frame: 1, activity: "Studio", markedQuote: "The instructor can see only <anchor>completion</anchor>." },
      { kind: "threshold", frame: 1, activity: "", markedQuote: "Use at least <anchor>three observations</anchor>." },
    ] }, "", 1);
    const abbreviated = [{ title: "Optional: Studio", bullets: ["Attend online or in person.", "Record completion."] }];
    const missing = deckRequirementIssue(checked, abbreviated);
    for (const item of checked) expect(missing).toContain(item.quote);
    const completed = completeRecordingSlides(abbreviated, teaching, checked)!;
    expect(completed[0].bullets).toEqual(["Use at least three observations."]);
    expect(deckRequirementIssue(checked, completed)).toBeUndefined();
    expect(deckRequirementIssue(checked, [...completed, { title: "Requirements", bullets: ["Use exactly three observations."] }])).toMatch(/lower bound/);
  });

  it("keeps cited related bullets and practice answers together during physical pagination", () => {
    const checked = readDeckRequirements({ items: [
      { kind: "submission", frame: 1, activity: "", markedQuote: "Submit the <anchor>field map</anchor> and <anchor>sampling notes</anchor> together." },
    ] }, "", 1);
    const draft = [
      { title: "Submission", bullets: ["Read the guide.", "Draw the field map.", "Attach sampling notes.", "Keep a copy."] },
      { title: "Check your understanding", bullets: ["Which site would you sample?", "Choose the one with water access.", "Keep a log."] },
    ];
    const result = completeRecordingSlides(draft, teaching, checked)!;
    expect(result.map((slide) => slide.keepTogether)).toEqual([[[1, 2]], [[0, 1]]]);
  });

  it("requires conceptual graphics to use distinct stages and text grounded in the slide or recording", () => {
    const source = { ...facts, requiredFiles: [], optionalActivities: [] };
    const draft = [{ title: "Worked example", bullets: ["Observe, compare and decide."] }, slides[1]];
    const review = (...labels: string[]) => recordingTeachingIssue(source, [
      { ...draft[0], graphic: { kind: "process", steps: labels.map((label) => ({ label })) } }, draft[1],
    ], "", 2, [], true);
    expect(recordingTeachingIssue(source, draft, "", 2, [], true)).toMatch(/editable process graphic/);
    expect(review("Observe", "Compare", "Decide")).toBeUndefined();
    expect(review("Observe", "Observe", "Decide")).toMatch(/distinct/);
    expect(review("Observe", "Monetize", "Decide")).toMatch(/literal phrase/);
    expect(review("Serve", "Compare", "Decide")).toMatch(/literal phrase/);
  });

  it("requires source-specific optionality and preserves required files when optional material is nearby", () => {
    const row = { kind: "submission", frame: 1, activity: "Lab report", markedQuote: "Upload <anchor>results.tsv</anchor>." };
    for (const quote of ["Lab report: Extra credit survey", "The Lab report is not optional.", "Optional: Museum visit"]) {
      const checked = readDeckRequirements({ items: [row], optionalActivities: [{ activity: "Lab report", quote, frame: 1 }] }, "", 1);
      expect(checked[0]).toMatchObject({ activity: "Lab report", optional: false });
      expect(checked.some((item) => item.optional && item.activity === "Lab report")).toBe(false);
    }
    expect(() => readDeckRequirements({ items: [row], optionalActivities: [{ activity: "Lab report", quote: "Optional: Lab report", frame: 0 }] }, "Course project", 1)).toThrow(/Recheck the recording's optional heading/);
    const source = readDeckRequirements({ items: [row] }, "", 1);
    expect(source[0]).toMatchObject({ activity: "Lab report", optional: false });
    expect(deckRequirementIssue(source, [{ title: "Optional: Lab report", bullets: ["Upload results.tsv."] }])).toMatch(/required activity/);
    expect(deckRequirementIssue(source, [{ title: "Optional: Other", bullets: ["Upload results.tsv."] }])).toContain("results.tsv");
  });

  it("keeps excluded submission files separate from required paths even when the writer asserts both", () => {
    const checked = readDeckRequirements({ items: [
      { kind: "submission", frame: 1, activity: "Lab", markedQuote: "Submit <anchor>results.tsv</anchor>, but do not upload <anchor>private.csv</anchor>." },
    ] }, "", 1);
    const original = { ...teaching, requiredFiles: ["results.tsv"] };
    const slides = [{ title: "Submission", bullets: [checked[0].quote] }];
    expect(recordingTeachingIssue(original, slides, "", 1, checked)).toBeUndefined();
    expect(recordingTeachingIssue({ ...original, requiredFiles: ["private.csv"] }, slides, "", 1, checked)).toContain("Remove private.csv");
    expect(deckRequirementIssue(checked, [{ title: "Submission", bullets: ["Upload results.tsv and private.csv."] }])).toContain("do not upload");
    expect(recordingTeachingIssue(original, [{ title: "Submission", bullets: [...slides[0].bullets, "Upload private.csv."] }], "", 1, checked)).toContain("private.csv");
  });

  it("derives named optional activities from recorded headings and retains an orphan heading", () => {
    const scopes = [
      { quote: "EXTRA CREDIT: End-of-Semester Survey", frame: 4 },
      { quote: "This short survey is worth 5 points of extra credit.", frame: 4 },
      { quote: "Career Assignment 4: Attend a Career Fair [Extra\nCredit]", frame: 6 },
      { quote: "This extra credit opportunity gets you in the room where opportunities are born.", frame: 6 },
      { quote: "Optional: Design critique", frame: 7 },
      { activity: "Capstone", quote: "The capstone is required.", frame: 1 },
    ];
    const rows = [
      { kind: "submission", activity: "Capstone", frame: 1, markedQuote: "Submit <anchor>engine.ipynb</anchor>." },
      { kind: "privacy", activity: "Survey", frame: 5, markedQuote: "Your responses are <anchor>anonymous</anchor>." },
      { kind: "reflection", activity: "Career fair [Extra Credit]", frame: 7, markedQuote: "What was <anchor>useful</anchor>?" },
    ];
    const result = readDeckRequirements({ items: rows, optionalActivities: scopes }, "", 7);
    expect(result.map(({ activity, optional }) => [activity, optional])).toEqual([
      ["Capstone", false], ["End-of-Semester Survey", true], ["Career Assignment 4: Attend a Career Fair", true], ["Design critique", true],
    ]);
    expect(result[3]).toMatchObject({ frame: 7, quote: "Optional: Design critique" });
  });

  it("recovers a designation from a checked requirement quote, without trusting an unrelated model label", () => {
    const rows = [
      { kind: "submission", activity: "Term project", frame: 1, markedQuote: "Submit <anchor>report.pdf</anchor>." },
      { kind: "resource", activity: "Term project", frame: 2, markedQuote: "<anchor>Student symposium</anchor> [Extra Credit]" },
      { kind: "reflection", activity: "Symposium", frame: 3, markedQuote: "What did you <anchor>learn</anchor>?" },
    ];
    const result = readDeckRequirements({ items: rows, optionalActivities: [{ activity: "Term project", quote: "This extra credit opportunity is available.", frame: 2 }] }, "", 3);
    expect(result.map(({ activity, optional }) => [activity, optional])).toEqual([["Term project", false], ["Student symposium", true], ["Student symposium", true]]);
  });
});
