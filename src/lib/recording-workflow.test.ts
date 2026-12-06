import { describe, expect, it } from "vitest";
import { parseRecordingRecipe } from "./recording-workflow";

const step = (kind = "verify", timeSec = 0, target = "Inspect the current course report") => ({ kind, timeSec, target });
const recipe = (steps: unknown[] = [step()]) => ({ title: "Review course evidence", steps });

describe("recording recipe validation", () => {
  it("preserves meaningful generic actions and uncertainty", () => {
    const value = recipe([step("expand"), step("tab", 2), step("manual", 4, "Confirm the unclear report section manually")]);
    expect(parseRecordingRecipe(value)).toEqual(value);
  });
  it("accepts a report-backed rubric followed by terminal feedback", () => {
    expect(parseRecordingRecipe(recipe([step("rubricFromReport"), step("generateFeedback", 4)])).steps).toHaveLength(2);
  });
  it.each([
    recipe([step("generateFeedback")]),
    recipe([step("rubricFromReport"), step("generateFeedback", 2), step("verify", 3)]),
    recipe([step("rubricFromReport"), step("generateFeedback", 2), step("generateFeedback", 3)]),
    recipe([step("click")]), recipe([step("verify", -1)]), recipe([step("verify", NaN)]),
    recipe([step("verify", 3), step("tab", 2)]), recipe([]),
    { ...recipe(), account: "captured" }, recipe([{ ...step(), selector: "#button" }]),
    recipe([step("manual", 0, "Sign in to the website")]),
    recipe([step("manual", 0, "Submit the rubric")]),
    recipe([step("verify", 0, "Open https://example.test/report")]),
    recipe([step("verify", 0, "Inspect person@example.test")]),
    recipe([step("verify", 0, "Use password from the recording")]),
  ])("rejects unsupported or unsafe recipe %#", (value) => {
    expect(() => parseRecordingRecipe(value)).toThrow();
  });
});
