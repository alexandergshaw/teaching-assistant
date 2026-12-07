import { describe, expect, it } from "vitest";
import { updateInstanceDraft, type InstanceDraft } from "./instance-draft";

const blank = (): InstanceDraft => ({ id: "first", workflowId: "workflow", institutionId: "", name: "" });
describe("queued instance form edits", () => {
  it("preserves a quick institution selection followed by a name edit from the same render", () => {
    const rendered = blank();
    const select = (latest: InstanceDraft | undefined) => updateInstanceDraft(latest, rendered.id, { institutionId: "school" });
    const fill = (latest: InstanceDraft | undefined) => updateInstanceDraft(latest, rendered.id, { name: "Evening quizzes" });
    expect(fill(select(rendered))).toEqual({ ...rendered, institutionId: "school", name: "Evening quizzes" });
    expect(select(fill(rendered))).toEqual({ ...rendered, institutionId: "school", name: "Evening quizzes" });
    expect(rendered).toEqual(blank());
  });
  it("retains institution when several name edits queue before rendering", () => {
    let draft: InstanceDraft | undefined = updateInstanceDraft(blank(), "first", { institutionId: "school" });
    for (const name of ["Q", "Qu", "Quiz"]) draft = updateInstanceDraft(draft, "first", { name });
    expect(draft).toMatchObject({ institutionId: "school", name: "Quiz" });
  });
  it("ignores delayed field changes after cancellation or after a different instance form opens", () => {
    expect(updateInstanceDraft(undefined, "first", { name: "stale" })).toBeUndefined();
    const second = { ...blank(), id: "second", institutionId: "other" };
    expect(updateInstanceDraft(second, "first", { institutionId: "stale" })).toBe(second);
  });
});
