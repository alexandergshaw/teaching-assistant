import { expect, it } from "vitest";
import { compactWorkshopCorrection } from "./announcement-schedule-correction";
import type { AnnouncementSection } from "./lecture-recording-announcement";

const quotes = ["Workshop schedule", "Draft: Monday at 10:00 a.m.", "Correction: Tuesday, 2:30 p.m. Central", "Update saved", "The previous Monday listing is obsolete."];
const row = (lines: string[]): AnnouncementSection => ({ id: "schedule", kind: "context", title: "Workshop schedule", instructions: lines, anchors: lines,
  evidence: lines.map(quote => ({ source: "frame", timeSec: 1, quote })) });
const draft = { title: "Workshop update", message: "Hi everyone,\n\nSchedule change.\n\n### New time\n\nPlan for Tuesday.\n\nTuesday afternoon replaces Monday.\n\nBest wishes,", evidenceIds: ["s0_0"] };
it("condenses the captured revision without transferring the new listing's zone to the draft", () => {
  const actual = compactWorkshopCorrection(draft, [row(quotes)]);
  expect(actual.message).toContain("Tuesday, 2:30 p.m. Central. This replaces the draft listing for Monday at 10:00 a.m.");
  expect(String(actual.message).match(/Monday|Tuesday/g)).toHaveLength(2);
  expect(actual.message).toContain("Best wishes,");
});
it.each(["Room B only.", "Only applies if enrolled.", "New: Thursday at 4:00 p.m.", "Submit the form by noon."])("retains separate or conditional facts for full authoring: %s", extra => {
  expect(compactWorkshopCorrection(draft, [row([...quotes, extra])])).toBe(draft);
});
