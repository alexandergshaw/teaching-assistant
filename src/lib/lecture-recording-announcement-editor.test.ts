import { describe, expect, it } from "vitest";
import { announcementEditorialSources, announcementWritingEvidence, announcementStyleProfile, renderSectionedAnnouncement, parseWrittenAnnouncement, acceptAnnouncementReview } from "./lecture-recording-announcement-editor";
import type { AnnouncementSection } from "./lecture-recording-announcement";

const row = (id: string, title: string, kind: AnnouncementSection["kind"], instructions: string[]): AnnouncementSection => ({ id, title, kind, instructions, anchors: [instructions[0]], evidence: [{ source: "notes", quote: instructions.join("\n") }] });
const sections = [row("project", "Lesson 7: Practical recommendations", "assignment", ["Apply business constraints and explain the recommendation to a decision-maker.", "Submit README.md and requirements.txt with 5+ images."]), row("event", "Extra credit opportunity", "optional", ["Attend a virtual or in-person career fair and write a 200-300 word reflection."])];
const intro = "Good recommendations connect promising choices with real constraints, so a decision-maker can understand why the feasible option is useful.";
const plainExample = "Keep the update friendly, clear and concise. Explain the idea before asking for action. ".repeat(8);
const written = () => ({ title: "From promising choices to useful recommendations", message: `${intro}\n\nApply the business constraints, explain your recommendation, and submit README.md and requirements.txt with at least 5 images. For optional extra credit, attend a virtual or in-person career fair and write between 200 and 300 words.`, evidenceIds: ["s0_0", "s0_1", "s1_0"] });

