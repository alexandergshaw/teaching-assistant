import { describe, expect, it } from "vitest";
import { parseRecordingRecipe, parseRecordingQueueConfig, parseRecordingSectionInput, recordingSectionScope } from "./recording-workflow";

const step = (kind = "verify", timeSec = 0, target = "Inspect the current course report") => ({ kind, timeSec, target });
const recipe = (steps: unknown[] = [step()]) => ({ title: "Review course evidence", steps });
const queue = { source: "strayer-needs-grading", courseCode: " cis376 ", sections: "all", assignment: "weekly-extra-credit-quiz", weeks: [9, 2], policy: "existing-and-new" };

describe("recording recipe validation", () => {
  it("normalizes explicit selected section entry and preserves canonical portable scope", () => {
    expect(parseRecordingSectionInput(" 33, 030 ")).toEqual(["030", "033"]);
    const selected = { ...queue, courseCode: " cis110 ", sections: ["033", "030"], weeks: [] };
    const value = parseRecordingRecipe({ ...recipe([step("rubricFromReport"), step("generateFeedback", 4)]), queue: selected });
    expect(value.queue).toEqual({ ...selected, courseCode: "CIS110", sections: ["030", "033"] });
    expect(parseRecordingRecipe(JSON.parse(JSON.stringify(value)))).toEqual(value);
    expect(recordingSectionScope(value.queue!.sections)).toBe("sections 030, 033");
    expect(recordingSectionScope("all")).toBe("all sections");
    expect(parseRecordingQueueConfig(queue).sections).toBe("all");
  });
  it.each(["", " ", "0", "000", "1000", "30,030", "33,33", "-1", "30,", "30 33", "1.5", "30,person@example.test"])("rejects invalid section entry %s", entry => {
    expect(() => parseRecordingSectionInput(entry)).toThrow();
  });
  it.each([[], ["000"], ["30"], [30], ["030", "030"], ["1000"], ["-01"], [" 030"], null])("rejects noncanonical saved selected scope %#", sections => {
    expect(() => parseRecordingQueueConfig({ ...queue, sections })).toThrow();
  });
  it("normalizes explicit queue scope and preserves portable round trips", () => {
    const value = parseRecordingRecipe({ ...recipe([step("rubricFromReport"), step("generateFeedback", 4)]), queue });
    expect(value.queue).toEqual({ ...queue, courseCode: "CIS376", weeks: [2, 9] });
    expect(parseRecordingRecipe(JSON.parse(JSON.stringify(value)))).toEqual(value);
    expect(parseRecordingQueueConfig({ ...queue, weeks: [] }).weeks).toEqual([]);
  });
  it("supports all assignments with optional identified weeks without broadening legacy quiz-only scopes", () => {
    for (const weeks of [[], [9, 2]]) {
      const value = parseRecordingRecipe({ ...recipe([step("rubricFromReport"), step("generateFeedback", 4)]), queue: { ...queue, assignment: "all-assignments", weeks } });
      expect(value.queue).toEqual({ ...queue, courseCode: "CIS376", assignment: "all-assignments", weeks: [...weeks].sort((a, b) => a - b) });
      expect(parseRecordingRecipe(JSON.parse(JSON.stringify(value)))).toEqual(value);
    }
    expect(parseRecordingQueueConfig(queue).assignment).toBe("weekly-extra-credit-quiz");
    expect(() => parseRecordingQueueConfig({ ...queue, assignment: "other" })).toThrow();
  });
  it.each([{ ...queue, weeks: [2, 2] }, { ...queue, weeks: ["2"] }, { ...queue, weeks: [0] }, { ...queue, weeks: [100] },
    { ...queue, weeks: [1.5] }, { ...queue, courseCode: "person@example.test" }, { ...queue, sections: "one" },
    { ...queue, source: "other" }, { ...queue, policy: "all" }, { ...queue, credential: "secret" }, null])("rejects invalid queue scope %#", value => {
    expect(() => parseRecordingQueueConfig(value)).toThrow();
  });
  it("keeps generic legacy recipes unchanged and refuses queue configuration on generic or expanded recipes", () => {
    expect(parseRecordingRecipe(recipe())).not.toHaveProperty("queue");
    expect(() => parseRecordingRecipe({ ...recipe(), queue })).toThrow();
    expect(() => parseRecordingRecipe({ ...recipe([step("verify"), step("rubricFromReport", 1), step("generateFeedback", 2)]), queue })).toThrow();
    expect(() => parseRecordingRecipe({ ...recipe(), queue: undefined })).toThrow();
  });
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
