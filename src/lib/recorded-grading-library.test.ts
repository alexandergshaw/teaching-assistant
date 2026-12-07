import { describe, expect, it } from "vitest";
import { deriveRecordedGradingLibrary } from "./recorded-grading-library";
import type { RecordingRecipe } from "./recording-workflow";

// Independent input fixtures define the accepted pure seam. Listing a saved
// workflow does not qualify an institution variant or authorize execution.
type Family = "canvas" | "blackboard" | "brightspace";
type Institution = { id: string; ownerId: string; lmsType: string };
type SavedVersion = {
  ownerId: string;
  workflowId: string;
  version: number;
  lmsFamily: Family;
  assignmentType: string;
  variant: string | null;
  reviewStatus: "draft" | "reviewed" | "retired";
  recipe: RecordingRecipe;
};

const ownerId = "account-a";
const institution = (id: string, lmsType: string, owner = ownerId): Institution => ({ id, ownerId: owner, lmsType });
const saved = (workflowId: string, lmsFamily: Family, extra: Partial<SavedVersion> = {}): SavedVersion => ({
  ownerId, workflowId, version: 1, lmsFamily, assignmentType: "quiz-report", variant: "standard",
  reviewStatus: "reviewed", recipe: { title: `Review ${workflowId}`, steps: [{ kind: "manual", target: "Confirm the current assignment evidence", timeSec: 0 }] }, ...extra,
});

