import { describe, expect, it } from "vitest";
import { advanceCanvasDelivery, parseCanvasDeliveryCommand } from "./canvas-delivery-ledger";

const owner = "d83c8385-c209-4b74-bc78-7c00bc2ab701";
const reservation = "d83c8385-c209-4b74-bc78-7c00bc2ab702";
const raw = {
  ownerId: owner, instanceId: owner, workflowId: owner, workflowVersion: 4, institutionId: "strayer",
  institutionRevision: 0, windowId: 3, bindingToken: owner, dedicatedWindowSession: owner,
  attemptKey: JSON.stringify(["/courses/12/gradebook/speed_grader", "34", "56", "", "2"]),
  section: "CIS110-033-1268", reservationId: reservation, phase: "reserve-assessment",
};
const assessment = "a".repeat(64);
const comment = "b".repeat(64);

describe("Canvas delivery records", () => {
  it("requires both distinct receipt steps in order and persists only digests", () => {
    const reserved = advanceCanvasDelivery(null, parseCanvasDeliveryCommand(raw));
    const confirmed = advanceCanvasDelivery(reserved, parseCanvasDeliveryCommand({ ...raw, phase: "confirm-assessment", receiptFingerprint: assessment }));
    const posting = advanceCanvasDelivery(confirmed, parseCanvasDeliveryCommand({ ...raw, phase: "reserve-comment" }));
    expect(advanceCanvasDelivery(posting, parseCanvasDeliveryCommand({ ...raw, phase: "confirm-comment", receiptFingerprint: comment })))
      .toEqual({ reservationId: reservation, scopeFingerprint: parseCanvasDeliveryCommand(raw).scopeFingerprint,
        phase: "confirm-comment", assessment, comment });
  });

  it("does not permit a repeated reservation after an uncertain write", () => {
    const command = parseCanvasDeliveryCommand(raw);
    expect(() => advanceCanvasDelivery(advanceCanvasDelivery(null, command), command)).toThrow(/already has a delivery record/);
  });

  it("refuses a different worker reservation or a comment before assessment confirmation", () => {
    const reserved = advanceCanvasDelivery(null, parseCanvasDeliveryCommand(raw));
    expect(() => advanceCanvasDelivery(reserved, parseCanvasDeliveryCommand({ ...raw, phase: "reserve-comment" }))).toThrow();
    expect(() => advanceCanvasDelivery(reserved, parseCanvasDeliveryCommand({ ...raw, reservationId: owner, phase: "confirm-assessment", receiptFingerprint: assessment }))).toThrow();
    expect(() => advanceCanvasDelivery(reserved, parseCanvasDeliveryCommand({ ...raw, windowId: 55, phase: "confirm-assessment", receiptFingerprint: assessment }))).toThrow();
  });

  it("uses the same ledger key for the exact attempt across workflows and permits the next submission revision", () => {
    const original = parseCanvasDeliveryCommand(raw);
    expect(parseCanvasDeliveryCommand({ ...raw, workflowId: reservation, instanceId: reservation, windowId: 67 }).entryKey).toBe(original.entryKey);
    const next = parseCanvasDeliveryCommand({ ...raw, attemptKey: JSON.stringify(["/courses/12/gradebook/speed_grader/", "34", "56", "", "3"]) });
    expect(next.entryKey).not.toBe(original.entryKey);
  });

  it.each([
    { attemptKey: JSON.stringify(["/courses/12/gradebook/speed_grader", "34", "56", "", ""]) },
    { attemptKey: JSON.stringify(["/courses/12/gradebook/speed_grader", "34", "", "anon", "2"]) },
    { section: "CIS110-000-1268" },
    { phase: "confirm-comment", receiptFingerprint: "Canvas editor cleared" },
    { receiptFingerprint: assessment },
  ])("rejects ambiguous identities and malformed receipts %j", patch => {
    expect(() => parseCanvasDeliveryCommand({ ...raw, ...patch })).toThrow();
  });
});
