import { parseRecordingQueueConfig } from "./recording-workflow";
import { managerId } from "./recorded-workflow-manager";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Expected an object.");
  return value as Record<string, unknown>;
}
function string(value: unknown, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw Error("Missing or oversized field.");
  return value;
}
function integer(value: unknown, min = 0): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) throw Error("Invalid number.");
  return value;
}
function list(value: unknown, max: number) {
  if (!Array.isArray(value) || !value.length || value.length > max) throw Error("Incomplete or oversized list.");
  return value as unknown[];
}

export function parseAssessmentRequest(value: unknown) {
  const b = record(value);
  const attempt = record(b.attempt);
  const key: unknown = JSON.parse(string(attempt.key, 4096));
  const courseId = string(attempt.courseId, 32);
  const assignmentId = string(attempt.assignmentId, 32);
  if (![courseId, assignmentId].every(id => /^[1-9]\d*$/.test(id)) || !Array.isArray(key) || key.length !== 5 ||
      (key[0] !== "/courses/" + courseId + "/gradebook/speed_grader" && key[0] !== "/courses/" + courseId + "/gradebook/speed_grader/") ||
      key[1] !== assignmentId || typeof key[2] !== "string" || !/^[1-9]\d*$/.test(key[2]) || key[3] !== "" ||
      typeof key[4] !== "string" || !/^(?:[1-9]\d*)?$/.test(key[4])) throw Error("Unverified attempt identity.");
  const queue = parseRecordingQueueConfig(b.queueConfig);
  if (queue.assignment !== "all-assignments") throw Error("This saved scope does not assess general assignments.");
  if (Array.isArray(queue.sections) || attempt.section !== undefined) {
    const section = /^([A-Z]{2,8}[0-9]{2,4})-([0-9]{3})-([0-9]+)$/.exec(string(attempt.section, 64));
    if (!section || section[1] !== queue.courseCode || (Array.isArray(queue.sections) && !queue.sections.includes(section[2]))) {
      throw Error("Assignment outside the saved course sections.");
    }
  }
  const title = string(attempt.title, 1000);
  const week = /^\s*week\s+([1-9]\d?)\b/i.exec(title);
  if (queue.weeks.length && (!week || !queue.weeks.includes(Number(week[1])))) throw Error("Assignment outside configured weeks.");
  const submission = record(b.submission);
  const fingerprint = string(submission.fingerprint, 64);
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) throw Error("Unverified submission.");
  const { source } = submission;
  if (source !== "canvas-inline" && source !== "canvadocs-text" && source !== "canvadocs-pages") throw Error("Unsupported submission source.");
  const pages = source === "canvadocs-pages" ? list(submission.pages, 12).map(raw => {
    const page = string(raw, 1_092_268);
    if (page.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(page)) throw Error("Invalid page data.");
    const jpeg = Buffer.from(page, "base64");
    if (jpeg.length > 819200 || jpeg[0] !== 255 || jpeg[1] !== 216 || jpeg[2] !== 255 || jpeg.at(-2) !== 255 || jpeg.at(-1) !== 217) throw Error("Invalid JPEG page.");
    return page;
  }) : [];
  if (pages.reduce((total, page) => total + page.length, 0) > 4_000_000 || (!pages.length && submission.pages !== undefined)) throw Error("Invalid submission pages.");
  const text = pages.length && !submission.text ? "" : string(submission.text, 120000);
  const rubric = list(b.rubric, 100).map((raw, i) => {
    const row = record(raw);
    if (row.id !== "criterion-" + i) throw Error("Ambiguous criterion.");
    const ratings = list(row.ratings, 100).map((rawRating, j) => {
      const rating = record(rawRating);
      if (rating.id !== "rating-" + j || typeof rating.points !== "number" || !Number.isFinite(rating.points) || rating.points < 0 || rating.points > 100000) throw Error("Invalid native rating.");
      return { id: rating.id as string, description: string(rating.description, 6000), points: rating.points };
    });
    return { id: row.id as string, description: string(row.description, 12000), ratings };
  });
  if (JSON.stringify(rubric).length > 160000) throw Error("Rubric is too large.");
  return { ownerId: managerId(b.ownerId), workflowId: managerId(b.workflowId), workflowVersion: integer(b.workflowVersion, 1),
    instanceId: managerId(b.instanceId), institutionId: string(b.institutionId, 160), institutionRevision: integer(b.institutionRevision ?? 0),
    windowId: integer(b.windowId), bindingToken: managerId(b.bindingToken), dedicatedWindowSession: managerId(b.dedicatedWindowSession),
    queue, title, instructions: attempt.instructions ? string(attempt.instructions, 20000) : "", fingerprint, source, text, pages, rubric };
}

export type AssessmentRequest = ReturnType<typeof parseAssessmentRequest>;

export function validateAssessmentResult(raw: unknown, req: AssessmentRequest) {
  const result = record(raw);
  if (result.status !== "assessed") throw Error("Manual review needed.");
  const rows = list(result.ratings, req.rubric.length);
  const seen = new Set();
  if (rows.length !== req.rubric.length) throw Error("Incomplete assessment.");
  const ratings = rows.map(rawRow => {
    const row = record(rawRow);
    const criterion = req.rubric.find(c => c.id === row.criterionId);
    if (!criterion || seen.has(criterion.id) || !criterion.ratings.some(r => r.id === row.ratingId)) throw Error("Unknown or duplicate rating.");
    seen.add(criterion.id);
    const evidence = string(row.evidence, 4000).trim();
    const page = /^Page ([1-9]\d?):\s+(\S[\s\S]{11,})$/.exec(evidence);
    const grounded = req.text.includes(evidence) || (page && Number(page[1]) <= req.pages.length);
    if (!grounded) throw Error("Evidence could not be traced to this submission.");
    return { criterionId: criterion.id, ratingId: row.ratingId as string, evidence };
  });
  return { submissionFingerprint: req.fingerprint, ratings };
}
