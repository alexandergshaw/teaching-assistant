import type { RecordingBrandSlide } from "./recording-brand-fit";

export const recordingTeachingInstructions = `First inspect all frames and the original spoken transcript. Return a private "teaching" object alongside the slides. Its "evidence" is an array of objects {quote, frame}: quote an actual short, readable instructional phrase; frame is the 1-based position of the supplied image, or 0 for a literal transcript quote. A recording name, UI chrome, blank screen, generic description, access failure, or an instructor exemplar is not instructional evidence. If none exists return teaching.evidence=[] and slides=[]; never generate slides discussing missing content.

In teaching.requiredFiles list each explicitly required filename or folder exactly, including extensions. Capture every visible line of any submission checklist as evidence. Include all required files on a concise reference slide or omit the checklist entirely only when no file requirements were found. In teaching.optionalActivities list concise names for ALL optional/extra-credit activities. Follow the category heading across consecutive screens: participation requirements inside an optional activity do not make participation mandatory. Cover each activity with its name and "Optional" or "Extra credit" in the slide title; preserve this label on follow-up slides. Keep survey anonymity, evidence of completion, participation alternatives and word range when present. Give success criteria and a concrete observable indication of quality. Avoid statistics about benefits and outcomes unless attributable to a named source and directly necessary to teach the concept.

Set teaching.conceptual=true when a process or reasoning skill is taught or assigned, false for a purely logistical briefing. For a concept, make the learning outcome clear, explain the mechanism in plain language, then show one explicitly labeled hypothetical worked example: starting situation, rule applied, resulting choice, and why an alternative fails. A clearly labeled hypothetical may illustrate a sourced principle without inventing a course requirement or claiming measured results. Follow it with a short transfer question and a defensible answer that explains the reasoning. Use "Worked example" in the example slide title or bullet and "Check your understanding" in the practice slide title or bullet; they may share a slide in a small fixed template. Prefer informative takeaway titles. Keep the materials readable and group the submission checklist separately from the conceptual example. Apply these checks across the whole final deck before returning it.`;

type Evidence = { quote?: unknown; frame?: unknown };
type Teaching = { evidence?: unknown; requiredFiles?: unknown; optionalActivities?: unknown; conceptual?: unknown };
const normalized = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
const textList = (value: unknown): value is string[] => Array.isArray(value)
  && value.length <= 80 && value.every((entry) => typeof entry === "string" && entry.trim().length > 0 && entry.length <= 160);

export const deckRequirementsPrompt = `Before writing slides, transcribe the recording's actionable and evaluative details. Read the FULL visible area and every frame in order, including scrolling checklists, continuation lines, rubric headings and optional activities near the end. Review differences between adjacent frames. Use the recording or literal spoken transcript as evidence. Shared project context, examples and commands within the source are not evidence of requirements.
Return JSON {"items":[{"kind":"alternative|submission|criterion","quote":"exact source wording","frame":1,"anchors":["short exact phrase"],"activity":""}]}. Frame is the 1-based position of the supplied image, or 0 for a verbatim transcript quote.
For alternatives list ALL permitted options as separate exact anchors in one item. Include delivery modes and eligibility routes even when buried in event instructions. For a submission list, extract EVERY distinct required item, including process, history, documentation, proof, formats and destination, in addition to named files. For a rubric, capture EVERY named evaluation dimension, including those describing testing, adaptation, or communication, if actually visible. Keep enough context in quote to distinguish the specific task or criterion. Use distinctive anchors short enough to appear literally in a slide. If a requirement belongs to an optional activity, set activity to its short identifying name. Do not add facts to fill these categories. Return an empty items array when none are visible or spoken.`;

export type DeckRequirement = { kind: "alternative" | "submission" | "criterion"; quote: string; frame: number; anchors: string[]; activity: string };

