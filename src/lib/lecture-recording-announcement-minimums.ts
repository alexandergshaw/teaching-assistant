export const REQUIRED_MINIMUM_TITLE = "Required minimums";

const numberWords = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const count = `\\d+|${numberWords.join("|")}`;
const minimumPattern = new RegExp(
  `\\b(?:(?:at least|a minimum of)\\s+(${count})|(${count})\\s+or more)\\s+(?:[\\p{L}-]+\\s+){0,4}?(constraints?|scenarios?|examples?|references?|sources?|attempts?|experiments?|observations?|interviews?|questions?|tests?)\\b`, "giu",
);

export function statedMinimums(text: string) {
  return [...text.replace(/\s+/g, " ").matchAll(minimumPattern)].flatMap((match) => {
    const [phrase, lowerBound, orMore, unit] = match;
    const before = match.input.slice(0, match.index).split(/[.!?;:]/).at(-1) ?? "";
    if (/\b(?:not|never|none|needn't|need not|don't|doesn't|isn't|aren't)\b/i.test(before)) return [];
    const value = lowerBound ?? orMore;
    return [{ phrase, count: Number.isNaN(Number(value)) ? numberWords.indexOf(value.toLowerCase()) : Number(value), unit: unit.toLowerCase().replace(/s$/, "") }];
  });
}

/** A score tier or a hypothetical example cannot create a required assignment minimum. */
export function isRequiredMinimumQuote(text: string): boolean {
  const clause = text.trim().replace(/\s+/g, " ").replace(/^(?:[-*•]|\d+[.)])\s+/, "");
  if (/\b(?:outstanding|exceeds standard|meets standard|approaches standard|\d+(?:\.\d+)?\s*pts?)\b/i.test(clause)
    || /\b(?:optional|extra[\s-]*credit|if you choose|if possible|for example)\b/i.test(clause.split(/\bat least\b|\ba minimum of\b/i)[0])) return false;
  const actionable = /^(?:[^.!?:]{1,65}:\s*)?(?:apply|build|code|collect|compare|complete|conduct|define|demonstrate|document|implement|include|prepare|provide|record|run|submit|test|use|write)\b/i.test(clause)
    || /\b(?:must|required to|is required|are required)\b/i.test(clause);
  return actionable && statedMinimums(clause).length > 0;
}
