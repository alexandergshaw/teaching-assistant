export type RecordingQueueConfig = {
  source: "strayer-needs-grading";
  courseCode: string;
  sections: "all" | string[];
  assignment: "all-assignments" | "weekly-extra-credit-quiz";
  weeks: number[];
  policy: "existing-and-new" | "one-new";
};

export type RecordingRecipe = {
  title: string;
  queue?: RecordingQueueConfig;
  steps: {
    kind: "verify" | "expand" | "tab" | "manual" | "rubricFromReport" | "generateFeedback";
    target: string;
    timeSec: number;
  }[];
};

const kinds = new Set(["verify", "expand", "tab", "manual", "rubricFromReport", "generateFeedback"]);

/** Human-entered section numbers become portable, canonical section codes. */
export function parseRecordingSectionInput(value: string): string[] {
  if (!/^\s*\d{1,3}(?:\s*,\s*\d{1,3})*\s*$/.test(value)) throw new Error("Enter section numbers 1–999 separated by commas.");
  const sections = value.split(",").map(section => section.trim().padStart(3, "0"));
  if (sections.includes("000") || sections.length > 999 || new Set(sections).size !== sections.length) {
    throw new Error("Choose distinct sections 1–999; repeated section numbers are not allowed.");
  }
  return sections.sort();
}

export function recordingSectionScope(sections: RecordingQueueConfig["sections"]): string {
  return sections === "all" ? "all sections" : `sections ${sections.join(", ")}`;
}

export function parseRecordingQueueConfig(value: unknown): RecordingQueueConfig {
  const queue = object(value, ["source", "courseCode", "sections", "assignment", "weeks", "policy"]);
  const courseCode = typeof queue.courseCode === "string" ? queue.courseCode.trim().toUpperCase() : "";
  const sections = queue.sections === "all" ? "all" : Array.isArray(queue.sections) && queue.sections.length >= 1 && queue.sections.length <= 999 &&
    new Set(queue.sections).size === queue.sections.length && Array.from(queue.sections).every(section => typeof section === "string" && /^(?!000)[0-9]{3}$/.test(section))
    ? [...queue.sections].sort() as string[] : null;
  if (queue.source !== "strayer-needs-grading" || !/^[A-Z]{2,8}[0-9]{2,4}$/.test(courseCode) || sections === null ||
      !["all-assignments", "weekly-extra-credit-quiz"].includes(String(queue.assignment)) || !["existing-and-new", "one-new"].includes(String(queue.policy)) ||
      !Array.isArray(queue.weeks) || queue.weeks.length > 99 || new Set(queue.weeks).size !== queue.weeks.length ||
      !queue.weeks.every(week => typeof week === "number" && Number.isInteger(week) && week >= 1 && week <= 99)) {
    throw new Error("Choose a valid Strayer course, all sections or distinct three-digit sections 001–999, weeks 1–99 and startup policy.");
  }
  return { source: "strayer-needs-grading", courseCode, sections, assignment: queue.assignment as RecordingQueueConfig["assignment"],
    weeks: [...new Set<number>(queue.weeks)].sort((a, b) => a - b), policy: queue.policy as RecordingQueueConfig["policy"] };
}

function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object.");
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== keys.length || keys.some((key) => !Object.hasOwn(record, key))) {
    throw new Error("Unexpected recipe fields.");
  }
  return record;
}

function text(value: unknown, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u001f]/.test(value)) {
    throw new Error("Invalid recipe text.");
  }
  // Recipes are reusable instructions, never captured account data or credentials.
  if (/@|https?:|www\.|\b(?:password|passwd|secret|token|api[ -]?key|bearer|username|account[ -]?id)\b/i.test(value)) {
    throw new Error("Private account data is not allowed in a recipe.");
  }
  if (/\b(?:log[ -]?in|sign[ -]?in|log[ -]?out|sign[ -]?out|publish|submit|post|send)\b/i.test(value)) {
    throw new Error("Login and posting actions are not supported.");
  }
  return value.trim();
}

/** Validate model output and imported recipes before any runner can consume them. */
export function parseRecordingRecipe(value: unknown): RecordingRecipe {
  const hasQueue = !!value && typeof value === "object" && Object.hasOwn(value, "queue");
  const recipe = object(value, hasQueue ? ["title", "steps", "queue"] : ["title", "steps"]);
  const title = text(recipe.title, 120);
  if (!Array.isArray(recipe.steps) || !recipe.steps.length || recipe.steps.length > 40) {
    throw new Error("A recipe must contain between 1 and 40 steps.");
  }
  let previousTime = 0;
  let hasRubric = false;
  const stepCount = recipe.steps.length;
  const steps = recipe.steps.map((value, index): RecordingRecipe["steps"][number] => {
    const step = object(value, ["kind", "target", "timeSec"]);
    if (typeof step.kind !== "string" || !kinds.has(step.kind)) throw new Error("Unsupported recipe step.");
    if (typeof step.timeSec !== "number" || !Number.isFinite(step.timeSec) || step.timeSec < previousTime || step.timeSec > 86_400) {
      throw new Error("Recipe timestamps must be finite and chronological.");
    }
    previousTime = step.timeSec;
    const target = text(step.target, 800);
    if (step.kind === "generateFeedback" && (!hasRubric || index !== stepCount - 1)) {
      throw new Error("Generate Feedback must be the final step after a report-backed rubric.");
    }
    if (step.kind === "rubricFromReport") hasRubric = true;
    return { kind: step.kind as RecordingRecipe["steps"][number]["kind"], target, timeSec: step.timeSec };
  });
  if (hasQueue) {
    if (steps.length !== 2 || steps[0].kind !== "rubricFromReport" || steps[1].kind !== "generateFeedback") {
      throw new Error("Queue workflows require exactly rubric assessment followed by Generate Feedback.");
    }
    return { title, steps, queue: parseRecordingQueueConfig(recipe.queue) };
  }
  return { title, steps };
}
