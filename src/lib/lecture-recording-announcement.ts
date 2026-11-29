import { REQUIRED_MINIMUM_TITLE } from "./lecture-recording-announcement-minimums";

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
  frames: { timeSec: number; base64: string; openingDetail?: true }[];
  speech: string;
  notes: string;
  duration: number;
}
export function announcementFrameWindows(input: LectureAnnouncementInput): number[][] {
  const ids = input.frames.map((_, index) => index + 1);
  if (input.duration > 120 || ids.length <= 12) return [ids];
  ids.sort((left, right) => input.frames[left - 1].timeSec - input.frames[right - 1].timeSec);
  return Array.from({ length: Math.ceil(ids.length / 8) }, (_, index) => ids.slice(index * 8, index * 8 + 8));
}

export function mergeAnnouncementWindows(windows: { sections: AnnouncementSection[]; issues: AnnouncementIssue[] }[]): { sections: AnnouncementSection[]; issues: AnnouncementIssue[] } {
  const sections: AnnouncementSection[] = [];
  const issues = windows.flatMap((window) => window.issues);
  for (const window of windows) for (const row of window.sections) {
    const existing = sections.find((section) => normalize(section.title) === normalize(row.title));
    if (!existing) {
      const duplicateId = sections.some((section) => section.id === row.id);
      sections.push({ ...row, id: duplicateId ? `${row.id.slice(0, 65)}_window_${sections.length + 1}` : row.id, instructions: [...row.instructions], anchors: [...row.anchors], evidence: [...row.evidence] });
      continue;
    }
    if (existing.kind !== row.kind) {
      issues.push({ message: `[conflict] ${row.title}: windows disagree on the activity category; confirm whether this is required or optional.`, ...(row.evidence.find((item) => item.timeSec !== undefined)?.timeSec === undefined ? {} : { timeSec: row.evidence.find((item) => item.timeSec !== undefined)!.timeSec }) });
      if (row.kind === "optional") existing.kind = "optional";
    }
    for (const instruction of row.instructions) {
      if (existing.instructions.some((item) => literalLine(item) === literalLine(instruction) && exactValues(item).join("|") === exactValues(instruction).join("|"))) continue;
      const pattern = (value: string) => {
        let result = normalize(value);
        for (const literal of exactValues(value).filter((token) => /^\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\+?$/.test(token))) result = result.replace(new RegExp(`(?<![a-z0-9_./])${normalize(literal).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9_./])`, "g"), "#");
        return result.replace(/[^a-z# ]/g, "").replace(/\s+/g, " ").trim();
      };
      const subjects = (value: string) => exactValues(value).filter((token) => !/^\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\+?$/.test(token)).join("|");
      const sameCommand = existing.instructions.find((item) => subjects(item) === subjects(instruction) && pattern(item) === pattern(instruction) && pattern(item).split(" ").filter((word) => word !== "#").length >= 2);
      if (existing.instructions.some((item) => subjects(item) && normalize(subjects(item)) === normalize(subjects(instruction)) && subjects(item) !== subjects(instruction))) issues.push({ message: `[conflict] ${row.title}: source windows use different filename/path capitalization; confirm the exact required spelling.`, ...(row.evidence.find((item) => item.timeSec !== undefined)?.timeSec === undefined ? {} : { timeSec: row.evidence.find((item) => item.timeSec !== undefined)!.timeSec }) });
      if (sameCommand && exactValues(sameCommand).join("|") !== exactValues(instruction).join("|")) {
        issues.push({ message: `[conflict] ${row.title}: source windows disagree on an exact value in the same instruction. The first quoted value was retained; confirm the source before posting.`, ...(row.evidence.find((item) => item.timeSec !== undefined)?.timeSec === undefined ? {} : { timeSec: row.evidence.find((item) => item.timeSec !== undefined)!.timeSec }) });
        continue;
      }
      if (existing.instructions.length < 40) existing.instructions.push(instruction);
      else issues.push({ message: `[coverage] ${row.title}: merged checklist exceeded 40 lines; review remaining source details.` });
    }
    const combinedEvidence = [...new Map([...existing.evidence, ...row.evidence].map((item) => [`${item.source}:${item.timeSec}:${item.quote}`, item])).values()];
    const supportingEvidence = existing.instructions.map((instruction) => combinedEvidence.find((item) => existing.title === REQUIRED_MINIMUM_TITLE
      ? normalize(item.quote).includes(normalize(instruction))
      : sourceLines(item.quote).some((line) => literalLine(line) === literalLine(instruction)))).filter((item): item is AnnouncementEvidence => !!item);
    const titleEvidence = combinedEvidence.find((item) => normalize(item.quote).includes(normalize(existing.title))) ?? combinedEvidence.find((item) => exactValues(existing.title).every((value) => exactValues(item.quote).includes(value)));
    existing.evidence = [...new Set([...(titleEvidence ? [titleEvidence] : []), ...supportingEvidence, ...combinedEvidence])].slice(0, 60);
    if (combinedEvidence.length > 60) issues.push({ message: `[coverage] ${row.title}: repeated source quotes exceeded the evidence limit; quotes supporting retained checklist lines were prioritized.` });
    const retainedSource = normalize(existing.evidence.map((item) => item.quote).join(" "));
    existing.anchors = [...new Set([...existing.anchors, ...row.anchors])].filter((anchor) => normalize(`${existing.title} ${existing.instructions.join(" ")}`).includes(normalize(anchor)) && retainedSource.includes(normalize(anchor))).slice(0, 60);
  }
  if (sections.length > 40) issues.push({ message: "[coverage] More than 40 distinct items were found; remaining items need instructor review." });
  const minimums = sections.find((section) => section.title === REQUIRED_MINIMUM_TITLE);
  const retained = sections.slice(0, 40);
  if (minimums && !retained.includes(minimums)) retained[retained.length - 1] = minimums;
  return { sections: retained, issues };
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
const normalize = (value: string) => value.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015]/g, "-").replace(/\s+/g, " ").trim();
function exactValues(value: string): string[] {
  const canonical = value.replace(/[\u2010-\u2015]/g, "-");
  return canonical.match(/https?:\/\/[^\s)]+|\b[\w-]+\.[a-zA-Z][a-zA-Z0-9]{0,9}\b|\b[\w-]+\/(?=\s|[),;.]|$)|\b\d+(?:\.\d+)?(?:\s*(?:-|to)\s*\d+(?:\.\d+)?)?\+?(?!\w)/g)?.map((match) => match.replace(/\s*(?:-|to)\s*(?=\d)/g, "-")) ?? [];
}
function sourceLines(value: string): string[] {
  // Keep a negated directive and its entire following list together, so its
  // children can never become standalone positive submission instructions.
  if (/\b(?:not|never|no|cannot)\b|\b(?:don't|can't)\b/i.test(value)) return [value.trim()].filter(Boolean);
  const numbered = value.replace(/(^|\s)(\d+[.)])\s+(?=[A-Z])/g, (match, space: string, number: string, offset: number) => {
    const preceding = value.slice(0, offset);
    return /\b(?:version|release|python|v)\s*$/i.test(preceding) ? match : `${space}\n${number} `;
  });
  return numbered.split(/\r?\n|\s*[\u2022\u25cf\u25aa\u25e6]\s*/).map((line) => line.trim()).filter(Boolean);
}
const literalLine = (value: string) => normalize(value).replace(/^(?:[-*\u2022]|\d+[.)])\s+/, "").replace(/[.!?]$/, "");
function citationTime(row: Record<string, unknown>, input?: LectureAnnouncementInput): unknown {
  if (!input) return row.timeSec;
  if (row.frameId !== undefined) {
    if (!Number.isInteger(row.frameId) || (row.frameId as number) < 1 || (row.frameId as number) > input.frames.length) throw new Error("Invalid captured frame ID.");
    const actual = input.frames[(row.frameId as number) - 1].timeSec;
    if (row.timeSec !== undefined && (typeof row.timeSec !== "number" || Math.abs(row.timeSec - actual) > 0.06)) throw new Error("Frame ID and timestamp disagree.");
    return actual;
  }
  if (typeof row.timeSec !== "number") return row.timeSec;
  const exact = input.frames.find((frame) => frame.timeSec === row.timeSec);
  if (exact) return exact.timeSec;
  const nearby = input.frames.filter((frame) => Math.abs(frame.timeSec - (row.timeSec as number)) <= 0.06);
  return nearby.length === 1 ? nearby[0].timeSec : row.timeSec;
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
      const timeSec = source.source === "frame" ? citationTime(source, input) : source.timeSec;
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
    const timeSec = citationTime(row, input);
    if (timeSec === undefined) return { message };
    if (typeof timeSec !== "number" || !Number.isFinite(timeSec) || timeSec < 0 || (input && !input.frames.some((frame) => frame.timeSec === timeSec))) throw new Error("Review issue must cite an actual captured timestamp.");
    return { message, timeSec };
  });
}

