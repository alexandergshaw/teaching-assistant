import type { AnnouncementSection } from "./lecture-recording-announcement";

const categories = ["teaching", "activity", "resource", "contact", "schedule", "assessment", "courseFact", "unsupported"] as const;
const segments = new Intl.Segmenter("en", { granularity: "sentence" });
export function announcementClaimUnits(title: string, message: string) {
  return [title, ...message.split(/\n/)].flatMap(line => [...segments.segment(line)].map(part => part.segment.trim()))
    .filter(Boolean).map((text, id) => ({ id, text }));
}
export function announcementClaimSources(sections: AnnouncementSection[], instructor?: string) {
  const quotes = sections.flatMap(section => section.evidence.map(item => item.quote));
  return [...new Set([...quotes, ...(instructor?.trim() ? [instructor.trim()] : [])])].map((text, id) => ({ id, text }));
}
const proofSchema = { type:"object", additionalProperties:false, required:["source","quote"], properties:{ source:{ type:"integer" }, quote:{ type:"string" } } };
// The provider compiles array limits into states. verifyAnnouncementClaims enforces draft-specific bounds.
export const claimAuditSchema = {
  type: "array",
  items: {
    type: "object", additionalProperties: false, required: ["id", "kind", "proof"],
    properties: {
      id: { type: "integer" },
      kind: { type: "string", enum: categories },
      proof: { type: "array", items: proofSchema },
    },
  },
};
export const announcementClaimAuditRules = "Audit EACH numbered claimUnit, including title and headings, exactly once. Pure greetings and conceptual teaching explanations may be kind teaching with no proof. For directions to take action, named resources, support/contact channels, meeting logistics, graded obligations, and factual claims about course plans, motives, availability or status, return the appropriate kind and a proof for EVERY distinct assertion: a claimSource id plus its literal quote. For sources up to 500 characters return the literal marker @source for quote; the server quotes the original source exactly. For longer sources copy the shortest exact supporting excerpt, never paraphrase. The excerpt must entail that specific action, object, status or arrangement. Topic similarity and the exemplar do not establish support. For source-backed printed values, the supplied chart observation quotes are evidence. If ANY part lacks support, use kind unsupported, grounded false, and an issue telling the writer precisely what to remove. Do not replace a missing specific claim with a vague reference to other materials, staff help or changes to a timeline. Do not create busywork to pad a short announcement.";

// Independent corroboration of logistical details is required even if the reviewer calls the sentence conceptual.
const logisticalDetails = [
  /\b(?:a|the|your|our|observation|project|course) (?:[\w-]+ ){0,3}guide\b|\bguide\s*:/i,
  /\b(?:course|class|module|additional|supplementary) (?:materials|resources)\b/i,
  /\boffice hours?\b/i, /\b(?:e-?mail)\b/i, /\bjournal(?:s|ing)?\b/i,
  /\b(?:central|course|resource|learning) hub\b/i, /\benvironmental health\b/i,
  /\b(?:better )?accommodate (?:our|your|the) (?:timeline|schedule)\b/i,
  /\b(?:details|changes|schedule|session) (?:are |is |have been |has been )?(?:now )?saved\b/i,
];
const evidenceTerms = [/\bguide\b/i, /\b(?:resources|materials)\b/i, /\boffice hours?\b/i,
  /\be-?mail\b/i, /\bjournal(?:s|ing)?\b/i, /\bhub\b/i, /\benvironmental health\b/i, /\baccommodat\w*|timeline\b/i, /\bsaved\b/i];
const requiredAction = /\b(?:submit|turn in|register|attend|contact|upload|be graded|receive credit|must complete|deadline|due by)\b/i;
const destination = /\b(?:in|on|through|via|under|from|visit|check|open|consult|search|access|review|see)\s+(?:(?:the|your|our|this|a|current|online|shared|course|class|weekly|learning)\s+){0,4}(module|portal|hub|website|platform|dashboard|folder|calendar|handbook|syllabus|guide|resources?)\b/i;
const futureEvent = /\b(?:upcoming|next|future|following)\s+(?:class(?:es)?|sessions?|meetings?|lectures?|lessons?|workshops?)\b/i;
export function hasScheduledEvent(text: string) {
  return /\b(?:session|meeting|workshop|class|lecture)\b/i.test(text)
    && /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|rescheduled|scheduled for)\b/i.test(text);
}
const actionEvidence = [
  [/\b(?:submit|turn in|upload)\b/i, /\b(?:submit\w*|submission|turn in|upload\w*|hand in)\b/i],
  [/\bregister\b/i, /\b(?:register\w*|registration|sign[ -]?up|enrol\w*)\b/i],
  [/\battend\b/i, /\b(?:attend\w*|visit\w*|participat\w*)\b/i],
  [/\b(?:contact|reach out)\b/i, /\b(?:contact|reach out|e-?mail|message|office hours?|call)\b/i],
  [/\b(?:be graded|receive credit)\b/i, /\b(?:grad\w*|credit|assess\w*|rubric|points?)\b/i],
  [/\b(?:deadline|due by)\b/i, /\b(?:deadline|due|by|no later than)\b/i],
] as const;

