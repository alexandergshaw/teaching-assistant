import { createHash } from "node:crypto";
import { managerId, WorkflowManagerError } from "./recorded-workflow-manager";

const labels = ["reserve-assessment", "confirm-assessment", "reserve-comment", "confirm-comment"] as const;
type DeliveryPhase = (typeof labels)[number];
type DeliveryLedger = { reservationId: string; scopeFingerprint: string; phase: DeliveryPhase; assessment?: string; comment?: string };

function invalid(message: string, status = 400): never {
  throw new WorkflowManagerError(message, status);
}

function integer(value: unknown, min = 0): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) return invalid("The delivery binding is invalid.");
  return value;
}

export function parseCanvasDeliveryCommand(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid("The delivery command is invalid.");
  const request = value as Record<string, unknown>;
  const phase = labels.find(label => label === request.phase);
  if (!phase) return invalid("The delivery phase is invalid.");
  const confirmed = phase.startsWith("confirm-");
  const fingerprint = request.receiptFingerprint;
  if (confirmed ? typeof fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(fingerprint) : fingerprint !== undefined) {
    return invalid("The Canvas receipt fingerprint is invalid.");
  }
  if (typeof request.attemptKey !== "string" || request.attemptKey.length > 500) return invalid("The attempt identity is invalid.");
  let parsed: unknown;
  try { parsed = JSON.parse(request.attemptKey); } catch { return invalid("The attempt identity is invalid."); }
  if (!Array.isArray(parsed) || parsed.length !== 5 || typeof parsed[0] !== "string" || parsed[3] !== "" ||
      !parsed.slice(1, 3).every(id => typeof id === "string" && /^[1-9]\d{0,20}$/.test(id)) ||
      typeof parsed[4] !== "string" || !/^[1-9]\d{0,8}$/.test(parsed[4])) return invalid("An exact Canvas submission revision is required.");
  const course = /^\/courses\/([1-9]\d{0,20})\/gradebook\/speed_grader\/?$/.exec(parsed[0]);
  if (!course) return invalid("The attempt identity is invalid.");
  const section = typeof request.section === "string" && /^([A-Z]{2,8}[0-9]{2,4})-([0-9]{3})-([0-9]{1,12})$/.exec(request.section);
  if (!section || section[2] === "000") return invalid("A verified course section is required.");
  if (typeof request.institutionId !== "string" || !request.institutionId || request.institutionId.length > 160) return invalid("The institution is invalid.");
  const scope = {
    ownerId: managerId(request.ownerId), instanceId: managerId(request.instanceId), workflowId: managerId(request.workflowId),
    workflowVersion: integer(request.workflowVersion, 1), institutionId: request.institutionId,
    institutionRevision: integer(request.institutionRevision), windowId: integer(request.windowId),
    bindingToken: managerId(request.bindingToken), dedicatedWindowSession: managerId(request.dedicatedWindowSession),
  };
  const entryKey = createHash("sha256").update(JSON.stringify(["https://canvas.strayer.edu", course[1], parsed[1], parsed[2], parsed[4]])).digest("hex");
  const scopeFingerprint = createHash("sha256").update(JSON.stringify([scope, section[0]])).digest("hex");
  return {
    ...scope, scopeFingerprint, reservationId: managerId(request.reservationId), phase, entryKey, courseCode: section[1], sectionNumber: section[2],
    receiptFingerprint: confirmed ? fingerprint as string : undefined,
  };
}

type DeliveryCommand = ReturnType<typeof parseCanvasDeliveryCommand>;

export function advanceCanvasDelivery(current: unknown, command: DeliveryCommand): DeliveryLedger {
  if (current == null) {
    if (command.phase !== "reserve-assessment") return invalid("Reserve the assessment before completing Canvas delivery.", 409);
    return { reservationId: command.reservationId, scopeFingerprint: command.scopeFingerprint, phase: command.phase };
  }
  const entry = current as Partial<DeliveryLedger>;
  const previous = labels.findIndex(label => label === entry.phase);
  if (entry.reservationId !== command.reservationId || entry.scopeFingerprint !== command.scopeFingerprint ||
      previous < 0 || labels[previous + 1] !== command.phase ||
      (previous >= 1 && !/^[0-9a-f]{64}$/.test(entry.assessment ?? ""))) {
    return invalid("The attempt already has a delivery record or the next step could not be verified. Review it in Canvas.", 409);
  }
  return {
    reservationId: command.reservationId,
    scopeFingerprint: command.scopeFingerprint,
    phase: command.phase,
    ...(entry.assessment && { assessment: entry.assessment }),
    ...(command.phase === "confirm-assessment" && { assessment: command.receiptFingerprint }),
    ...(command.phase === "confirm-comment" && { comment: command.receiptFingerprint }),
  };
}