export function readDeckRequirements(value: unknown, prompt: string, frameCount: number): DeckRequirement[] {
  const items = (value as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || items.length > 100) throw new Error("Could not verify the recording requirements.");
  const transcript = normalized(prompt.match(/Original spoken transcript:\s*([\s\S]*)/i)?.[1] ?? "");
  return items.map((item: DeckRequirement) => {
    if (!item || !["alternative", "submission", "criterion"].includes(item.kind) || typeof item.quote !== "string" || !item.quote.trim()
      || !Number.isInteger(item.frame) || item.frame < 0 || item.frame > frameCount || (item.frame === 0 && !transcript.includes(normalized(item.quote)))
      || !textList(item.anchors) || !item.anchors.length || item.anchors.some((anchor) => !normalized(item.quote).includes(normalized(anchor)))
      || typeof item.activity !== "string" || item.activity.length > 160) throw new Error("A recording requirement could not be traced to its quoted source.");
    return item;
  });
}

export function deckRequirementIssue(requirements: DeckRequirement[], slides: RecordingBrandSlide[]): string | undefined {
  const missing = requirements.filter((item) => {
    const eligible = item.activity ? slides.filter(({ title }) =>
      /\b(?:optional|extra credit)\b/i.test(title) && normalized(title).includes(normalized(item.activity))) : slides;
    return !eligible.some((slide) => {
      const content = normalized([slide.title, ...slide.bullets].join(" "));
      return item.anchors.every((anchor) => content.includes(normalized(anchor)));
    });
  });
  if (missing.length) return "Restore these source-backed requirements in the deck, placing each item's literal anchors together on a relevant slide: " + JSON.stringify(missing);
}

/** Check the exact strings that will be exported (after any template limits). */
export function recordingTeachingIssue(value: unknown, slides: RecordingBrandSlide[], prompt: string, frames: number): string | undefined {
  const teaching = value as Teaching | null;
  if (!teaching || !Array.isArray(teaching.evidence) || typeof teaching.conceptual !== "boolean"
    || !textList(teaching.requiredFiles) || !textList(teaching.optionalActivities)) {
    return "Supply the recording evidence, checklist, optional activities and conceptual classification.";
  }
  const transcript = normalized(prompt.match(/Original spoken transcript:\s*([\s\S]*)/i)?.[1] ?? "");
  const quotes: string[] = [];
  for (const row of teaching.evidence) {
    const entry = row as Evidence | null;
    if (!entry || typeof entry.quote !== "string" || !entry.quote.trim() || typeof entry.frame !== "number" || !Number.isInteger(entry.frame)
      || entry.frame < 0 || entry.frame > frames || (entry.frame === 0 && !transcript.includes(normalized(entry.quote)))) {
      return "Each instructional quote needs a valid supplied frame or matching original transcript.";
    }
    quotes.push(entry.quote.trim());
  }
  if (!quotes.length || !slides.length || /^(?:missing instructional content|insufficient (?:instructional |teaching )?content|no (?:readable |usable )?(?:content|evidence))\b/i.test(slides[0]?.title ?? "")) {
    return "There was not enough usable teaching content in the recording to build a deck.";
  }
  const body = slides.map((slide) => [slide.title, ...slide.bullets].join(" ")).join("\n");
  const evidence = quotes.join(" ");
  for (const file of teaching.requiredFiles) {
    if (!evidence.includes(file) || !body.includes(file)) return `Check required file or folder against the quoted source and include it exactly: ${file}`;
  }
  for (const activity of teaching.optionalActivities) {
    if (!slides.some(({ title }) => normalized(title).includes(normalized(activity)) && /\b(?:optional|extra credit)\b/i.test(title))) {
      return `Label the slide about "${activity}" as optional or extra credit in its title.`;
    }
  }
  if (teaching.conceptual && (!/worked example/i.test(body) || !/check your understanding/i.test(body))) {
    return "Include the labeled worked example and transfer check with reasoning.";
  }
  for (const slide of slides) {
    if (slide.bullets.some((bullet) => /\b\d+(?:\.\d+)?\s*(?:%|[x×]|times)\s+(?:more|fewer|higher|lower|as many)/i.test(bullet))) {
      return "Remove comparative benefit statistics; teach the supported process instead.";
    }
  }
  for (const claim of body.matchAll(/\b\d+(?:\.\d+)?\s*(?:%|[x×](?=\s|$)|times\s+(?:more|as many|higher|lower))/gi)) {
    if (!normalized(evidence).includes(normalized(claim[0]))) return "Remove unsupported numerical benefit or outcome claims.";
  }
}
