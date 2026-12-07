import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// Source wiring checks only; browser verification owns rendered behavior.
describe("queue configuration entry points", () => {
  it("exposes editable queue scope after import/recording and directly from each saved row", () => {
    expect(read("../RecordingWorkflowEditor.tsx")).toContain("<RecordingQueueSettings");
    expect(read("RecordedWorkflowManager.tsx")).toContain("<WorkflowQueueSettings workflow={workflow}");
    const saved = read("WorkflowQueueSettings.tsx");
    expect(saved).toContain('action: "setWorkflowQueue"');
    expect(saved).toContain("expectedVersion: editing.version");
    expect(saved).toContain("queue: recipe.queue ?? null");
    expect(saved).toContain("onChange={save}");
    expect(saved).toContain('kind="edit"');
    const fields = read("../RecordingQueueSettings.tsx");
    for (const label of ["Course code", "All sections", "All assignments", "Weekly extra-credit quiz only", "Weeks (optional)", "Startup policy", "unposted feedback draft", "Leave empty for all weeks", "older settings pause automatically", "identifiable Week n label", "own rubric and submitted work"]) expect(fields).toContain(label);
    expect(fields).toContain('queue?.assignment ?? "all-assignments"');
    expect(fields).toContain("Selected sections");
    expect(fields).toContain('label="Section numbers"');
    expect(fields).toContain("parseRecordingSectionInput(sectionNumbers)");
    expect(saved).toContain("recordingSectionScope(workflow.recipe.queue.sections)");
    expect(fields).toContain("disabled={disabled || !supported}");
  });
});