describe("Gemini-written announcement validation", () => {
  it("requires the visible scatter trend and keeps the caution to one paragraph", () => {
    const chart = [row("chart", "Scatter plot", "context", ["Scatter plot: distance (km), count. (1 km, 2), (2 km, 4), (3 km, 6), (4 km, 8). Association does not establish causation."])];
    const draft = { title: "Reading a scatter plot", message: "Plotting distance against count lets you look for patterns in the observations.", evidenceIds: ["s0_0"] };
    const style = announcementStyleProfile(plainExample);
    expect(() => parseWrittenAnnouncement(draft, chart, style)).toThrow(/direction/);
    draft.message = "The count rises with distance, from 2 at 1 km to 8 at 4 km.\n\nAssociation does not establish causation.";
    expect(parseWrittenAnnouncement(draft, chart, style)).toEqual(draft);
    expect(() => parseWrittenAnnouncement({ ...draft, message: draft.message + "\n\nCorrelation does not prove causation." }, chart, style)).toThrow(/caution once/);
  });
  it("keeps the workshop correction grounded without inventing a destination", () => {
    const schedule = [row("schedule", "Workshop update", "context", ["The Monday listing is obsolete. The workshop is Tuesday at 2:30 p.m. Central."])];
    const draft = { title: "Workshop timing", message: "The Tuesday workshop at 2:30 p.m. Central replaces the old Monday listing.", evidenceIds: ["s0_0"] };
    const style = announcementStyleProfile(plainExample);
    expect(parseWrittenAnnouncement(draft, schedule, style)).toEqual(draft);
    expect(() => parseWrittenAnnouncement({ ...draft, message: draft.message + " Visit the central hub." }, schedule, style)).toThrow(/hub/);
    expect(() => parseWrittenAnnouncement({ ...draft, message: draft.message + "\n\nWe will now meet on Tuesday afternoon." }, schedule, style)).toThrow(/Consolidate/);
    const twoTimes = [row("schedule", "Workshop update", "context", ["Obsolete workshop: Monday 10:00 a.m. Updated workshop: Tuesday 2:30 p.m. Central."])];
    expect(() => parseWrittenAnnouncement(draft, twoTimes, style)).toThrow(/superseded and current/);
    expect(() => parseWrittenAnnouncement({ ...draft, message: "The Tuesday workshop at 2:30 p.m. Central replaces the Monday 10:00 a.m. listing." }, twoTimes, style)).not.toThrow();
  });
  it.each(["Use the assessment rubric.", "Submit a final report.", "We will meet in our next class."])("rejects an unsupported academic claim: %s", claim => {
    const draft = written();
    draft.message += "\n\n" + claim;
    expect(() => parseWrittenAnnouncement(draft, sections, announcementStyleProfile(plainExample))).toThrow(/unless the/);
    const supported = [...sections, row("source", "Course information", "context", [claim])];
    expect(parseWrittenAnnouncement(draft, supported, announcementStyleProfile(plainExample)).message).toContain(claim);
  });
  it("retains the observed seven-section source topology and contextual activity corrections for writing/review", () => {
    const photo = "Take a photo of yourself at the event.";
    const marker = "This extra credit opportunity gets you in the room where those opportunities are born.";
    const mode = "Then, find a virtual or in-person career fair to attend.";
    const project = row("part_0_section_0", "Final Project Phase 2", "assignment", ["Submit your public GitHub repository URL containing:", "optimization_engine.ipynb", "data/ folder", "images/ folder with 5+ images", "FINAL_RECOMMENDATION.txt", "Updated README.md", "requirements.txt", "Build a DecisionAgent class.", "Apply business constraints.", "Keep clear commit history.", photo]);
    project.evidence = project.instructions.map((quote) => ({ source: "frame", quote, timeSec: quote === photo ? 20 : 0 }));
    const career = row("part_0_section_3", "Career Assignment 4: Attend a", "assignment", [photo, "Write a 200-300 word reflection.", "1. What was valuable?", "2. What would you change?", "3. How did you find the career fair?"]);
    career.evidence = career.instructions.map((quote) => ({ source: "frame", quote, timeSec: 20 }));
    const rubric = row("part_0_section_4", "Assessment rubric", "context", ["Phase 1 Integration and Instructor Feedback", "AI: Scenario Testing and System Adaptability", "AI: Explainability and Executive Communication", "+ Rubric", "Excellent: 10 points"]);
    const participation = row("part_0_section_5", "Optional participation alternatives", "optional", [mode, marker, "Student View", "Submit your public GitHub repository URL containing:", photo]);
    participation.evidence = [{ source: "frame", quote: `${marker}\n${mode}`, timeSec: 19.8 }];
    const observed = [project, row("part_0_section_1", "Phase 2 Guide", "resource", ["Read the Phase 2 Guide."]), row("part_0_section_2", "EXTRA CREDIT: Survey", "optional", ["Screenshot your confirmation email by 11:59 PM on Sunday."]), career, rubric, participation, row("part_0_section_6", "Privacy and anonymity", "context", ["Your responses are fully anonymized"])];
    const before = structuredClone(observed);
    const evidence = announcementWritingEvidence(observed);
    expect(evidence.sources.filter((source) => source.sectionId === career.id).every((source) => source.kind === "optional")).toBe(true);
    expect(evidence.sources.find((source) => source.sectionId === project.id && source.text === photo)?.kind).toBe("optional");
    expect(evidence.sources.map((source) => source.text).join(" ")).not.toMatch(/Student View|\+ Rubric|Excellent: 10/);
    expect(evidence.requiredLiteralPhrases).toEqual(expect.arrayContaining(rubric.instructions.slice(0, 3)));
    expect(evidence.priorities.map((source) => source.text)).toEqual(expect.arrayContaining(["Build a DecisionAgent class.", "Apply business constraints.", "Keep clear commit history.", "Read the Phase 2 Guide."]));
    expect(evidence.preserveAnonymity).toBe(true);
    expect(evidence.preserveBothAttendanceModes).toBe(true);
    expect(observed).toEqual(before);
  });
  it("preserves qualifications, negations, and genuinely required alternative attendance without adopting optional context", () => {
    const optional = row("part_0_section_0", "Optional participation alternatives", "optional", ["This extra credit opportunity lets you attend a virtual or in-person career fair."]);
    optional.evidence = [{ source: "frame", quote: optional.instructions[0], timeSec: 20 }];
    const guarded = ["Attendance is required; choose virtual or in-person for the career fair.", "This activity is not optional. Attend the career fair.", "Do not submit the following files.\nreport.csv\nguide.pdf", "You may attend virtually. Only students unable to attend in person may participate."];
    for (const text of guarded) {
      const required = row("part_0_section_1", "Required event", "assignment", [text]);
      required.evidence = [{ source: "frame", quote: text, timeSec: 20 }];
      const source = announcementEditorialSources([optional, required]).find((item) => item.sectionId === required.id);
      expect(source?.kind).toBe("assignment");
      expect(source?.text).toBe(text);
    }
    const negative = [row("negative", "Privacy and anonymity", "context", ["Responses are not anonymous."])];
    expect(announcementWritingEvidence(negative).preserveAnonymity).toBe(false);
  });
  it("prefers actual checklist spelling over evaluative variants while retaining true case-distinct files", () => {
    const files = row("part_0_section_0", "Submission", "assignment", ["Submit your public repository URL.", "requirements.txt", "README.md", "readme.md"]);
    const evaluation = row("part_0_section_1", "Assessment", "context", ["Requirements.txt is complete and accurate."]);
    evaluation.evidence = [{ source: "frame", timeSec: 5.7, quote: "GitHub repository is exceptionally well-organized. Requirements.txt is complete and accurate. Code runs flawlessly demonstrating mastery." }];
    const evidence = announcementWritingEvidence([files, evaluation]);
    expect(evidence.sources.map((source) => source.text)).toEqual(expect.arrayContaining(["requirements.txt", "README.md", "readme.md"]));
    expect(evidence.sources.some((source) => source.text.startsWith("Requirements.txt"))).toBe(false);
  });
  it("accepts fresh concept-first prose unchanged rather than assembling source fragments", () => {
    const draft = written();
    expect(parseWrittenAnnouncement(draft, sections, announcementStyleProfile(plainExample))).toEqual(draft);
    expect(draft.message).not.toContain(sections[0].instructions[0]);
  });
  it("follows actual heading/emoji cues while keeping headings meaningful to the subject", () => {
    const icons = [0x1f3ac, 0x1f4da, 0x1f4bb, 0x1f4c5].map((point) => String.fromCodePoint(point));
    const example = `## ${icons[0]} Previous update\n\nHi everyone,\n\n${"A friendly paragraph with useful context. ".repeat(20)}\n\n### ${icons[1]} Reading\n### ${icons[2]} Work\n### ${icons[3]} Reminder`;
    const draft = { ...written(), title: `${icons[0]} From options to recommendations`, message: `Hi everyone,\n\n${intro}\n\n### ${icons[2]} Make your reasoning visible\n\nApply the constraints and explain your recommendation.\n\n### ${icons[1]} Prepare useful evidence\n\nSubmit README.md and requirements.txt with at least 5 images.\n\n### ${icons[3]} Explore professional conversations\n\nOptional: attend a virtual or in-person career fair and write between 200 and 300 words.` };
    expect(parseWrittenAnnouncement(draft, sections, announcementStyleProfile(example))).toEqual(draft);
    expect(draft.title).not.toMatch(/^#/);
  });
  it("uses alternate labels for malformed headings and still rejects empty, duplicate, or misstructured prose", () => {
    const style = announcementStyleProfile("## Example\n\n### Earlier task\n\n### Earlier opportunity");
    const candidate = {
      title: "Apply the reasoning",
      opening: intro,
      task: { heading: "Make a choice", body: "Apply your constraints first." },
      optionalOpportunities: { heading: "Practice the method", body: "Try it on another case for extra credit." },
      closing: "",
      evidenceIds: ["s0_0"],
    };
    const render = (optionalOpportunities: typeof candidate.optionalOpportunities) => renderSectionedAnnouncement({ ...candidate, optionalOpportunities }, ["task", "optionalOpportunities"], style);
    expect(render(candidate.optionalOpportunities)).toHaveProperty("message", `${intro}\n\n### Make a choice\n\nApply your constraints first.\n\n### Practice the method\n\nTry it on another case for extra credit.`);
    expect(() => render({ ...candidate.optionalOpportunities, body: " " })).toThrow(/nonempty/);
    for (const heading of [candidate.task.heading, "\u{1F4C5}", "[A link](https://not-source.example)", "Two\nlines"]) {
      expect(render({ ...candidate.optionalOpportunities, heading })).toHaveProperty("message", expect.stringContaining("### Optional opportunities\n\nTry it on another case"));
    }
    expect(render({ ...candidate.optionalOpportunities, heading: "### \u{1F4C5} **Practice the method** ###" })).toHaveProperty("message", expect.stringContaining("### Practice the method\n\nTry it on another case"));
    expect(() => render({ ...candidate.optionalOpportunities, body: candidate.task.body })).toThrow(/distinct content/);
    expect(() => render({ ...candidate.optionalOpportunities, body: "### Extra heading\n\nA paragraph." })).toThrow(/embedded headings/);
  });
  it("breaks a long authored block at sentence or list boundaries without dropping requirements or changing short paragraphs", () => {
    const style = { ...announcementStyleProfile("### A heading"), maxWords: 180, maxParagraphWords: 12 };
    const first = "Test at least three distinct business scenarios with your model.";
    const second = "Explain which recommendation changes and why it changes.";
    const list = "- The survey is anonymous and only completion is visible.\n- The separate fair accepts in-person or virtual attendance.";
    const candidate = { title: "Decisions", opening: "Hi everyone,\n\nCompare how real constraints change the decision.", closing: "",
      task: { heading: "Project", body: first + " " + second }, optionalOpportunities: { heading: "Extra credit", body: list }, evidenceIds: ["s0_0"] };
    const result = renderSectionedAnnouncement(candidate, ["task", "optionalOpportunities"], style);
    expect(result.message).toContain(first + "\n\n" + second);
    expect(result.message).toContain(list.replace("\n", "\n\n"));
    expect(result.message).toContain(candidate.opening);
    const indivisible = "Explain " + "constraints ".repeat(15) + "carefully.";
    const overlong = renderSectionedAnnouncement({ ...candidate, task: { heading: "Project", body: indivisible } }, ["task", "optionalOpportunities"], style);
    expect(overlong.message).toContain(indivisible);
  });
  it("keeps a genuinely short exemplar short without a target floor or duplicated intro field", () => {
    const short = announcementStyleProfile("Ideas matter. Keep the note brief.");
    expect(short.targetWords).toBe(6);
    const facts = [row("short", "Reflection", "assignment", ["Write your reflection."])];
    const draft = { title: "Learning through reflection", message: "Reflection turns experience into insight.\n\nWrite your reflection.", evidenceIds: ["s0_0"] };
    expect(parseWrittenAnnouncement(draft, facts, short)).toEqual(draft);
    expect(announcementStyleProfile("## A subject\n\nOne plain paragraph.").headingLevel).toBe(0);
  });
  it("keeps the word allowance and paragraph pacing near the actual exemplar instead of the old 231-word/100-word opener", () => {
    const example = ["Hi everyone,", Array.from({ length: 55 }, () => "context").join(" "), "### Ideas", Array.from({ length: 50 }, () => "explanation").join(" "), "### Actions", Array.from({ length: 40 }, () => "practice").join(" "), "### Opportunity", Array.from({ length: 35 }, () => "optional").join(" ")].join("\n\n");
    const profile = announcementStyleProfile(example);
    expect(profile.targetWords).toBe(example.split(/\s+/).length);
    expect(profile.maxWords).toBeLessThan(231);
    expect(profile.maxParagraphWords).toBeLessThan(100);
    const draft = { title: "Make reasoning useful", message: `Hi everyone,\n\n${Array.from({ length: 100 }, () => "reasoning").join(" ")}\n\n### Ideas\n\nExplain your conclusion.`, evidenceIds: ["s0_0"] };
    expect(() => parseWrittenAnnouncement(draft, sections, profile)).toThrow(/paragraph|pacing/);
  });
  it("counts source titles as evidence and treats ordered-list markers as formatting", () => {
    const draft = { ...written(), title: "Lesson 7: Practical recommendations", message: `${intro}\n\n1. Apply business constraints.\n2. Submit README.md and requirements.txt.\n3. Optional: attend a virtual or in-person career fair and write between 200 and 300 words.` };
    const profile = announcementStyleProfile(`${plainExample}\n1. First action.\n2. Second action.`);
    expect(parseWrittenAnnouncement(draft, sections, profile)).toEqual(draft);
  });
  it("rejects invented URLs, altered file spelling, unknown evidence and unsupported numbers", () => {
    for (const change of ["Read https://unrelated.example/assignment", "Upload Readme.md", "Upload other_README.md", "Include 6 images", "Submit by Friday"]) {
      expect(() => parseWrittenAnnouncement({ ...written(), message: `${written().message}\n\n${change}` }, sections, announcementStyleProfile(plainExample))).toThrow();
    }
    expect(() => parseWrittenAnnouncement({ ...written(), evidenceIds: ["unknown"] }, sections, announcementStyleProfile(plainExample))).toThrow(/unknown/);
    const linked = [row("link", "Submission", "assignment", ["Submit at https://example.test/assignment"])];
    expect(() => parseWrittenAnnouncement({ title: "Making evidence useful", message: `${intro}\n\nSubmit at https://example.test`, evidenceIds: ["s0_0"] }, linked, announcementStyleProfile(plainExample))).toThrow(/link|unsupported/);
  });
  it("requires supplied rubric/anonymity/attendance details without exhaustive scoring prose", () => {
    const facts = [...sections, row("rubric", "Assessment rubric", "context", ["AI: Explainability and Executive Communication", "Excellent: 10 points"]), row("privacy", "Privacy and anonymity", "context", ["Your responses are fully anonymized"])];
    expect(() => parseWrittenAnnouncement(written(), facts, announcementStyleProfile(plainExample))).toThrow(/rubric/);
    const draft = { ...written(), message: `${written().message}\n\nUse the AI: Explainability and Executive Communication rubric. Survey responses are anonymous.` };
    expect(parseWrittenAnnouncement(draft, facts, announcementStyleProfile(plainExample))).toEqual(draft);
    expect(announcementWritingEvidence(facts).sources.some((source) => source.text.startsWith("Excellent:"))).toBe(false);
  });
  it("retains sourced minimums, completion visibility, and reflection prompts without adding release or verification claims", () => {
    const facts = [
      row("rubric", "Assessment rubric", "context", ["Test at least THREE distinct scenarios.", "Outstanding: Conducts at least four interviews."]),
      row("privacy", "Privacy and anonymity", "context", ["Responses are fully anonymized; your instructor only sees if you completed it."]),
      row("optional", "Extra credit", "optional", ["Write your reflection.", "1. What changed your view?", "2. How did you decide what to do?"]),
    ];
    const draft = { title: "Make a stronger decision", message: `${intro}\n\nTest at least 3 scenarios. Responses are anonymous and instructors only see completion. For extra credit, reflect on what changed your view and how you decided what to do.`, evidenceIds: ["s0_0", "s1_0", "s2_0"] };
    const profile = announcementStyleProfile(plainExample);
    expect(announcementWritingEvidence(facts).requiredDetails).toEqual({
      limitedCompletionVisibility: [facts[1].instructions[0]],
      minimums: [{ phrase: "at least THREE distinct scenarios", count: 3, unit: "scenario" }],
      reflectionPrompts: ["What changed your view?", "How did you decide what to do?"],
    });
    expect(parseWrittenAnnouncement(draft, facts, profile)).toEqual(draft);
    const regressions = [draft.message.replace("at least ", ""), draft.message.replace(" and instructors only see completion", ""), `${draft.message}\n\nYour assignment is now ready. Run the final verification cell.\n\nProfessor`];
    expect(() => parseWrittenAnnouncement({ ...draft, message: regressions[0] }, facts, profile)).toThrow(/source-backed minimum/);
    expect(() => parseWrittenAnnouncement({ ...draft, message: regressions[1] }, facts, profile)).toThrow(/who can see completion/);
    expect(() => parseWrittenAnnouncement({ ...draft, message: regressions[2] }, facts, profile)).toThrow(/newly ready.*verification.*signature/);
    const originalPrivacy = "instructors only see completion";
    for (const changed of ["instructors do not see only completion", "instructors see only your answers and completion", "instructors see only completion and your answers", "instructors see only completion. Instructors also see your answers"]) {
      expect(() => parseWrittenAnnouncement({ ...draft, message: draft.message.replace(originalPrivacy, changed) }, facts, profile)).toThrow(/who can see completion/);
    }
    const paraphrase = draft.message.replace(originalPrivacy, "instructors can only check whether you finished");
    expect(parseWrittenAnnouncement({ ...draft, message: paraphrase }, facts, profile).message).toBe(paraphrase);
  });
  it("uses a wrapped assignment minimum from an existing quote even when an older checklist omitted it", () => {
    const project = row("project", "Project", "assignment", ["Define at least THREE business constraints."]);
    project.evidence[0].quote += "\nScenario-Based Testing: Demonstrate how your agent responds to different\nbusiness conditions by testing at least THREE distinct scenarios.";
    const profile = announcementStyleProfile(plainExample);
    const draft = { title: "Make a feasible recommendation", message: `${intro}\n\nDefine at least three business constraints and test three or more distinct scenarios.`, evidenceIds: ["s0_0"] };
    expect(announcementWritingEvidence([project]).requiredDetails.minimums.map(({ unit }) => unit)).toEqual(["constraint", "scenario"]);
    expect(parseWrittenAnnouncement(draft, [project], profile)).toEqual(draft);
    expect(() => parseWrittenAnnouncement({ ...draft, message: draft.message.replace("and test three or more distinct scenarios", ". Do not test at least three distinct scenarios") }, [project], profile)).toThrow(/source-backed minimum.*scenarios/);
  });
  it("allows a source-stated choice and alternatives within one optional activity", () => {
    const survey = row("survey", "Optional survey", "optional", ["Complete the survey."]);
    const fair = row("fair", "Optional career fair", "optional", ["Attend a virtual or in-person career fair."]);
    const profile = announcementStyleProfile(plainExample);
    const message = `${intro}\n\nYou can complete the survey. You can also attend a virtual or in-person career fair.`;
    const draft = { title: "Apply the ideas", message, evidenceIds: ["s0_0", "s1_0"] };
    expect(parseWrittenAnnouncement(draft, [survey, fair], profile)).toEqual(draft);
    const numericBound = { ...draft, message: intro + "\n\nOn the survey, list three or more career fair ideas." };
    expect(parseWrittenAnnouncement(numericBound, [survey, fair], profile)).toEqual(numericBound);
    const choice = "Complete the survey or attend a career fair.";
    const revised = { ...draft, message: `${intro}\n\n${choice}` };
    expect(() => parseWrittenAnnouncement(revised, [survey, fair], profile)).toThrow(/optional activities independently/);
    survey.evidence.push({ source: "notes", quote: choice });
    expect(parseWrittenAnnouncement(revised, [survey, fair], profile)).toEqual(revised);
  });
  it("rejects recap-first, malformed subject, forced plain-style markup and unmatched emojis", () => {
    const profile = announcementStyleProfile(plainExample);
    for (const message of [`This recording covers business constraints and explains what to submit.\n\n${written().message}`, `## Introduction\n\n${written().message}`, `Hi everyone,\n\n${written().message}`, `${written().message}\n\n${String.fromCodePoint(0x1f4da)}`]) expect(() => parseWrittenAnnouncement({ ...written(), message }, sections, profile)).toThrow();
    expect(() => parseWrittenAnnouncement({ ...written(), title: "## A subject" }, sections, profile)).toThrow(/subject/);
  });
  it("routes students to the evidenced guide early and delegates file inventories to it", () => {
    const facts = [...sections, row("guide", "Project Guide", "resource", ["Read the Project Guide."]), row("files", "Repository", "assignment", ["Submit notebook.ipynb and report.txt."])];
    const draft = written();
    const profile = announcementStyleProfile(plainExample);
    const message = draft.message.replace("Apply the business constraints", "Start with the Project Guide. Apply the business constraints");
    expect(parseWrittenAnnouncement({ ...draft, message }, facts, profile).message).toBe(message);
    expect(() => parseWrittenAnnouncement({ ...draft, message: draft.message + "\n\nRead the Project Guide." }, facts, profile)).toThrow(/guide.*opening/);
    expect(() => parseWrittenAnnouncement({ ...draft, message: message.replace("README.md and requirements.txt", "README.md, requirements.txt, notebook.ipynb and report.txt") }, facts, profile)).toThrow(/inventory/);
  });
  it("tracks the exemplar's closing and keeps distinct required and optional sections visible", () => {
    const style = announcementStyleProfile(plainExample + "\n\n### Main activity\n\n### Optional work\n\nProfessor Sample");
    expect(style).toMatchObject({ personalClosing: true, bodyHeadingCount: 2 });
    const draft = written();
    expect(() => parseWrittenAnnouncement({ ...draft, message: draft.message + "\n\n### Updates" }, sections, style)).toThrow(/distinct sections/);
  });
  it("requires all independent semantic/style review verdicts and rejects prose-only or malformed approvals", () => {
    const passed = { grounded: true, styleMatched: true, conceptFirst: true, essentialFactsPreserved: true, issues: [] };
    expect(() => acceptAnnouncementReview(passed)).not.toThrow();
    for (const key of ["grounded", "styleMatched", "conceptFirst", "essentialFactsPreserved"]) expect(() => acceptAnnouncementReview({ ...passed, [key]: false, issues: ["Correct the unsupported claim."] })).toThrow(/correction/);
    expect(() => acceptAnnouncementReview({ ...passed, issues: ["Required activity became optional."] })).toThrow();
    expect(() => acceptAnnouncementReview({ approved: true })).toThrow(/invalid/);
  });
  it("preserves scoped optional activity facts in the writer evidence manifest", () => {
    const optional = row("part_0_section_0", "Career Assignment 4: Attend a Career Fair [Extra Credit]", "optional", ["Write a reflection."]);
    optional.evidence = [{ source: "frame", quote: optional.instructions[0], timeSec: 21.2 }];
    const repeated = row("part_0_section_1", "Career Assignment 4: Attend a career fair", "assignment", ["Write a reflection."]);
    repeated.evidence = [{ source: "frame", quote: repeated.instructions[0], timeSec: 22.6 }];
    expect(announcementEditorialSources([optional, repeated]).every((source) => source.kind === "optional")).toBe(true);
    expect(announcementEditorialSources([optional, { ...repeated, id: "part_1_section_1" }]).at(-1)?.kind).toBe("assignment");
  });
});
