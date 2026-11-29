import type { ProcessGraphic, ProcessStep } from "../slide-graphics";
import { recordingBrandSlides, type RecordingBrandSlide } from "./recording-brand-fit";

const normalized = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
const administrative = /\b(?:submission checklist|rubric|assessment criteria|deadlines?|survey|privacy|attendance|extra credit|optional|check your understanding)\b/i;
const instructional = /\b(?:worked example|hypothetical|process|workflow|sequence|procedure|decision|steps|method|mechanism)\b/i;
const numbered = /^(?:(?:stage|step)\s+)?(\d+)(?:[.):]\s+|\s+-\s+)/i;
const decisionRole = /^(?:starting (?:point|situation)|situation|scenario|given|constraint|rule(?: applied)?|action|decision|choice|result|outcome|reason(?:ing)?|why (?:it works|an alternative fails))\s*:/i;
const transition = /^(?:first|second|third|fourth|then|next|finally|lastly)[,:]?\s+/i;
const action = /^(?:read|apply|choose|select|observe|compare|explain|check|test|measure|define|identify|evaluate|record|collect|prepare|build|solve|run|inspect|calculate|decide|interpret|verify|model|set|update|repeat|review|analyze|analyse)\b/i;
const authoring = /^(?:[\[(]\s*)?(?:(?:(?:suggested|placeholder|insert|add|draw|design|create|display|show)\s+(?:an?\s+)?)?(?:graphic|visual|diagram|illustration|image)(?:\s+(?:suggestion|placeholder|description|instructions?|here))?\s*(?:[:：]|[\])]|$)|(?:visual|designer|authoring|speaker)\s+notes?\s*:)/i;
const genericStage = /^(?:step|stage|phase|item|label|caption|placeholder|graphic|visual|diagram|start|middle|end|input|process|output|action|result|situation|rule|decision)(?:\s+[\dA-D]+)?[.!:]?$/i;
export function graphicAuthoringNote(text: string): boolean {
  return authoring.test(text.trim());
}

/** Native visual nodes communicate a short stage, never a paragraph split across two text runs. */
export function readableDiagramStep({ label, caption }: ProcessStep): boolean {
  const concise = (text: string, words: number, chars: number) => !!text.trim() && text.length <= chars
    && text.trim().split(/\s+/).length <= words && !graphicAuthoringNote(text) && !genericStage.test(text.trim());
  const qualified = /\b(?:unless|only if|except|must not|do not|at least|at most)\b/i.test(label);
  return concise(label, qualified ? 10 : 8, 55) && !/\b(?:and|or|the|a|to|of|by|for|with|from|in|at|before|after)\s*$/i.test(label)
    && (!caption || (concise(caption, 5, 42) && normalized(label) !== normalized(caption)
    && (label + " " + caption).split(/\s+/).length <= 10));
}

