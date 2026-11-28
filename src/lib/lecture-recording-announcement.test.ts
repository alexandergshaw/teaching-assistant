import { describe, expect, it } from "vitest";
import { announcementCoverageIssues, assembleLectureAnnouncement, parseAnnouncementSections, recoverAnnouncementSections, announcementFrameWindows, mergeAnnouncementWindows, type AnnouncementSection } from "./lecture-recording-announcement";

const section = (): AnnouncementSection => ({
  id: "project", kind: "assignment", title: "Planning project",
  instructions: ["Submit model.ipynb and README.md to the public repository.", "Include 4+ images and a 150-250-word reflection explaining the scenario test and nontechnical communication."],
  anchors: ["model.ipynb", "README.md", "4+", "150-250", "scenario test", "nontechnical communication"],
  evidence: [{ source: "frame", timeSec: 3, quote: "Planning project\nSubmit model.ipynb and README.md to the public repository.\nInclude 4+ images and a 150-250-word reflection explaining the scenario test and nontechnical communication." }],
});

describe("recording announcement fact coverage", () => {
  it("covers every short-recording frame exactly once in chronological windows of at most eight", () => {
    const input = { duration: 30, frames: Array.from({ length: 24 }, (_, index) => ({ timeSec: index, base64: "" })), speech: "", notes: "" };
    const windows = announcementFrameWindows(input);
    expect(windows.map((window) => window.length)).toEqual([8, 8, 8]);
    expect(windows.flat()).toEqual(Array.from({ length: 24 }, (_, index) => index + 1));
    expect(announcementFrameWindows({ ...input, duration: 180 })).toHaveLength(1);
    expect(announcementFrameWindows({ ...input, frames: [] })).toEqual([[]]);
  });
  it("merges same-topic literal duplicates and flags conflicting exact values without contradictory copy", () => {
    const first = { ...section(), instructions: ["Upload 4 images."], anchors: ["4"], evidence: [{ source: "frame" as const, timeSec: 1, quote: "Upload 4 images." }] };
    const second = { ...first, instructions: ["Upload 14 images."], anchors: ["14"], evidence: [{ source: "frame" as const, timeSec: 9, quote: "Upload 14 images." }] };
    const merged = mergeAnnouncementWindows([{ sections: [first], issues: [] }, { sections: [first, second], issues: [] }]);
    expect(merged.sections).toHaveLength(1);
    expect(merged.sections[0].instructions).toEqual(["Upload 4 images."]);
    expect(merged.issues).toContainEqual(expect.objectContaining({ timeSec: 9, message: expect.stringContaining("[conflict]") }));
  });
  it("keeps distinct filenames/folders/URL subjects and prioritizes supporting quotes under the cap", () => {
    const first: AnnouncementSection = { id: "files", kind: "assignment", title: "Project files", instructions: ["Submit first.csv."], anchors: ["first.csv"], evidence: [...Array.from({ length: 59 }, (_, index) => ({ source: "frame" as const, timeSec: index, quote: `Context first ${index}` })), { source: "frame", timeSec: 59, quote: "Submit first.csv." }] };
    const second: AnnouncementSection = { ...first, instructions: ["Submit second.csv."], anchors: ["second.csv"], evidence: [...Array.from({ length: 59 }, (_, index) => ({ source: "frame" as const, timeSec: 60 + index, quote: `Context second ${index}` })), { source: "frame", timeSec: 119, quote: "Submit second.csv." }] };
    const merged = mergeAnnouncementWindows([{ sections: [first], issues: [] }, { sections: [second], issues: [] }]);
    expect(merged.sections[0].instructions).toEqual(["Submit first.csv.", "Submit second.csv."]);
    expect(merged.sections[0].evidence).toHaveLength(60);
    expect(() => parseAnnouncementSections(merged.sections)).not.toThrow();
    expect(merged.issues.some((issue) => issue.message.includes("[conflict]"))).toBe(false);
    expect(merged.issues.some((issue) => issue.message.includes("[coverage]"))).toBe(true);
  });
  it("flags changed filename capitalization before deduplicating normalized instructions", () => {
    const first: AnnouncementSection = { id: "files", kind: "assignment", title: "Project files", instructions: ["Submit README.md."], anchors: ["README.md"], evidence: [{ source: "frame", timeSec: 1, quote: "Submit README.md." }] };
    const second: AnnouncementSection = { ...first, instructions: ["Submit readme.md."], anchors: ["readme.md"], evidence: [{ source: "frame", timeSec: 2, quote: "Submit readme.md." }] };
    const merged = mergeAnnouncementWindows([{ sections: [first], issues: [] }, { sections: [second], issues: [] }]);
    expect(merged.issues).toContainEqual(expect.objectContaining({ timeSec: 2, message: expect.stringContaining("capitalization") }));
  });
  it("retains inline submission headers, file bullets and numbered reflection questions", () => {
    const quote = "Submit your public repository URL containing: • planner.ipynb • assets/ • screenshots/ (6+) • NOTES.md\n3. Take an event photo 4. Write a 180-280 word reflection answering: 1. What helped your learning? 2. What would you change? 3. How did you discover the event?";
    const recovered = recoverAnnouncementSections([{ id: "checklist", kind: "assignment", title: "Planning submission", instructions: ["planner.ipynb"], anchors: ["planner.ipynb"], evidence: [{ source: "notes", quote }] }], { duration: 10, frames: [], speech: "", notes: quote });
    const instructions = recovered.sections[0].instructions;
    expect(instructions).toContain("Submit your public repository URL containing:");
    expect(instructions).toContain("assets/");
    expect(instructions).toContain("screenshots/ (6+)");
    expect(instructions).toContain("1. What helped your learning?");
    expect(instructions).toContain("2. What would you change?");
    expect(instructions).toContain("3. How did you discover the event?");
  });
  it("preserves negated grouped directives and does not split versions or decimal quantities", () => {
    const quote = "Do not upload the following: • passwords • private keys";
    const recovered = recoverAnnouncementSections([{ id: "privacy", kind: "assignment", title: "Privacy", instructions: ["passwords"], anchors: ["passwords"], evidence: [{ source: "notes", quote }] }], { duration: 10, frames: [], speech: "", notes: quote });
    expect(recovered.sections[0].instructions).toEqual([quote]);
    const versions = "Use Python 3.11 and package v2.4. Keep file model.v2.ipynb unchanged.";
    const versionResult = recoverAnnouncementSections([{ id: "versions", kind: "assignment", title: "Version requirements", instructions: [versions], anchors: ["Python"], evidence: [{ source: "notes", quote: versions }] }], { duration: 10, frames: [], speech: "", notes: versions });
    expect(versionResult.sections[0].instructions).toEqual([versions]);
  });
  it("preserves negation rather than accepting a suffix that inverts an instruction", () => {
    const quote = "Do not submit passwords.";
    const recovered = recoverAnnouncementSections([{ id: "privacy", title: "Submission privacy", kind: "assignment", instructions: ["submit passwords."], anchors: ["passwords"], evidence: [{ source: "notes", quote }] }], { duration: 10, frames: [], speech: "", notes: quote });
    expect(recovered.sections[0].instructions).toEqual([quote]);
    expect(recovered.issues).toEqual(expect.arrayContaining([expect.objectContaining({ message: expect.stringContaining("[literal-source]") })]));
  });
  it("maps integer frame IDs and narrow unambiguous rounding to actual captured times", () => {
    const input = { duration: 20, frames: [{ timeSec: 12.934, base64: "" }], speech: "", notes: "" };
    const raw = { ...section(), evidence: [{ source: "frame", frameId: 1, quote: section().evidence[0].quote }] };
    expect(recoverAnnouncementSections([raw], input).sections[0].evidence[0].timeSec).toBe(12.934);
    expect(recoverAnnouncementSections([{ ...raw, evidence: [{ source: "frame", timeSec: 12.9, quote: section().evidence[0].quote }] }], input).sections[0].evidence[0].timeSec).toBe(12.934);
    expect(recoverAnnouncementSections([{ ...raw, evidence: [{ source: "frame", frameId: 99, quote: section().evidence[0].quote }] }], input).sections).toEqual([]);
  });
  it("assembles source-native action lines when a model paraphrase is unsupported", () => {
    const quote = "Upload the event photo.\nWrite a 170–270-word reflection.\nExplain what helped and what you would change.";
    const recovered = recoverAnnouncementSections([{ id: "event", title: "Event reflection", kind: "assignment", instructions: ["Supply an engaging narrative assessment of your experience."], anchors: ["unrelated generated anchor"], evidence: [{ source: "notes", quote }] }], { duration: 10, frames: [], speech: "", notes: quote });
    expect(recovered.sections[0].instructions).toEqual(quote.split("\n"));
    expect(assembleLectureAnnouncement(recovered.sections, false).message).not.toContain("engaging narrative");
  });
  it.each(["Career activity", "Extra Credit Career activity"])("recognizes an isolated leading extra-credit marker for %s", (title) => {
    const quote = "EXTRA CREDIT\nCareer activity\nUpload the event photo.";
    const recovered = recoverAnnouncementSections([{ id: "event", title, kind: "assignment", instructions: ["Upload the event photo."], anchors: ["event photo"], evidence: [{ source: "notes", quote }] }], { duration: 10, frames: [], speech: "", notes: quote });
    expect(recovered.sections[0].kind).toBe("optional");
    const negative = recoverAnnouncementSections([{ id: "event", title: "Not extra credit: Career activity", kind: "assignment", instructions: ["Upload the event photo."], anchors: ["event photo"], evidence: [{ source: "notes", quote }] }], { duration: 10, frames: [], speech: "", notes: quote });
    expect(negative.sections[0].kind).toBe("assignment");
  });
  it("retains supported checklist members when one line or model anchor is unsupported", () => {
    const candidate = section();
    candidate.instructions.push("Submit an invented 999-word essay.");
    candidate.anchors.push("not present in source");
    const recovered = recoverAnnouncementSections([candidate], { duration: 10, frames: [{ timeSec: 3, base64: "" }], notes: "", speech: "" });
    expect(recovered.sections[0].instructions).toEqual(section().instructions);
    expect(recovered.issues).toEqual(expect.arrayContaining([expect.objectContaining({ timeSec: 3, message: expect.stringContaining("[literal-source]") }), expect.objectContaining({ timeSec: 3, message: expect.stringContaining("[anchor]") })]));
  });

  it("retains range, plus count, virtual alternative and question prompts as optional", () => {
    const instruction = "Upload 5+ photos and a 200–300-word reflection; virtual participation is acceptable. Explain what was valuable and how you found the event.";
    const lines = instruction.split(/(?<=\.)\s+/);
    const quote = `EXTRA CREDIT\n${lines.join("\n")}`;
    const recovered = recoverAnnouncementSections([{ id: "event", title: "EXTRA CREDIT: Community event", kind: "assignment", instructions: lines, anchors: ["200-300"], evidence: [{ source: "notes", quote }] }], { duration: 10, frames: [], speech: "", notes: quote });
    expect(recovered.sections[0]).toMatchObject({ kind: "optional", instructions: lines });
    for (const line of lines) expect(assembleLectureAnnouncement(recovered.sections, false).message).toContain(line);
  });
  it.each(["Community event (Extra Credit)", "Community event [Optional]"])("scopes optional title metadata for %s", (title) => {
    const quote = "Upload the event photo. This also discusses extra credit opportunities elsewhere.";
    const recovered = recoverAnnouncementSections([{ id: "event", title, kind: "assignment", instructions: ["Upload the event photo."], anchors: ["event photo"], evidence: [{ source: "notes", quote }] }], { duration: 10, frames: [], speech: "", notes: quote });
    expect(recovered.sections[0].kind).toBe("optional");
    const required = recoverAnnouncementSections([{ id: "event", title: "Required event", kind: "assignment", instructions: ["Upload the event photo."], anchors: ["event photo"], evidence: [{ source: "notes", quote }] }], { duration: 10, frames: [], speech: "", notes: quote });
    expect(required.sections[0].kind).toBe("assignment");
  });

  it("reports rather than silently restoring initial instructions omitted by the audit", () => {
    const original = section();
    const audited = { ...section(), instructions: [section().instructions[1]], anchors: ["4+", "150-250"] };
    expect(announcementCoverageIssues([original], [audited])).toHaveLength(1);
  });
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
