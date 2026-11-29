import { hasPositiveOptionalMarker } from "../lecture-recording-announcement-facts";

export interface RecordingOptionalScope {
  name: string;
  quote: string;
  frame: number;
}

const qualifier = /\b(?:extra[\s-]*credit|optional)\b/i;
const clean = (value: string) => value.replace(/\s+/g, " ").trim();
const stripEdge = (value: string) => clean(value).replace(/^[\s:(\[–—-]+|[\s:()\][.!?,;–—-]+$/g, "").trim();
const key = (value: string) => clean(value.replace(/\b(?:extra[\s-]*credit|optional)\b/gi, "")
  .normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " "));

/** Use a complete source title or its distinctive trailing label. A common
 * parent prefix ("Course project" in "Course project: Survey") is insufficient. */
export function activityNamesMatch(left: string, right: string): boolean {
  const a = key(left), b = key(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  return !/^(?:activity|assignment|opportunity|project|course|work|event|part|extra|credit|\d+)$/.test(shorter)
    && longer.endsWith(" " + shorter);
}

function sourceName(value: string): string | undefined {
  const name = stripEdge(value).replace(/^(?:this|that|the|a|an)\s+/i, "").trim();
  if (!name || name.length > 145 || !/[\p{L}\p{N}]/u.test(name)
    || /^(?:activity|assignment|opportunity|project|course|work|it|this|participation)$/i.test(name)
    || /\b(?:not|unless|except|mandatory|required|could|might)\b/i.test(name)) return;
  return name;
}

/** Extract the subject from the quoted designation; writer-provided labels
 * are never used to establish optionality. */
export function optionalNameFromQuote(source: string): string | undefined {
  const text = clean(source);
  if (!hasPositiveOptionalMarker(text)) return;
  const lines = source.includes("\n") ? source.split(/\r?\n/).map(clean) : [];
  for (const clause of [...lines, ...text.split(/[.!?;](?=\s|$)/)]) {
    const mark = qualifier.exec(clause);
    if (!mark || !hasPositiveOptionalMarker(clause)) continue;
    const before = clause.slice(0, mark.index).trim();
    const after = clause.slice(mark.index + mark[0].length).trim();
    // Named predicates, including "This short survey is worth 5 points of extra credit."
    const predicate = /^(.*?)\s+(?:is|are|remains?|counts?|qualifies?|earns?|offers?|can (?:earn|receive))\s+(?:(?:worth|for|as|an?|up to|the|additional|points?|of|\d+(?:\.\d+)?)\s*)*$/i.exec(before);
    if (predicate) {
      const subject = sourceName(predicate[1].replace(/^(?:this|that|the)\s+short\s+/i, ""));
      if (subject) return subject;
    }
    if (/^[\s)\]]*$/.test(after) && before && !/\b(?:for|of|worth|earn|receive)\s*$/i.test(before)) {
      const subject = sourceName(before);
      if (subject) return subject;
    }
    // An explicitly delimited heading can follow a parent title or a navigation
    // prefix. Never absorb the parent into the name of the optional child.
    if ((!before || /[:|>–—-]$/.test(before) || /^(?:for|as)\s*$/i.test(before)) && after) {
      const subject = sourceName(after.replace(/^[\s:,(\[–—-]+/, "").replace(/\s+\b(?:and|but|while|unless)\b.*$/i, ""));
      if (subject && !/^(?:opportunity|assignment|activity)\s+(?:gets|is|lets|gives|will|can)\b/i.test(subject)) return subject;
    }
  }
}

export function matchingOptionalScope(scopes: RecordingOptionalScope[], name: string, frame?: number): RecordingOptionalScope | undefined {
  const exact = scopes.find((scope) => key(scope.name) === key(name));
  if (exact) return exact;
  const matches = scopes.filter((scope) => activityNamesMatch(scope.name, name));
  if (matches.length === 1) return matches[0];
  const onFrame = matches.filter((scope) => frame && scope.frame === frame);
  return onFrame.length === 1 ? onFrame[0] : undefined;
}