/** Recover independently validated checklist lines, never an entire rejected row. */
export function recoverAnnouncementSections(value: unknown, input: LectureAnnouncementInput): { sections: AnnouncementSection[]; issues: AnnouncementIssue[] } {
  const sections: AnnouncementSection[] = [];
  const issues: AnnouncementIssue[] = [];
  if (!Array.isArray(value) || value.length > 40) return { sections, issues: [{ message: "[schema] Invalid checklist collection; review the recording." }] };
  const rows = value.map((entry) => {
    const row = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    const evidence: AnnouncementEvidence[] = [];
    for (const raw of Array.isArray(row.evidence) ? row.evidence.slice(0, 60) : []) {
      try {
        const item = record(raw);
        const quote = text(item.quote, 8000);
        evidence.push(parseAnnouncementSections([{ id: "evidence", kind: "context", title: "Source evidence", instructions: [quote], anchors: [quote], evidence: [item] }], input)[0].evidence[0]);
      } catch (error) {
        issues.push({ message: `[evidence] ${error instanceof Error ? error.message : "Invalid source quote."}` });
      }
    }
    return { row, evidence };
  });
  const allEvidence = rows.flatMap((entry) => entry.evidence);
  rows.forEach(({ row, evidence: ownEvidence }, index) => {
    const timeSec = ownEvidence.find((item) => item.timeSec !== undefined)?.timeSec;
    const report = (category: string, detail: string) => issues.push({ message: `[${category}] Item ${index + 1}: ${detail}`, ...(timeSec === undefined ? {} : { timeSec }) });
    if (!ownEvidence.length) { report("evidence", "No valid source quotes; this item was excluded."); return; }
    const id = typeof row.id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(row.id) ? row.id : `item_${index + 1}`;
    let title: string;
    try { title = text(row.title, 300); } catch { report("title", "Missing named title; review the source."); return; }
    // A named title may be shown in another captured frame of the same item.
    const titleWords = normalize(title).match(/[a-z0-9]+/g) ?? [];
    const titleEvidence = allEvidence.filter((item) => exactValues(title).every((value) => exactValues(item.quote).includes(value)) && titleWords.every((word) => normalize(item.quote).includes(word)));
    const evidence = [...ownEvidence, ...titleEvidence.filter((item) => !ownEvidence.includes(item))];
    const source = normalize(evidence.map((item) => item.quote).join(" "));
    const marker = /^(?:extra[\s-]*credit|optional)\s*[:.!]?\s*$/i;
    const optional = !/\bnot\b/i.test(title) && (/^(?:extra[\s-]*credit|optional)\s*[:\u2013\u2014-]/i.test(title) || /^extra[\s-]*credit\s+\S/i.test(title) || /(?:\(|\[)\s*(?:extra[\s-]*credit|optional)\s*(?:\)|\])\s*$/i.test(title) || ownEvidence.some((item) => {
      const lines = item.quote.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      return lines.some((line, lineIndex) => marker.test(line) && (lineIndex === 0 || normalize(lines[lineIndex - 1] ?? "") === normalize(title) || normalize(lines[lineIndex + 1] ?? "") === normalize(title)));
    }));
    const kind = optional ? "optional" : ["assignment", "optional", "resource", "context"].includes(String(row.kind)) ? row.kind as AnnouncementSection["kind"] : "context";
    const instructions: string[] = [];
    const anchors: string[] = [];
    const requested = Array.isArray(row.instructions) ? row.instructions.slice(0, 40) : [];
    const literalSource = ownEvidence.flatMap((item) => sourceLines(item.quote));
    const candidates: string[] = [];
    for (const rawInstruction of requested) {
      if (typeof rawInstruction === "string" && literalSource.some((line) => literalLine(line) === literalLine(rawInstruction))) candidates.push(rawInstruction);
      else report("literal-source", "Generated wording did not match the source; only independently supported literal action lines can be retained.");
    }
    // Preserve every meaningful quoted span, even when the model selected only
    // some checklist members. Source headers, questions and criteria are facts.
    for (const item of ownEvidence) for (const line of sourceLines(item.quote)) {
      const literal = line.trim();
      if (literal.length > 4000) report("coverage", "A complete source directive exceeded the safe line limit and needs instructor review.");
      if (literal.length > 0 && literal.length <= 4000 && literalLine(literal) !== literalLine(title) && !marker.test(literal)) {
        if (!candidates.some((candidate) => literalLine(candidate) === literalLine(literal))) candidates.push(literal);
      }
    }
    if (candidates.length > 40) report("coverage", "This item has more than 40 source spans; remaining details need instructor review.");
    for (const rawInstruction of candidates.slice(0, 40)) {
      try {
        const instruction = text(rawInstruction);
        if (!literalSource.some((line) => literalLine(line) === literalLine(instruction))) throw new Error("Instruction is not a complete literal primary-evidence line.");
        const output = normalize(`${title} ${instruction}`);
        const literalAnchors = (Array.isArray(row.anchors) ? row.anchors : []).filter((anchor): anchor is string => typeof anchor === "string" && !!anchor.trim() && anchor.length <= 4000 && source.includes(normalize(anchor)) && output.includes(normalize(anchor)));
        // Missing model anchors are metadata defects, not grounds to discard
        // complete source-supported submission instructions.
        if (!literalAnchors.length) {
          const common = instruction.split(/\s+/).find((word) => word.length >= 4 && source.includes(normalize(word)));
          if (!common) throw new Error("No literal source support for this instruction.");
          literalAnchors.push(common);
        }
        parseAnnouncementSections([{ id, kind, title, instructions: [instruction], anchors: literalAnchors, evidence }], input);
        instructions.push(instruction);
        anchors.push(...literalAnchors);
      } catch (error) {
        report("instruction", `${error instanceof Error ? error.message : "Invalid instruction."} Only this checklist line was excluded.`);
      }
    }
    if (!instructions.length) { report("coverage", "No independently supported checklist instructions survived; review this screen."); return; }
    if (sections.some((section) => section.id === id)) { report("schema", "Duplicate item ID; review the overlapping checklist."); return; }
    const requestedAnchors = Array.isArray(row.anchors) ? row.anchors.filter((anchor) => typeof anchor === "string") : [];
    if (requestedAnchors.some((anchor) => !source.includes(normalize(anchor)))) report("anchor", "Some model anchor phrases lacked verbatim source support; supported checklist lines were retained.");
    if (optional && row.kind !== "optional") report("category", "Explicit extra credit or optional source marker corrected this item to optional.");
    sections.push({ id, kind, title, instructions, anchors: [...new Set(anchors)], evidence });
  });
  return { sections, issues };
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
