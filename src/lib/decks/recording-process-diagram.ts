import type { ProcessGraphic, ProcessStep } from "../slide-graphics";
import { recordingBrandSlides, type RecordingBrandSlide } from "./recording-brand-fit";

const normalized = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
const administrative = /\b(?:submission checklist|rubric|assessment criteria|deadlines?|survey|privacy|attendance|extra credit|optional|check your understanding)\b/i;
const instructional = /\b(?:worked example|hypothetical|process|workflow|sequence|procedure|decision|steps|method|mechanism)\b/i;
const numbered = /^(?:(?:stage|step)\s+)?(\d+)(?:[.):]\s+|\s+-\s+)/i;
const decisionRole = /^(?:starting (?:point|situation)|situation|scenario|given|constraint|rule(?: applied)?|action|decision|choice|result|outcome|reason(?:ing)?|why (?:it works|an alternative fails))\s*:/i;
const transition = /^(?:first|second|third|fourth|then|next|finally|lastly)[,:]?\s+/i;
const action = /^(?:read|apply|choose|select|observe|compare|explain|check|test|measure|define|identify|evaluate|record|collect|prepare|build|solve|run|inspect|calculate|decide|interpret|verify|model|set|update|repeat|review|analyze|analyse)\b/i;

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
  if (phrase.length <= 55) return { label: phrase };
  const titled = phrase.match(/^([^:]{2,55}):\s+(.+)$/);
  if (titled) return titled[2].length <= 95 ? { label: titled[1], caption: titled[2] } : { label: titled[1] };
  // Both pieces retain the complete claim, including a bound or exception.
  const cuts = [...phrase.matchAll(/\s+/g)].filter(({ index, 0: space }) =>
    index <= 55 && phrase.length - index - space.length <= 95);
  const cut = cuts.find(({ index }) => /[:,;]$/.test(phrase.slice(0, index))) ?? cuts.at(-1);
  if (!cut) return;
  return { label: phrase.slice(0, cut.index), caption: phrase.slice(cut.index + cut[0].length) };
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
    const decision = fromClauses(lines.filter((line) => decisionRole.test(line)));
    if (decision) return decision;
    if (instructional.test(slide.title) || lines.every((line) => action.test(line) || transition.test(line))) {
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
      && steps.every(({ label }) => label.length <= 55 && supported(label, support))) {
      const graphic: ProcessGraphic = { kind: "process", steps: steps.map(({ label, caption }) =>
        caption && caption.length <= 95 && supported(caption, support) ? { label, caption } : { label }) };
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
