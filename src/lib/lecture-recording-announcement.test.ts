import { describe, expect, it } from "vitest";
import { announcementCoverageIssues, assembleLectureAnnouncement, parseAnnouncementSections, type AnnouncementSection } from "./lecture-recording-announcement";

const section = (): AnnouncementSection => ({
  id: "project", kind: "assignment", title: "Planning project",
  instructions: ["Submit model.ipynb and README.md to the public repository.", "Include 4+ images and a 150-250-word reflection explaining the scenario test and nontechnical communication."],
  anchors: ["model.ipynb", "README.md", "4+", "150-250", "scenario test", "nontechnical communication"],
  evidence: [{ source: "frame", timeSec: 3, quote: "Planning project: Submit model.ipynb and README.md to the public repository. Include 4+ images and a 150-250-word reflection explaining the scenario test and nontechnical communication." }],
});

describe("recording announcement fact coverage", () => {
  it("preserves every instruction, exact range and named resource in the assembled draft", () => {
    const project = section();
    const resource: AnnouncementSection = { id: "guide", kind: "resource", title: "Resource: Planning Guide", instructions: ["Review Planning Guide before submitting."], anchors: ["Planning Guide"], evidence: [{ source: "notes", quote: "Review Planning Guide before submitting." }] };
    const optional: AnnouncementSection = { ...resource, id: "optional", kind: "optional", title: "Optional review" };
    const parsed = parseAnnouncementSections([project, resource, optional]);
    const draft = assembleLectureAnnouncement(parsed, true);
    expect(draft.title).toBe("Next steps: Planning project");
    expect(draft.message).toContain("Complete Planning project. Optional opportunities: Optional review.");
    for (const instruction of project.instructions) expect(draft.message).toContain(instruction);
    expect(draft.message).toContain("## Resources");
    expect(draft.message).toContain("## Optional activities");
    expect(draft.message).not.toMatch(/https?:|deadline|Thanksgiving|Campuswire/);
  });

  it.each([
    ["deleted filename", (s: AnnouncementSection) => { s.instructions[0] = "Submit the project."; }],
    ["deleted range", (s: AnnouncementSection) => { s.instructions[1] = "Include images and a reflection."; }],
    ["lost semantic requirement", (s: AnnouncementSection) => { s.instructions[1] = "Include 4+ images and a 150-250-word reflection."; s.anchors = ["4+", "150-250"]; }],
    ["optional reassignment", (s: AnnouncementSection) => { s.kind = "optional"; }],
  ] as const)("reports %s with its recording timestamp", (_, mutate) => {
    const revised = section();
    mutate(revised);
    expect(announcementCoverageIssues([section()], [revised])).toEqual([expect.objectContaining({ timeSec: 3 })]);
  });

  it("rejects empty, weak, unsupported, and invalid timestamp evidence", () => {
    expect(() => assembleLectureAnnouncement([], false)).toThrow(/No grounded/);
    expect(() => parseAnnouncementSections([{ ...section(), instructions: [] }])).toThrow();
    expect(() => parseAnnouncementSections([{ ...section(), evidence: [] }])).toThrow();
    expect(() => parseAnnouncementSections([{ ...section(), instructions: [...section().instructions, "Due 2028 at https://invented.example/project"] }])).toThrow(/unsupported/);
    expect(() => parseAnnouncementSections([section()], { duration: 10, frames: [{ timeSec: 2, base64: "" }], speech: "", notes: "" })).toThrow(/actual captured timestamp/);
    expect(() => parseAnnouncementSections([{ ...section(), evidence: [{ source: "notes", quote: "Invented notes" }] }], { duration: 10, frames: [], speech: "", notes: "Real notes" })).toThrow(/quote supplied/);
  });

  it("protects exact values independently of weak model anchors", () => {
    const original = section();
    original.anchors = ["Planning project"];
    const revised = structuredClone(original);
    revised.instructions[0] = revised.instructions[0].replace("model.ipynb and ", "");
    expect(announcementCoverageIssues([original], [revised])).toHaveLength(1);
    const counts: AnnouncementSection = { id: "count", kind: "assignment", title: "Images", instructions: ["Upload 5 images."], anchors: ["images"], evidence: [{ source: "notes", quote: "Upload 15 images." }] };
    expect(() => parseAnnouncementSections([counts])).toThrow(/unsupported/);
    counts.evidence[0].quote = "Upload 5+ images.";
    expect(() => parseAnnouncementSections([counts])).toThrow(/unsupported/);
    const changedCase = section();
    changedCase.instructions[0] = changedCase.instructions[0].replace("README.md", "readme.md");
    changedCase.anchors = ["model.ipynb"];
    expect(() => parseAnnouncementSections([changedCase])).toThrow(/unsupported/);
  });

  it("rejects detached matching tokens that lose the actionable relationship", () => {
    const original = section();
    const revised = structuredClone(original);
    revised.instructions[0] = "model.ipynb README.md public repository Submit and the to.";
    expect(announcementCoverageIssues([original], [revised])).toEqual([expect.objectContaining({ timeSec: 3 })]);
  });

  it("preserves an exact grounded submission destination without leaving a dangling instruction", () => {
    const instruction = "Submit your repository at https://forms.example.edu/submit";
    const sections = parseAnnouncementSections([{ id: "submit", kind: "assignment", title: "Repository submission", instructions: [instruction], anchors: ["https://forms.example.edu/submit"], evidence: [{ source: "notes", quote: instruction }] }]);
    expect(assembleLectureAnnouncement(sections, false).message).toContain(instruction);
    expect(() => parseAnnouncementSections([{ ...sections[0], instructions: ["Submit your repository at https://invented.example/submit"] }])).toThrow();
  });
});