describe("saved reviewed grading library derived from current owned institutions", () => {
  it("matches all three canonical LMS families and reuses a saved version across same-family institutions", () => {
    const canvas = saved("canvas-report", "canvas");
    const blackboard = saved("blackboard-report", "blackboard");
    const brightspace = saved("brightspace-report", "brightspace");
    expect(deriveRecordedGradingLibrary({
      ownerId,
      institutions: [institution("campus-c1", "canvas"), institution("campus-b", "blackboard"), institution("campus-d", "brightspace"), institution("campus-c2", "canvas")],
      workflows: [brightspace, canvas, blackboard],
    })).toEqual([
      { institutionId: "campus-c1", lmsFamily: "canvas", workflows: [canvas] },
      { institutionId: "campus-b", lmsFamily: "blackboard", workflows: [blackboard] },
      { institutionId: "campus-d", lmsFamily: "brightspace", workflows: [brightspace] },
      { institutionId: "campus-c2", lmsFamily: "canvas", workflows: [canvas] },
    ]);
  });

  it("uses exact owner identity on both institutions and versions even when IDs match another account", () => {
    const own = saved("shared-id", "canvas");
    const other = saved("shared-id", "canvas", { ownerId: "account-b", version: 99 });
    const institutions = [institution("own-campus", "canvas"), institution("foreign-campus", "canvas", "account-b")];
    expect(deriveRecordedGradingLibrary({ ownerId, institutions, workflows: [other, own] })).toEqual([
      { institutionId: "own-campus", lmsFamily: "canvas", workflows: [own] },
    ]);
    expect(deriveRecordedGradingLibrary({ ownerId: "account-b", institutions, workflows: [other, own] })).toEqual([
      { institutionId: "foreign-campus", lmsFamily: "canvas", workflows: [other] },
    ]);
  });

  it("derives newly added institutions immediately and removes or rematches changed current institutions", () => {
    const canvas = saved("canvas-report", "canvas");
    const blackboard = saved("blackboard-report", "blackboard");
    const workflows = [canvas, blackboard];
    expect(deriveRecordedGradingLibrary({ ownerId, institutions: [institution("stable-id", "canvas")], workflows })).toEqual([
      { institutionId: "stable-id", lmsFamily: "canvas", workflows: [canvas] },
    ]);
    expect(deriveRecordedGradingLibrary({ ownerId, institutions: [institution("stable-id", "blackboard"), institution("new-id", "canvas")], workflows })).toEqual([
      { institutionId: "stable-id", lmsFamily: "blackboard", workflows: [blackboard] },
      { institutionId: "new-id", lmsFamily: "canvas", workflows: [canvas] },
    ]);
    expect(deriveRecordedGradingLibrary({ ownerId, institutions: [institution("new-id", "")], workflows })).toEqual([
      { institutionId: "new-id", lmsFamily: null, workflows: [] },
    ]);
    expect(deriveRecordedGradingLibrary({ ownerId, institutions: [], workflows })).toEqual([]);
  });

  it("keeps distinct workflows for one LMS and selects the newest reviewed version without a later draft replacing it", () => {
    const oldest = saved("quiz", "canvas");
    const reviewed = saved("quiz", "canvas", { version: 2 });
    const draft = saved("quiz", "canvas", { version: 3, reviewStatus: "draft" });
    const second = saved("essay", "canvas", { assignmentType: "essay", variant: "rubric" });
    const anotherVariant = saved("essay-alternative", "canvas", { assignmentType: "essay", variant: "points" });
    const retired = saved("retired-only", "canvas", { reviewStatus: "retired" });
    const result = deriveRecordedGradingLibrary({ ownerId, institutions: [institution("campus", "canvas")], workflows: [draft, oldest, second, reviewed, retired, anotherVariant] });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ institutionId: "campus", lmsFamily: "canvas" });
    expect(result[0].workflows).toHaveLength(3);
    expect(result[0].workflows).toEqual(expect.arrayContaining([reviewed, second, anotherVariant]));
  });

  it("normalizes only canonical LMS casing and outer whitespace without guessing from brands URLs or institution names", () => {
    const canvas = saved("canvas-report", "canvas");
    const brightspace = saved("brightspace-report", "brightspace");
    const blackboard = saved("blackboard-report", "blackboard");
    const unknown = ["", "moodle", "other", "D2L", "Blackboard Ultra", "Canvas LMS", "https://canvas.example.edu", "canvas-compatible"];
    expect(deriveRecordedGradingLibrary({
      ownerId,
      institutions: [institution("c", "  CaNvAs "), institution("b", " BLACKBOARD "), institution("d", " Brightspace "), ...unknown.map((value, index) => institution(`unknown-${index}`, value))],
      workflows: [canvas, blackboard, brightspace],
    })).toEqual([
      { institutionId: "c", lmsFamily: "canvas", workflows: [canvas] },
      { institutionId: "b", lmsFamily: "blackboard", workflows: [blackboard] },
      { institutionId: "d", lmsFamily: "brightspace", workflows: [brightspace] },
      ...unknown.map((_, index) => ({ institutionId: `unknown-${index}`, lmsFamily: null, workflows: [] })),
    ]);
  });

  it("represents supported institutions with no matching reviewed workflow instead of borrowing another family's workflow", () => {
    expect(deriveRecordedGradingLibrary({ ownerId, institutions: [institution("c", "canvas"), institution("b", "blackboard")], workflows: [saved("other-family", "brightspace"), saved("unreviewed", "canvas", { reviewStatus: "draft" })] })).toEqual([
      { institutionId: "c", lmsFamily: "canvas", workflows: [] },
      { institutionId: "b", lmsFamily: "blackboard", workflows: [] },
    ]);
  });

  it("excludes incomplete assignment or variant metadata while listing an explicitly unspecified variant without qualifying it", () => {
    const generic = saved("generic-review", "canvas", { variant: null });
    const valid = saved("complete-review", "canvas");
    const incomplete = [
      saved("empty-assignment", "canvas", { assignmentType: "" }),
      saved("blank-assignment", "canvas", { assignmentType: "   " }),
      saved("empty-variant", "canvas", { variant: "" }),
      saved("blank-variant", "canvas", { variant: "   " }),
      { ...saved("missing-assignment", "canvas"), assignmentType: undefined } as unknown as SavedVersion,
      { ...saved("missing-variant", "canvas"), variant: undefined } as unknown as SavedVersion,
    ];
    expect(deriveRecordedGradingLibrary({ ownerId, institutions: [institution("campus", "canvas")], workflows: [...incomplete, generic, valid] })).toEqual([
      { institutionId: "campus", lmsFamily: "canvas", workflows: [generic, valid] },
    ]);
  });

  it("preserves saved recipe/version data and leaves the input snapshots unchanged", () => {
    const workflows = [saved("precise-version", "canvas", { version: 7 })];
    const institutions = [institution("campus", "canvas")];
    const before = JSON.stringify({ institutions, workflows });
    const result = deriveRecordedGradingLibrary({ ownerId, institutions, workflows });
    expect(result).toEqual([{ institutionId: "campus", lmsFamily: "canvas", workflows }]);
    expect(JSON.stringify({ institutions, workflows })).toBe(before);
  });

  it.each(["family", "recipe"] as const)("withholds contradictory equal latest %s versions regardless of their input order", (conflict) => {
    const first = saved("ambiguous", "canvas", { version: 2 });
    const second = conflict === "family" ? { ...first, lmsFamily: "blackboard" as const } : {
      ...first, recipe: { ...first.recipe, steps: [{ kind: "manual" as const, target: "Confirm a different assignment evidence source", timeSec: 0 }] },
    };
    const institutions = [institution("canvas-campus", "canvas"), institution("blackboard-campus", "blackboard")];
    const expected = [
      { institutionId: "canvas-campus", lmsFamily: "canvas", workflows: [] },
      { institutionId: "blackboard-campus", lmsFamily: "blackboard", workflows: [] },
    ];
    for (const workflows of [[first, second], [second, first]]) {
      expect(deriveRecordedGradingLibrary({ ownerId, institutions, workflows })).toEqual(expected);
    }
  });

  it.each(["family", "recipe"] as const)("lets a unique newer reviewed version supersede older %s conflicts in any order", (conflict) => {
    const first = saved("recovered", "canvas", { version: 2 });
    const second = conflict === "family" ? { ...first, lmsFamily: "blackboard" as const } : {
      ...first, recipe: { ...first.recipe, title: "Different saved instructions" },
    };
    const latest = saved("recovered", "brightspace", { version: 3 });
    const institutions = [institution("canvas-campus", "canvas"), institution("blackboard-campus", "blackboard"), institution("brightspace-campus", "brightspace")];
    const expected = [
      { institutionId: "canvas-campus", lmsFamily: "canvas", workflows: [] },
      { institutionId: "blackboard-campus", lmsFamily: "blackboard", workflows: [] },
      { institutionId: "brightspace-campus", lmsFamily: "brightspace", workflows: [latest] },
    ];
    for (const workflows of [[first, second, latest], [second, first, latest], [latest, first, second], [latest, second, first]]) {
      expect(deriveRecordedGradingLibrary({ ownerId, institutions, workflows })).toEqual(expected);
    }
  });
});