type LiteralCheck = (text: string, literal: string) => boolean;
export function supportedDiagramText(phrase: string, sources: string[], includesLiteral: LiteralCheck): boolean {
  const literal = normalized(phrase);
  if (!literal) return false;
  return sources.some((source) => {
    for (let at = source.indexOf(literal); at >= 0; at = source.indexOf(literal, at + literal.length)) {
      const end = at + literal.length;
      const before = source.slice(0, at);
      const after = source.slice(end);
      if (/(?:\bnot|\bnever|n['’]t|\bwithout|\bavoid)\s+$/.test(before) || /^\s+(?:unless|only if|except)\b/.test(after)) continue;
      if (includesLiteral(source.slice(Math.max(0, at - 1), end + 2), literal)) return true;
    }
    return false;
  });
}

function stepFromClause(clause: string): ProcessStep | undefined {
  const phrase = clause.trim().replace(/[.;,]+$/, "").trim();
  if (!/[\p{L}\p{N}]/u.test(phrase) || /\?$/.test(phrase)) return;
  if (graphicAuthoringNote(phrase)) return;
  const content = decisionRole.test(phrase) ? phrase.substring(phrase.indexOf(":") + 1).trim() : phrase;
  if (readableDiagramStep({ label: content })) return { label: content };
  // An explicit phrase preceding a colon labels the complete detail that
  // follows in the body. Never truncate a sentence at an arbitrary word.
  const head = content.match(/^([^:]+):\s+\S/);
  if (head && readableDiagramStep({ label: head[1] })) return { label: head[1] };
}

function fromClauses(clauses: string[]): ProcessGraphic | undefined {
  if (clauses.length < 3 || clauses.length > 4) return;
  const steps = clauses.map(stepFromClause);
  if (!steps.every((step): step is ProcessStep => !!step) || new Set(steps.map(({ label }) => normalized(label))).size !== steps.length) return;
  return { kind: "process", steps };
}

function fromOneSequence(line: string): ProcessGraphic | undefined {
  for (const sentence of line.split(/(?<=[.!?])\s+(?=[\p{Lu}\d])/u)) {
    const arrow = fromClauses(sentence.split(/\s*(?:→|⇒|->)\s*/));
    if (arrow) return arrow;
    const clauses = sentence.split(/\s*;\s*|,\s*(?=(?:then|next|finally)\b)/i);
    if (clauses.length >= 3 && clauses.every((clause) => transition.test(clause) || action.test(clause))) {
      const ordered = fromClauses(clauses.map((clause) => clause.replace(transition, "")));
      if (ordered) return ordered;
    }
    const list = sentence.split(/,\s*(?:and\s+)?|\s+and\s+/i);
    if (list.every((part) => action.test(part.trim()))) {
      const parallel = fromClauses(list);
      if (parallel) return parallel;
    }
  }
}

function derive(slide: RecordingBrandSlide, evidence: string[]): ProcessGraphic | undefined {
  if (administrative.test(slide.title) || !slide.bullets.length) return;
  for (const bullet of slide.bullets) {
    const graphic = fromOneSequence(bullet);
    if (graphic) return graphic;
  }
  const numberedBullets = slide.bullets.filter((line) => numbered.test(line));
  if (numberedBullets.every((line, index) => Number(line.match(numbered)?.[1]) === index + 1)) {
    const graphic = fromClauses(numberedBullets.map((line) => line.replace(numbered, "")));
    if (graphic) return graphic;
  }
  if (instructional.test(slide.title) || slide.graphic) {
    const lines = slide.bullets.flatMap((bullet) => bullet.split(/(?<=[.!?])\s+(?=[\p{Lu}\d])/u));
    // Read an explicit starting point, mechanism and purpose from connected
    // explanatory clauses, e.g. "moves from X to Y" / "involves Z to achieve W".
    const start = lines.map((line) => line.match(/\b(?:moves?|transitions?|shifts?|progress(?:es)?)\s+from\s+(.+?)\s+to\s+/i)?.[1]).find(Boolean);
    const mechanism = lines.map((line) => line.match(/\b(?:involves|works by|consists of)\s+(.+?)\s+to\s+([^.!?]+)/i)).find(Boolean);
    if (start && mechanism) {
      const graphic = fromClauses([start, mechanism[1], mechanism[2]]);
      if (graphic) return graphic;
    }
    const decision = fromClauses(lines.filter((line) => decisionRole.test(line)));
    if (decision) return decision;
    if (lines.every((line) => action.test(line) || transition.test(line) || /^(?:do not|never|filter|rank|explain|reject|select)\b/i.test(line))) {
      const graphic = fromClauses(lines);
      if (graphic) return graphic;
    }
    // A cited sequence must concern this slide. Never concatenate separate
    // evidence rows to turn unrelated requirements into a process.
    const localWords = new Set(normalized([slide.title, ...slide.bullets].join(" ")).match(/[\p{L}\p{N}]{4,}/gu));
    const common = /^(?:with|that|this|from|into|your|each|then|first|next|finally|worked|process|example|workflow|steps)$/;
    for (const quote of evidence) {
      const sequence = fromOneSequence(quote);
      if (sequence && normalized(quote).match(/[\p{L}\p{N}]{4,}/gu)?.some((word) => !common.test(word) && localWords.has(word))) return sequence;
    }
  }
}

/** Repair proposed visuals in place, or place one on a coherent teaching slide. */
export function recoverRecordingDiagrams(slides: RecordingBrandSlide[], conceptual: boolean, evidence: string[],
  includesLiteral: LiteralCheck): void {
  const invalid: RecordingBrandSlide[] = [];
  const supported = (phrase: string, sources: string[]) => supportedDiagramText(phrase, sources, includesLiteral);
  for (const slide of slides) {
    if (!slide.graphic) continue;
    const support = [slide.title, ...slide.bullets, ...evidence].map(normalized);
    const { steps } = slide.graphic;
    if (steps.length >= 3 && steps.length <= 4 && new Set(steps.map(({ label }) => normalized(label))).size === steps.length
      && steps.every(({ label }) => readableDiagramStep({ label }) && supported(label, support))) {
      const graphic: ProcessGraphic = { kind: "process", steps: steps.map(({ label, caption }) =>
        caption && readableDiagramStep({ label, caption }) && supported(caption, support) ? { label, caption } : { label }) };
      if (recordingBrandSlides([{ ...slide, graphic }])) { slide.graphic = graphic; continue; }
    }
    const replacement = derive(slide, evidence);
    if (replacement) slide.graphic = replacement;
    else invalid.push(slide);
  }
  if (!invalid.length && (!conceptual || slides.some((slide) => slide.graphic))) return;
  const alternate = slides.filter((slide) => !slide.graphic).sort((a, b) => Number(instructional.test(b.title)) - Number(instructional.test(a.title)));
  for (const slide of alternate) {
    const graphic = derive(slide, evidence);
    if (!graphic) continue;
    slide.graphic = graphic;
    for (const prior of invalid) delete prior.graphic;
    return;
  }
  // Leave unsupported proposals intact for the independent final rejection.
}