export function verifyAnnouncementClaims(raw: unknown, units: ReturnType<typeof announcementClaimUnits>, sources: ReturnType<typeof announcementClaimSources>) {
  if (!Array.isArray(raw) || raw.length !== units.length) throw new Error("Audit every numbered title and message unit against original source quotes.");
  const seen = new Set<number>();
  const errors: string[] = [];
  for (const item of raw) {
    const unit = units[item?.id];
    if (!unit || !Number.isInteger(item.id) || seen.has(item.id) || !categories.includes(item.kind) || !Array.isArray(item.proof) || item.proof.length>8) throw new Error("Every announcement claim needs one valid independent audit entry.");
    seen.add(item.id);
    const quotes: string[] = [];
    for (const ref of item.proof) {
      const source = sources[ref?.source];
      const quote = ref?.quote === "@source" ? source?.text : ref?.quote;
      if (!Number.isInteger(ref?.source) || !source || typeof quote!=="string" || quote.trim().length<2 || quote.length>500 || !source.text.includes(quote)) throw new Error("The reviewer must cite an exact excerpt from an original source for: " + unit.text);
      quotes.push(quote);
    }
    const evidence = quotes.join("\n");
    const details = logisticalDetails.map((pattern,i)=>pattern.test(unit.text) ? evidenceTerms[i] : null).filter(p=>p!==null);
    const location = unit.text.match(destination)?.[1]?.toLowerCase().replace(/s$/,"");
    const unsupportedLogistics = (location && !evidence.toLowerCase().includes(location)) || (futureEvent.test(unit.text) && !futureEvent.test(evidence) && !hasScheduledEvent(evidence));
    const unsupportedAction = actionEvidence.some(([action, support])=>action.test(unit.text) && !support.test(evidence));
    if (item.kind==="unsupported" || ((item.kind!=="teaching" || requiredAction.test(unit.text) || details.length>0) && !quotes.length) || unsupportedAction || unsupportedLogistics || details.some(pattern=>!pattern.test(evidence))) errors.push(unit.text);
  }
  if (errors.length) throw new Error("Remove or correct each claim lacking direct recording or instructor support: " + errors.join(" | "));
}

export function withoutUnsupportedSentences(title: string, message: string, audit: unknown, sources: ReturnType<typeof announcementClaimSources>) {
  const units = announcementClaimUnits(title, message);
  if (!Array.isArray(audit) || audit.length !== units.length) return;
  const byId = new Map(audit.map(row => [row?.id, row]));
  if (byId.size !== units.length || units.some(unit => !byId.has(unit.id))) return;
  const discard = new Set<number>();
  for (const unit of units) {
    const row = byId.get(unit.id);
    if (typeof row?.kind !== "string" || !Array.isArray(row.proof)) return;
    // Only discard optional directives. Keep headings, content explanations, and mixed fact/action sentences for correction.
    const optionalDirective = row.kind === "unsupported" || row.kind === "activity" || row.kind === "contact" || /^(?:please|refer to|review|consult|check|see|look for|visit|compare|use|ensure)\b|\breach out\b/i.test(unit.text);
    if (unit.id === 0 || /^\s*#/.test(unit.text) || !optionalDirective
      || /\d|https?:|\b(?:required|minimum|deadline|submit|assignment|survey|attendance|rubric|credit)\b/i.test(unit.text)) continue;
    try { verifyAnnouncementClaims([{ ...row, id: 0 }], [{ ...unit, id: 0 }], sources); }
    catch { discard.add(unit.id); }
  }
  if (!discard.size) return;
  let id = [...segments.segment(title)].filter(p => p.segment.trim()).length;
  return message.split("\n").map(line => [...segments.segment(line)].map(part =>
    part.segment.trim() && discard.has(id++) ? "" : part.segment).join("").trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
