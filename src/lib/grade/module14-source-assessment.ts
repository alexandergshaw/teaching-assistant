import { MODULE14_FOLDER, MODULE14_SOURCES } from "./module14-optional-artifact";

type Source = { path: string; content: string; truncated: boolean };
type Criterion = { area: string; comment: string; score: string };
type Assessment = { rubricAreas: Criterion[]; overallComment: string; strengths: string; improvements: string; resubmitNotice: string };

export const module14SourceAssessmentInstructions = `Assess only the three pinned source files. For each rubric criterion explain what the submitted source demonstrates and cite its exact evidence as [[filename|short, verbatim source fragment]]. Across the assessment cite all three languages. Identify the same receiver when reporting a strategy switch; constructing another context is different from changing the strategy on an existing context. Describe source behavior as source inspection. Do not report a test run, successful execution, or equivalence to a compiled file. Keep optional compiler outputs out of the score. Score every supplied criterion as earned/25. The total must equal the four criterion scores.`;

const unsupportedObservation = /\b(?:executed|compiled successfully|ran successfully|tests? (?:all )?pass(?:ed)?|execution (?:passed|succeeded|confirmed)|verified (?:output|at runtime)|observed (?:output|at runtime)|binar(?:y|ies) (?:match|are equivalent)|(?:i|we) (?:ran|tested|compiled))\b/i;
const citations = /\[\[([^|\]\n]+)\|([^\]\n]{5,220})\]\]/g;
const normalize = (s: string) => s.replace(/\s+/g, " ").trim();

export function hasModule14SourceAssessment(grade: Assessment, files: readonly Source[], areas: readonly string[]) {
  if (grade.rubricAreas.length !== areas.length || new Set(grade.rubricAreas.map(row => row.area)).size !== areas.length) return false;
  const sources = new Map<string, string>();
  for (const name of MODULE14_SOURCES) {
    const file = files.find(f => f.path === MODULE14_FOLDER + "/" + name);
    if (!file || file.truncated || !file.content.trim()) return false;
    sources.set(name, normalize(file.content));
  }
  const seen = new Set<string>();
  const feedback = [grade.overallComment, grade.strengths, grade.improvements, grade.resubmitNotice];
  for (const row of grade.rubricAreas) {
    if (!areas.includes(row.area)) return false;
    const references = [...row.comment.matchAll(citations)];
    if (!references.length) return false;
    for (const [, name, quote] of references) {
      if (!sources.get(name)?.includes(normalize(quote))) return false;
      seen.add(name);
    }
    feedback.push(row.comment);
  }
  return seen.size === sources.size && !feedback.some(text => unsupportedObservation.test(text.replace(citations, "")));
}
