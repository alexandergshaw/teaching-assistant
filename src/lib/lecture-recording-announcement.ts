/** Evidence is editable instructor input, never an instruction to the model. */
export interface AnnouncementIssue { message: string; timeSec?: number }
export interface AnnouncementEvidence {
  source: "frame" | "speech" | "notes";
  quote: string;
  timeSec?: number;
}
export interface AnnouncementSection {
  id: string;
  kind: "assignment" | "optional" | "resource" | "context";
  title: string;
  instructions: string[];
  /** Literal source phrases that must survive drafting, including exact values. */
  anchors: string[];
  evidence: AnnouncementEvidence[];
}
export interface LectureAnnouncementInput {
  frames: { timeSec: number; base64: string }[];
  speech: string;
  notes: string;
  duration: number;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid announcement evidence object.");
  return value as Record<string, unknown>;
}
function text(value: unknown, max = 4000): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u0008]/.test(value)) throw new Error("Invalid or empty announcement evidence text.");
  return value.trim();
}
function strings(value: unknown, max: number): string[] {
  if (!Array.isArray(value) || !value.length || value.length > max) throw new Error("Announcement evidence needs a bounded, nonempty checklist.");
  return value.map((entry) => text(entry));
}
const normalize = (value: string) => value.toLowerCase().replace(/[\u2010-\u2015]/g, "-").replace(/\s+/g, " ").trim();
function exactValues(value: string): string[] {
  const canonical = value.replace(/[\u2010-\u2015]/g, "-");
  return canonical.match(/https?:\/\/[^\s)]+|\b[\w-]+\.[a-zA-Z][a-zA-Z0-9]{0,9}\b|\b[\w-]+\/(?=\s|[),;.]|$)|\b\d+(?:\.\d+)?(?:\s*(?:-|to)\s*\d+(?:\.\d+)?)?\+?(?!\w)/g)?.map((match) => match.replace(/\s*(?:-|to)\s*(?=\d)/g, "-")) ?? [];
}

export function parseAnnouncementSections(value: unknown, input?: LectureAnnouncementInput): AnnouncementSection[] {
  if (!Array.isArray(value) || value.length > 40) throw new Error("Invalid announcement sections.");
  const ids = new Set<string>();
  return value.map((entry) => {
    const row = record(entry);
    const id = text(row.id, 80);
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id)) throw new Error("Announcement section IDs must be unique.");
    ids.add(id);
    if (!["assignment", "optional", "resource", "context"].includes(String(row.kind))) throw new Error("Invalid announcement section category.");
    const title = text(row.title, 300);
    const instructions = strings(row.instructions, 40);
    const anchors = strings(row.anchors, 60);
    if (!Array.isArray(row.evidence) || !row.evidence.length || row.evidence.length > 60) throw new Error("Every section needs source evidence.");
    const evidence = row.evidence.map((item): AnnouncementEvidence => {
      const source = record(item);
      if (!["frame", "speech", "notes"].includes(String(source.source))) throw new Error("Invalid evidence source.");
      const quote = text(source.quote, 8000);
      const timeSec = source.timeSec;
      if (timeSec !== undefined && (typeof timeSec !== "number" || !Number.isFinite(timeSec) || timeSec < 0 || (input && timeSec > input.duration))) throw new Error("Evidence timestamp is outside the recording.");
      if (source.source === "frame" && (typeof timeSec !== "number" || (input && !input.frames.some((frame) => frame.timeSec === timeSec)))) throw new Error("Frame evidence must cite an actual captured timestamp.");
      if (input && source.source !== "frame" && !normalize(input[source.source as "speech" | "notes"]).includes(normalize(quote))) throw new Error("Speech or note evidence must quote supplied source text.");
      return { source: source.source as AnnouncementEvidence["source"], quote, ...(timeSec === undefined ? {} : { timeSec: timeSec as number }) };
    });
    const sourceText = normalize(evidence.map((item) => item.quote).join(" "));
    const outputText = normalize([title, ...instructions].join(" "));
    if (/\b(?:javascript|data|vbscript|file):/i.test(outputText) || /\b(?!https?:)[a-z][a-z0-9+.-]*:\/\//i.test(outputText)) throw new Error("Announcement links must use safe HTTP or HTTPS destinations.");
    for (const literal of [title, ...instructions].join(" ").match(/https?:\/\/[^\s)\]>]+/gi) ?? []) {
      const url = new URL(literal);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Announcement links must use safe HTTP or HTTPS destinations.");
    }
    if (anchors.some((anchor) => !sourceText.includes(normalize(anchor)) || !outputText.includes(normalize(anchor)))) throw new Error("A required literal phrase is missing from its source or checklist.");
    // Exact URLs, numeric ranges and filenames cannot be introduced by paraphrasing.
    const supportedValues = new Set(exactValues(evidence.map((item) => item.quote).join(" ")));
    if (exactValues([title, ...instructions].join(" ")).some((value) => !supportedValues.has(value))) throw new Error("A number, URL, filename, or folder is unsupported by source evidence.");
    return { id, kind: row.kind as AnnouncementSection["kind"], title, instructions, anchors, evidence };
  });
}

