export type RecordingRecipe = {
  title: string;
  steps: {
    kind: "verify" | "expand" | "tab" | "manual" | "rubricFromReport" | "generateFeedback";
    target: string;
    timeSec: number;
  }[];
};

const kinds = new Set(["verify", "expand", "tab", "manual", "rubricFromReport", "generateFeedback"]);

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
  const recipe = object(value, ["title", "steps"]);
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
  return { title, steps };
}
