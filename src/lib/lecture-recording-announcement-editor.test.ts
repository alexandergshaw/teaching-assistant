import { describe, expect, it } from "vitest";
import { announcementEditorialSources, formatAnnouncementEditorial } from "./lecture-recording-announcement-editor";
import type { AnnouncementSection } from "./lecture-recording-announcement";

function row(id: string, title: string, kind: AnnouncementSection["kind"], instructions: string[]): AnnouncementSection {
  return { id, title, kind, instructions, anchors: [instructions[0]], evidence: [{ source: "notes", quote: instructions.join("\n") }] };
}
const facts = ["AI: Explainability and Executive Communication", "Your responses are fully anonymized", "find a virtual or in-person career fair to attend"];
const sections = [
  row("part_0_section_0", "Project Steps", "assignment", ["Submit README.md, app.py and requirements.txt to your public GitHub repository.", "The business constraints must be explained.", "Excellent: 10 points for complete scoring details."]),
  row("part_0_section_1", "Phase 2 Guide", "resource", ["Review the Phase 2 Guide."]),
  row("part_0_section_2", "Extra Credit", "optional", ["Upload a photo and write a 200-300 word reflection.", "1. What was valuable?", "2. How did you find the event?"]),
  ...["Assessment rubric", "Privacy and anonymity", "Participation alternatives"].map((title, index) => row(`part_0_section_${index + 3}`, title, "context", [facts[index]])),
];
function candidate() {
  const sources = announcementEditorialSources(sections).filter((source) => !source.text.startsWith("Excellent:"));
  return { groups: ["submission", "resources", "optional"].map((kind) => ({ kind, items: sources.filter((source) => kind === (source.kind === "assignment" ? "submission" : source.kind === "optional" ? "optional" : "resources")).map((source) => ({ sourceId: source.id, quote: source.text })) })) };
}
describe("concise recording announcement editorial formatter", () => {
  it("reproduces the second live run's repeated named career activity without moving questions into required work", () => {
    const prompts = ["1. What did you find valuable about the career fair?", "2. What did you wish was different about the career fair?", "3. What was your process for finding a career fair to attend?"];
    const optional = row("part_0_section_3", "Career Assignment 4: Attend a Career Fair [Extra Credit]", "optional", ["Take a photo of yourself at the event.", "Write a 200-300 word reflection.", ...prompts]);
    optional.evidence = optional.instructions.flatMap((quote) => [18.4, 21.2].map((timeSec) => ({ source: "frame" as const, quote, timeSec })));
    const repeated = row("part_0_section_4", "Career Assignment 4: Attend a career fair", "assignment", optional.instructions);
    repeated.evidence = repeated.instructions.map((quote) => ({ source: "frame", quote, timeSec: 22.6 }));
    const project = row("part_0_section_0", "Final Project Phase 2", "assignment", ["Submit your public GitHub repository URL containing:", "optimization_engine.ipynb", "data/ folder", "images/ folder with visualizations (5+ images)", "FINAL_RECOMMENDATION.txt", "README.md", "requirements.txt"]);
    const scoring = row("part_0_section_1", "Final Project Phase 2 assessment", "context", ["Requirements.txt is complete and accurate."]);
    scoring.evidence = [{ source: "frame", timeSec: 5.7, quote: "GitHub repository is exceptionally well-organized with comprehensive README and complete documentation and professional commit history. Jupyter notebook is thoroughly documented. Requirements.txt is complete and accurate. Code runs flawlessly after kernel restart demonstrating perfect reproducibility. Demonstrates mastery." }];
    const modes = row("part_0_section_5", "Optional participation alternatives", "optional", ["Then, find a virtual or in-person career fair to attend."]);
    const sources = announcementEditorialSources([project, scoring, optional, repeated, modes]);
    expect(sources.filter((source) => source.sectionId === repeated.id).every((source) => source.kind === "optional")).toBe(true);
    expect(sources.find((source) => source.text.startsWith("Requirements.txt"))?.descriptiveCaseVariant).toBe(true);
    const draft = formatAnnouncementEditorial({ groups: [] }, [project, scoring, optional, repeated, modes]);
    const submission = draft.message.split("## Optional activities")[0];
    for (const prompt of prompts) { expect(draft.message).toContain(prompt); expect(submission).not.toContain(prompt); }
    expect(draft.message).not.toContain("Requirements.txt");
    expect(draft.message).toContain("requirements.txt");
    expect(draft.message.indexOf("virtual or in-person")).toBeGreaterThan(draft.message.indexOf("## Optional activities"));
    const another = { ...repeated, id: "part_1_section_4" };
    expect(announcementEditorialSources([optional, another]).filter((source) => source.sectionId === another.id).every((source) => source.kind === "assignment")).toBe(true);
    const distant = { ...repeated, evidence: repeated.evidence.map((item) => ({ ...item, timeSec: 100 })) };
    expect(announcementEditorialSources([optional, distant]).filter((source) => source.sectionId === distant.id).every((source) => source.kind === "assignment")).toBe(true);
    const negative = row("part_0_section_6", repeated.title, "assignment", ["This activity is not optional. Attend the career fair."]);
    negative.evidence = [{ source: "frame", quote: negative.instructions[0], timeSec: 22.6 }];
    expect(announcementEditorialSources([optional, negative]).find((source) => source.sectionId === negative.id)?.kind).toBe("assignment");
    const untimed = { ...repeated, evidence: repeated.evidence.map((item) => ({ source: item.source, quote: item.quote })) };
    expect(announcementEditorialSources([optional, untimed]).filter((source) => source.sectionId === untimed.id).every((source) => source.kind === "assignment")).toBe(true);
  });
  it("retains the live seven-section topology's rubric set and scopes duplicated career proof as optional", () => {
    const photo = "Take a photo of yourself at the event (with a recruiter, at a company booth, or just you in the space)";
    const extra = "This extra credit opportunity gets you in the room where those opportunities are born.";
    const attendance = "Then, find a virtual or in-person career fair to attend by using the strategies outlined after the video.";
    const projectLines = ["Submit your public GitHub repository URL containing:", "optimization_engine.ipynb with complete analysis", "data/ folder with dataset and source documentation", "images/ folder with all visualizations (5+ images)", "FINAL_RECOMMENDATION.txt", "Updated README.md with both phases documented", "requirements.txt", "Clear commit history showing progression", "Build a DecisionAgent class that chooses feasible solutions.", "Apply the business constraints.", photo];
    const project = row("project", "Final Project Phase 2", "assignment", [...projectLines, ...Array.from({ length: 40 - projectLines.length }, (_, index) => `Review implementation detail ${index + 1} and its supporting rationale in the source material.`)]);
    project.evidence = project.instructions.map((quote) => ({ source: "frame", quote, timeSec: quote === photo ? 20 : 2 }));
    const guide = row("guide", "Final Project Phase 2 Guide", "resource", ["Read the Final Project Phase 2 Guide.", ...Array.from({ length: 5 }, (_, index) => `Review Step ${index + 1} for implementation details.`)]);
    const survey = row("survey", "EXTRA CREDIT: End-of-Semester Survey", "optional", ["Screenshot your confirmation email and upload it by 11:59 PM on Sunday.", ...Array.from({ length: 6 }, (_, index) => `Survey information item ${index + 1}.`)]);
    const career = row("career", "Career Assignment 4: Attend a", "assignment", [photo, "Write a 200-300 word reflection answering the following questions:", "1. What did you find valuable about the career fair?", "2. What did you wish was different about the career fair?", "3. What was your process for finding a career fair to attend?", "A completed reflection"]);
    career.evidence = career.instructions.map((quote) => ({ source: "frame", quote, timeSec: 20 }));
    const rubricLabels = ["Phase 1 Integration and Instructor Feedback", "AI: Scenario Testing and System Adaptability", "AI: Explainability and Executive Communication"];
    const rubric = row("rubric", "Assessment rubric", "context", [...rubricLabels, "+ Rubric", "Good: 10 points"]);
    const participation = row("participation", "Participation alternatives", "optional", [attendance, extra, "Student View", "Submit your public GitHub repository URL containing:", photo, "Screenshot your confirmation email.", "Write a 200-300 word reflection.", "A completed reflection", "Turn In"]);
    participation.evidence = [{ source: "frame", quote: `${extra}\n${attendance}`, timeSec: 19.8 }];
    const privacy = row("privacy", "Privacy and anonymity", "context", [facts[1], "Survey privacy"]);
    const observed = [project, guide, survey, career, rubric, participation, privacy];
    const before = structuredClone(observed);
    const draft = formatAnnouncementEditorial({ groups: [] }, observed);
    for (const label of rubricLabels) expect(draft.message).toContain(label);
    for (const token of ["optimization_engine.ipynb", "data/", "images/", "5+ images", "FINAL_RECOMMENDATION.txt", "README.md", "requirements.txt"]) expect(draft.message).toContain(token);
    const submission = draft.message.split("## Optional activities")[0];
    expect(submission).not.toContain(photo);
    expect(draft.message).toContain(photo);
    expect(draft.message.split(photo)).toHaveLength(2);
    expect(draft.message).not.toMatch(/Student View|\+ Rubric/);
    expect(draft.message.split(/\s+/).length).toBeLessThanOrEqual(260);
    expect(draft.message).toContain("Communication.");
    expect(observed).toEqual(before);
  });
  it("does not make distant required proof or a negated optional activity optional", () => {
    const text = "Upload a photo of your event.";
    const required = row("required", "Required event", "assignment", [text, "You may attend virtually or in-person."]);
    required.evidence = required.instructions.map((quote) => ({ source: "frame", quote, timeSec: 100 }));
    const optional = row("optional", "Optional event", "optional", [text]);
    optional.evidence = [{ source: "frame", quote: text, timeSec: 20 }];
    const negative = row("negative", "Participation alternatives", "context", ["This is not optional. Attend a virtual or in-person career fair."]);
    const sources = announcementEditorialSources([required, optional, negative]);
    expect(sources.find((source) => source.sectionId === "required")?.kind).toBe("assignment");
    expect(sources.find((source) => source.sectionId === "negative")?.kind).toBe("context");
    const draft = formatAnnouncementEditorial({ groups: [] }, [required, negative]);
    expect(draft.message).not.toContain("Optional activities");
    const sameFrame = row("same-frame-required", "Required career fair", "assignment", ["Attendance is required; choose virtual or in-person for the career fair.", text]);
    sameFrame.evidence = sameFrame.instructions.map((quote) => ({ source: "frame", quote, timeSec: 20 }));
    const opportunity = row("opportunity", "Participation alternatives", "optional", ["This extra credit opportunity lets you attend a virtual or in-person career fair."]);
    opportunity.evidence = [{ source: "frame", quote: opportunity.instructions[0], timeSec: 20 }];
    const mixed = announcementEditorialSources([sameFrame, opportunity, optional]);
    expect(mixed.filter((source) => source.sectionId === "same-frame-required").every((source) => source.kind === "assignment")).toBe(true);
    expect(mixed.find((source) => source.sectionId === "same-frame-required")?.text).toBe(sameFrame.instructions[0]);
  });
  it("does not turn excluded or deleted paths into submitted artifacts when compacting", () => {
    const files = row("files", "Project files", "assignment", ["Submit your public repository URL.", "model.ipynb with complete analysis", "images/ with all figures (5+ images)", "Exclude credentials.env", "Delete secrets.txt", "cache.json must not be uploaded"]);
    const noise = row("noise", "Additional resources", "resource", Array.from({ length: 35 }, (_, index) => `Read supplemental_${index}.pdf with the long supporting explanation of implementation and source details.`));
    const draft = formatAnnouncementEditorial({ groups: [] }, [files, noise]);
    expect(draft.message).toContain("model.ipynb, images/ (5+ images)");
    if (draft.message.includes("credentials.env")) expect(draft.message).toContain("Exclude credentials.env");
    if (draft.message.includes("secrets.txt")) expect(draft.message).toContain("Delete secrets.txt");
    if (draft.message.includes("cache.json")) expect(draft.message).toContain("cache.json must not be uploaded");
    const distinct = row("distinct", "Distinct case-sensitive files", "assignment", ["Submit your public repository URL.", "README.md", "readme.md"]);
    const both = formatAnnouncementEditorial({ groups: [] }, [distinct]);
    expect(both.message).toContain("README.md");
    expect(both.message).toContain("readme.md");
  });
  it("budgets an overfull real-style protected set and reports omitted review details", () => {
    const overloaded = [
      row("many-rubrics", "Assessment rubric", "context", ["Criteria", "Not a score", "N/A", "UX: Visual quality", "DB: Data quality", "TS: Technical quality", "Test coverage", "Code organization", "Business readiness", "Project completeness", "AI: Explainability and Executive Communication"]),
      ...sections,
      row("survey", "Optional survey", "optional", ["Screenshot your confirmation email and upload it by 11:59 PM on Sunday."]),
      ...Array.from({ length: 20 }, (_, index) => row(`artifact_${index}`, "Submission notes", "assignment", [`Include appendix_${index}.csv and its detailed supporting documentation with your public repository for a complete review of all project results.`])),
      ...Array.from({ length: 8 }, (_, index) => row(`proof_${index}`, "Optional event proof", "optional", [`Upload an event photo showing the venue and relevant materials with additional explanatory details for event session ${index + 1}.`])),
      row("additional-privacy", "Privacy and anonymity", "context", ["Privacy", "Your responses are fully anonymized, and the instructor only sees completion status."]),
      row("agent", "Implementation", "assignment", ["Build a PlannerAgent class.", "Apply the business constraints.", "Keep clear commit history."]),
    ];
    const before = structuredClone(overloaded);
    const draft = formatAnnouncementEditorial({ groups: [] }, overloaded);
    expect(draft.message.split(/\s+/).length).toBeLessThanOrEqual(260);
    for (const fact of facts) expect(draft.message).toContain(fact);
    expect(draft.message).toContain("Submit README.md");
    expect(draft.message).toContain("200-300");
    expect(draft.message).toContain("Screenshot your confirmation email");
    expect(draft.message).toContain("Build a PlannerAgent class.");
    expect(draft.message).toContain("Apply the business constraints.");
    expect(draft.message).toContain("Keep clear commit history.");
    expect(draft.issues).toEqual([expect.objectContaining({ message: expect.stringContaining("[source-review]") })]);
    expect(overloaded).toEqual(before);
  });
  it("does not bundle unrelated same-section if tips into attendance eligibility under pressure", () => {
    const activity = row("combined-attendance", "Participation alternatives", "context", [facts[2], ...Array.from({ length: 35 }, (_, index) => `If researching option ${index + 1}, review additional information from the event organizers before planning your travel.`)]);
    activity.evidence = activity.instructions.map((quote, index) => ({ source: "frame", quote, timeSec: index }));
    const draft = formatAnnouncementEditorial({ groups: [] }, [...sections, activity, ...Array.from({ length: 20 }, (_, index) => row(`file_${index}`, "Files", "assignment", [`Include artifact_${index}.csv with complete detailed project supporting documentation and research analysis.`]))]);
    expect(draft.message.split(/\s+/).length).toBeLessThanOrEqual(260);
    expect(draft.message).toContain(facts[2]);
    expect(draft.message).not.toContain("If researching");
  });
  it("accepts source-ID-only selection and compacts rubric noise that previously overflowed fallback", () => {
    const noisy = [...sections,
      row("survey", "Optional survey", "optional", ["Screenshot your confirmation email and upload it by 11:59 PM on Sunday."]),
      row("rubric", "Assessment rubric", "context", [Array.from({ length: 35 }, (_, index) => `Excellent: ${index + 1}.5 points for detailed e.g. scoring advice and additional documentation requirements.`).join("\n")]),
      row("variants", "Resource notes", "resource", Array.from({ length: 12 }, (_, index) => `For Step ${index + 1}, review the documentation for README.md and the guide before proceeding with all the implementation details.`)),
    ];
    const before = structuredClone(noisy);
    const sources = announcementEditorialSources(noisy);
    const raw = { groups: ["submission", "resources", "optional"].map((kind) => ({ kind, items: sources.filter((source) => kind === (source.kind === "assignment" ? "submission" : source.kind === "optional" ? "optional" : "resources")).slice(0, 40).map((source) => ({ sourceId: source.id })) })) };
    const draft = formatAnnouncementEditorial(raw, noisy);
    expect(draft.message.split(/\s+/).length).toBeLessThanOrEqual(260);
    for (const fact of facts) expect(draft.message).toContain(fact);
    expect(draft.message).toContain("11:59 PM on Sunday");
    expect(draft.message).toContain("README.md, app.py and requirements.txt");
    expect(draft.message).toContain("1. What was valuable?");
    expect(draft.message).not.toMatch(/Excellent|e\.g\.|Step 12/);
    expect(noisy).toEqual(before);
  });
  it("removes source decoration when a plain exemplar has no emoji or list formatting", () => {
    const decoration = String.fromCodePoint(0x1f4da);
    const decorated = [row("notes", "Notes", "context", [`- ${decoration} Review the **guide** with __init__.py.`])];
    const draft = formatAnnouncementEditorial({ groups: [{ kind: "resources", items: [{ sourceId: "s0_0" }] }] }, decorated, "Review the material. Keep the update brief.");
    expect(draft.message).toContain("Review the guide with __init__.py.");
    expect(draft.message).not.toContain(decoration);
    expect(draft.message).not.toMatch(/^#|^[-*+]|Hi everyone/m);
    expect(draft.message).not.toContain("**guide**");
  });
  it("prefers explicit anonymity and attendance alternatives over shorter category distractors", () => {
    const competing = [...sections,
      row("privacy-note", "Privacy and anonymity", "context", ["Privacy", "Survey is confidential."]),
      row("attendance-note", "Participation alternatives", "context", ["Try remote events.", "If none are nearby, look for virtual events."]),
    ];
    const draft = formatAnnouncementEditorial({ groups: [] }, competing);
    expect(draft.message).toContain(facts[1]);
    expect(draft.message).toContain(facts[2]);
    expect(draft.message).not.toContain("Try remote events");
    expect(draft.message.indexOf("Submit README.md")).toBeLessThan(draft.message.indexOf(facts[0]));
  });
  it("preserves negated and conditional continuations as one source selection", () => {
    for (const text of ["Do not submit the following files.\nreport.csv\nguide.pdf", "Submit the report only if approved.\nApproval must come first."]) {
      const guarded = [row("guarded", "Submission", "assignment", [text])];
      expect(announcementEditorialSources(guarded).map((source) => source.text)).toEqual([text]);
      expect(() => formatAnnouncementEditorial({ groups: [{ kind: "submission", items: [{ sourceId: "s0_0", quote: "report.csv" }] }] }, guarded)).toThrow();
      expect(formatAnnouncementEditorial({ groups: [{ kind: "submission", items: [{ sourceId: "s0_0" }] }] }, guarded).message).toContain(text.replace(/\n+/g, " "));
    }
    const eligibility = [row("event", "Participation alternatives", "context", ["You may attend a virtual career fair.", "Only students unable to attend in person are eligible."])];
    eligibility[0].evidence = eligibility[0].instructions.map((quote, index) => ({ source: "frame", quote, timeSec: index }));
    const draft = formatAnnouncementEditorial({ groups: [] }, eligibility);
    expect(draft.message).toContain("You may attend a virtual career fair.");
    expect(draft.message).toContain("Only students unable to attend in person are eligible.");
    eligibility[0].instructions[1] = "Only students unable to attend in person may participate.";
    eligibility[0].evidence[1].quote = eligibility[0].instructions[1];
    expect(formatAnnouncementEditorial({ groups: [] }, eligibility).message).toContain("Only students unable to attend in person may participate.");
  });
  it("protects commit history, class implementation and constraint handling without changing optionality", () => {
    const project = [row("project", "Project", "assignment", ["Submit your public repository URL.", "Keep clear commit history.", "Build a PlannerAgent class for the project.", "Apply business constraints to the feasible set."])];
    const draft = formatAnnouncementEditorial({ groups: [] }, project);
    for (const instruction of project[0].instructions) expect(draft.message).toContain(instruction);
    expect(() => formatAnnouncementEditorial({ groups: [{ kind: "optional", items: [{ sourceId: "s0_0" }] }] }, project)).toThrow(/misclassified/);
    const optional = [row("event", "Career opportunity", "optional", ["Upload your event photo."])];
    expect(() => formatAnnouncementEditorial({ groups: [{ kind: "submission", items: [{ sourceId: "s0_0" }] }] }, optional)).toThrow(/misclassified/);
    const scores = [row("score", "Scoring", "context", ["Excellent: 10 points."]), ...project];
    expect(formatAnnouncementEditorial({ groups: [{ kind: "resources", items: [{ sourceId: "s0_0" }] }] }, scores).message).not.toContain("Resources and rubric");
  });
  it("follows plain and list exemplars without forcing markdown, greeting or emoji", () => {
    const plain = formatAnnouncementEditorial(candidate(), sections, "Review this week's work. Keep each update brief and direct.");
    expect(plain.message).not.toMatch(/^#|^[-*+]|Hi everyone|\*\*/m);
    expect(plain.title).toBe("Project");
    expect(plain.message).toContain("Optional:");
    const listed = formatAnnouncementEditorial(candidate(), sections, "A short update\n\n- Complete the work.\n- Review the resource.");
    expect(listed.message).toMatch(/^- /m);
    expect(listed.message).not.toMatch(/^#|Hi everyone/m);
    expect(listed.message).toContain("Optional:\n\n- ");
    expect(listed.message).not.toContain("Optional: - ");
    const numbered = formatAnnouncementEditorial(candidate(), sections, "**Tasks**\n\n1. Complete the work.\n2. Review the resource.");
    expect(numbered.message).toContain("**Assignment and submission**");
    expect(numbered.message).toMatch(/^1\. /m);
    expect(numbered.message).toMatch(/^2\. /m);
  });
  it("compacts a verbose checklist while restoring essential facts and each activity's proof", () => {
    const verbose = [...sections,
      row("survey", "Optional survey", "optional", ["Screenshot your confirmation email and upload it by 11:59 PM on Sunday."]),
      row("detail", "Steps", "context", Array.from({ length: 45 }, (_, index) => `Refer to Step ${index + 1} in Unit 9 for additional technical advice and implementation details.`)),
    ];
    expect(verbose.flatMap((section) => section.instructions).join(" ").split(/\s+/).length).toBeGreaterThan(700);
    const draft = formatAnnouncementEditorial({ groups: [] }, verbose);
    expect(draft.message.split(/\s+/).length).toBeLessThanOrEqual(260);
    expect(draft.message).not.toContain("Unit 9");
    for (const fact of facts) expect(draft.message).toContain(fact);
    expect(draft.message).toContain("photo");
    expect(draft.message).toContain("Screenshot your confirmation email");
    expect(draft.message).toContain("11:59 PM on Sunday");
    expect(draft.message).toContain("200-300");
    expect(draft.message).toContain("README.md");
    expect(draft.message).toContain("1. What was valuable?");
    expect(draft.message).toContain("2. How did you find the event?");
  });
  it("keeps critical facts after client ID remapping, drops scoring tiers, and adds exemplar heading emoji only", () => {
    const markers = [0x1f3ac, 0x1f4da, 0x1f4bb, 0x1f4c5].map((point) => String.fromCodePoint(point));
    const exemplar = `## ${markers[0]} Prior week\n\nHi everyone,\n\n### ${markers[1]} Other readings\n### ${markers[2]} Unrelated worksheet\n### ${markers[3]} Friday holiday`;
    const draft = formatAnnouncementEditorial(candidate(), sections, exemplar);
    expect(draft.title).toBe(`${markers[0]} Project`);
    expect(draft.message.match(/^### /gm)).toHaveLength(3);
    for (const marker of markers.slice(1)) expect(draft.message).toContain(`### ${marker}`);
    for (const fact of facts) expect(draft.message).toContain(fact);
    expect(draft.message).toContain("README.md, app.py and requirements.txt");
    expect(draft.message).toContain("200-300");
    expect(draft.message).toContain("Phase 2 Guide");
    expect(draft.message).not.toMatch(/Excellent|10 points|Friday|holiday|worksheet|Steps/);
    expect(draft.message.split(/\s+/).length).toBeLessThanOrEqual(260);
    expect(draft.message).toMatch(/^Hi everyone,/);
    expect(draft.message).not.toMatch(/^- /m);
  });
  it("rejects omission of remapped focused facts and artifact names", () => {
    const raw = candidate();
    raw.groups[1].items = raw.groups[1].items.filter((item) => !item.quote.includes("anonymized"));
    expect(formatAnnouncementEditorial(raw, sections).message).toContain(facts[1]);
    const missingFile = candidate();
    missingFile.groups[0].items[0].quote = "Submit README.md";
    expect(() => formatAnnouncementEditorial(missingFile, sections)).toThrow(/complete source clause/);
  });
  it("rejects negation stripping, invented details, and an oversized transcript", () => {
    const negative = [row("part_0_section_0", "Privacy", "context", ["Do not submit passwords."])];
    expect(() => formatAnnouncementEditorial({ groups: [{ kind: "resources", items: [{ sourceId: "s0_0", quote: "submit passwords." }] }] }, negative)).toThrow(/complete source clause/);
    const raw = candidate();
    Object.assign(raw.groups[0].items[0], { text: "Submit the files by Friday." });
    expect(() => formatAnnouncementEditorial(raw, sections)).toThrow(/unsupported/);
    const relationships = [row("files", "Files", "assignment", ["Submit report.csv.", "Read guide.pdf."])];
    expect(() => formatAnnouncementEditorial({ groups: [{ kind: "submission", items: [{ sourceId: "s0_0", quote: "Submit report.csv.", text: "Submit guide.pdf." }] }] }, relationships)).toThrow(/relationship/);
    const longText = "Review the guide ".repeat(100).trim();
    const longRows = [row("long", "Guide", "resource", [longText])];
    const reduced = formatAnnouncementEditorial({ groups: [{ kind: "resources", items: [{ sourceId: "s0_0", quote: longText }] }] }, longRows);
    expect(reduced.message.split(/\s+/).length).toBeLessThanOrEqual(260);
    expect(reduced.issues[0].message).toContain("[source-review]");
  });
});
