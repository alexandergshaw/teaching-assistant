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
  return { groups: ["submission", "resources", "optional"].map((kind) => ({ kind, items: sources.filter((source) => kind === (source.kind === "assignment" ? "submission" : source.kind === "optional" || source.title === "Participation alternatives" ? "optional" : "resources")).map((source) => ({ sourceId: source.id, quote: source.text })) })) };
}
describe("concise recording announcement editorial formatter", () => {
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
    const raw = { groups: ["submission", "resources", "optional"].map((kind) => ({ kind, items: sources.filter((source) => kind === (source.kind === "assignment" ? "submission" : source.kind === "optional" || source.title === "Participation alternatives" ? "optional" : "resources")).slice(0, 40).map((source) => ({ sourceId: source.id })) })) };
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