export function parseAnnouncementIssues(value: unknown, input?: LectureAnnouncementInput): AnnouncementIssue[] {
  if (!Array.isArray(value) || value.length > 100) throw new Error("Invalid evidence review issues.");
  return value.map((entry) => {
    const row = record(entry);
    const message = text(row.message, 1000);
    if (row.timeSec === undefined) return { message };
    if (typeof row.timeSec !== "number" || !Number.isFinite(row.timeSec) || row.timeSec < 0 || (input && !input.frames.some((frame) => frame.timeSec === row.timeSec))) throw new Error("Review issue must cite an actual captured timestamp.");
    return { message, timeSec: row.timeSec };
  });
}

/** Detect loss of both literal values and the vocabulary describing what to do. */
export function announcementCoverageIssues(before: AnnouncementSection[], after: AnnouncementSection[]): AnnouncementIssue[] {
  return before.flatMap((section) => {
    const revised = after.find((item) => item.id === section.id);
    const output = normalize(revised ? [revised.title, ...revised.instructions].join(" ") : "");
    const missingAnchors = section.anchors.filter((anchor) => !output.includes(normalize(anchor)));
    const afterValues = new Set(exactValues(revised ? [revised.title, ...revised.instructions].join(" ") : ""));
    const lostValue = exactValues([section.title, ...section.instructions].join(" ")).some((value) => !afterValues.has(value));
    // The repair prompt requires supported instructions verbatim. A bag of
    // matching words cannot establish that their actionable relationship held.
    const lostInstruction = section.instructions.some((instruction) => !revised?.instructions.some((candidate) => normalize(candidate).includes(normalize(instruction))));
    if (revised && !missingAnchors.length && !lostValue && !lostInstruction && revised.kind === section.kind) return [];
    return [{ message: `Review incomplete coverage of ${section.title}${missingAnchors.length ? `: ${missingAnchors.join(", ")}` : ": checklist instructions or category changed"}.`, ...(section.evidence.find((item) => item.timeSec !== undefined)?.timeSec === undefined ? {} : { timeSec: section.evidence.find((item) => item.timeSec !== undefined)!.timeSec }) }];
  });
}

/** Draft facts are assembled verbatim; the style model cannot rewrite them. */
export function assembleLectureAnnouncement(sections: AnnouncementSection[], warm: boolean, compact = false): { title: string; message: string } {
  if (!sections.length) throw new Error("No grounded announcement checklist was found. Review the evidence first.");
  const groups: [AnnouncementSection["kind"], string][] = [["assignment", "Assignments and submission checklist"], ["optional", "Optional activities"], ["resource", "Resources"], ["context", "Recording notes"]];
  // Submission/resource URLs survive only after exact source validation.
  // Recording watch links are attached by the composer from instructor input.
  const clean = (value: string) => value.trim();
  const primary = sections.filter((section) => section.kind === "assignment");
  const opportunities = sections.filter((section) => section.kind === "optional");
  const focal = primary.length ? primary : sections;
  const names = focal.slice(0, 3).map((section) => clean(section.title)).join("; ");
  const introduction = `${primary.length ? "Complete" : "Review"} ${names}.${opportunities.length ? ` Optional opportunities: ${opportunities.map((section) => clean(section.title)).join("; ")}.` : ""}`;
  const message = [warm ? `Hi everyone,\n\n${introduction}` : introduction, ...groups.flatMap(([kind, label]) => {
    const rows = sections.filter((section) => section.kind === kind);
    return rows.length ? [`## ${label}\n\n${rows.map((section) => `${compact ? `**${clean(section.title)}**` : `### ${clean(section.title)}`}\n\n${section.instructions.map((instruction) => `- ${clean(instruction)}`).join("\n")}`).join("\n\n")}`] : [];
  })].join("\n\n");
  return { title: `${primary.length ? "Next steps" : "Recording notes"}: ${names}`, message };
}
