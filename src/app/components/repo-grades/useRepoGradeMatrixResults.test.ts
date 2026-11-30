import { afterEach, expect, it, vi } from "vitest";
import { readRepoGradeHistoryAction } from "@/app/actions/repo-grades-dashboard";
import { loadRepoGradeMatrixPages, useRepoGradeMatrixResults } from "./useRepoGradeMatrixResults";

const hooks = vi.hoisted(() => {
  const values: unknown[] = [];
  let cursor = 0;
  let renderPhaseUpdate = false;
  let effect: (() => (() => void) | undefined) | undefined;
  let previousDependencies: readonly unknown[] | undefined;
  let cleanup: (() => void) | undefined;
  return {
    startRender() {
      cursor = 0;
      renderPhaseUpdate = false;
      effect = undefined;
    },
    changed: () => renderPhaseUpdate,
    commit() {
      if (!effect) return;
      cleanup?.();
      cleanup = effect();
    },
    reset() {
      cleanup?.();
      cleanup = undefined;
      previousDependencies = undefined;
      values.length = 0;
    },
    useState<T>(initial: T) {
      const index = cursor++;
      if (!(index in values)) values[index] = initial;
      return [values[index], (next: T | ((previous: T) => T)) => {
        values[index] = typeof next === "function" ? (next as (previous: T) => T)(values[index] as T) : next;
        renderPhaseUpdate = true;
      }];
    },
    useEffect(run: () => (() => void) | undefined, dependencies: readonly unknown[]) {
      if (previousDependencies?.every((value, index) => Object.is(value, dependencies[index]))) return;
      effect = () => {
        previousDependencies = dependencies;
        return run();
      };
    },
  };
});

vi.mock("react", () => ({ useState: hooks.useState, useEffect: hooks.useEffect }));
vi.mock("@/app/actions/repo-grades-dashboard", () => ({ readRepoGradeHistoryAction: vi.fn() }));
vi.mock("./repoFeedbackClipboard", () => ({ recordRepoFeedbackStorage: vi.fn() }));
vi.mock("@/lib/session-diagnostic-log", () => ({ recordSessionDiagnosticEntry: vi.fn() }));

const readHistory = vi.mocked(readRepoGradeHistoryAction);

function render(revision = 0, courseId = "course", accountId: string | null = "owner"): ReturnType<typeof useRepoGradeMatrixResults> {
  hooks.startRender();
  // eslint-disable-next-line react-hooks/rules-of-hooks -- Node fixture supplies React's state slots and effect lifecycle.
  const result = useRepoGradeMatrixResults(courseId, accountId, revision);
  if (hooks.changed()) return render(revision, courseId, accountId);
  hooks.commit();
  return result;
}

function loaded(generation: number, nextBefore: number | null = null) {
  const at = "2026-11-29T20:00:00.000Z";
  return {
    status: "loaded",
    nextBefore,
    rows: [{
      generation, repo: "fixture/student", folder: "assignments/module_14",
      sourceRef: "main", commit: "a".repeat(40), profileFingerprint: "b".repeat(64),
      status: "succeeded", claimedAt: at, settledAt: at, score: generation, feedback: null,
      rubric: null, feedback_retention: null, feedback_sections: null, unexamined_artifacts: null,
      execution_receipts: null, module12_evidence: null, general_execution_evidence: null,
      general_review_feedback: null, review_reason: null,
    }],
  } as const satisfies Awaited<ReturnType<typeof readRepoGradeHistoryAction>>;
}

afterEach(() => {
  hooks.reset();
  readHistory.mockReset();
  vi.useRealTimers();
});

it("loads the first batch once and coalesces revisions in the background behind the established snapshot", async () => {
  vi.useFakeTimers();
  const initial = Promise.withResolvers<ReturnType<typeof loaded>>();
  const background = Promise.withResolvers<ReturnType<typeof loaded>>();
  readHistory.mockReturnValueOnce(initial.promise).mockReturnValueOnce(background.promise).mockResolvedValue(loaded(3));

  expect(render(0)).toMatchObject({ pending: true, checking: true });
  for (const revision of [1, 2, 3]) expect(render(revision).pending).toBe(true);
  expect(readHistory).toHaveBeenCalledTimes(1);

  initial.resolve(loaded(1));
  await vi.advanceTimersByTimeAsync(0);
  const firstReady = render(3);
  expect(firstReady).toMatchObject({ pending: false, checking: true, incomplete: false });
  expect(firstReady.results.size).toBe(1);
  for (const revision of [4, 5, 6]) expect(render(revision).pending).toBe(false);
  expect(readHistory).toHaveBeenCalledTimes(2);

  background.resolve(loaded(2));
  await vi.advanceTimersByTimeAsync(0);
  expect(render(6)).toMatchObject({ pending: false, checking: true });
  await vi.advanceTimersByTimeAsync(0);
  expect(render(6)).toMatchObject({ pending: false, checking: false });
  expect(readHistory.mock.calls).toEqual(Array.from({ length: 3 }, () => ["course", "owner", undefined]));
});

it("clears background checking on timeout, keeps saved scores, and allows an explicit refresh", async () => {
  vi.useFakeTimers();
  const stalled = Promise.withResolvers<ReturnType<typeof loaded>>();
  readHistory.mockResolvedValueOnce(loaded(1)).mockReturnValueOnce(stalled.promise).mockResolvedValueOnce(loaded(2));
  expect(render().pending).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  const initial = render();
  expect(initial.results.size).toBe(1);
  expect(render(1)).toMatchObject({ pending: false, checking: true });
  await vi.advanceTimersByTimeAsync(15_000);
  const failed = render(1);
  expect(failed).toMatchObject({ pending: false, checking: false, incomplete: true });
  expect(failed.results).toEqual(initial.results);

  failed.refresh();
  expect(render(1)).toMatchObject({ pending: true, checking: true });
  await vi.advanceTimersByTimeAsync(0);
  const refreshed = render(1);
  expect(refreshed).toMatchObject({ pending: false, checking: false, incomplete: false });
  stalled.resolve(loaded(9));
  await vi.advanceTimersByTimeAsync(0);
  expect(render(1).results).toBe(refreshed.results);
});

it("discards stale owner and course responses after changing scope", async () => {
  vi.useFakeTimers();
  const stale = Promise.withResolvers<ReturnType<typeof loaded>>();
  readHistory.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(loaded(2));
  expect(render(1, "old-course", "old-owner").pending).toBe(true);
  expect(render(1, "new-course", "new-owner")).toMatchObject({ pending: true, results: new Map() });
  await vi.advanceTimersByTimeAsync(0);
  const latest = render(1, "new-course", "new-owner");
  expect(latest).toMatchObject({ pending: false, checking: false });
  stale.resolve(loaded(9));
  await vi.advanceTimersByTimeAsync(0);
  expect(render(1, "new-course", "new-owner").results).toBe(latest.results);
  expect(readHistory.mock.calls).toEqual([["old-course", "old-owner", undefined], ["new-course", "new-owner", undefined]]);
});

it("bounds a slow batch, preserves its confirmed rows and resumes at the uncompleted cursor", async () => {
  vi.useFakeTimers();
  readHistory.mockImplementation((_course, _account, before) => new Promise((resolve) => {
    setTimeout(() => resolve(loaded((before ?? 3) - 1, (before ?? 100) - 1)), 14_000);
  }));
  const result = loadRepoGradeMatrixPages("course", "owner", undefined, () => true);
  await vi.advanceTimersByTimeAsync(30_000);
  const page = await result;
  expect(page).toMatchObject({ complete: false, nextBefore: 98, courseUnavailable: false });
  expect(page?.results.size).toBe(1);
  expect(readHistory.mock.calls.map(([, , before]) => before)).toEqual([undefined, 99, 98]);
});

it("publishes a fresh score before slower older history finishes, including after a first-page failure", async () => {
  vi.useFakeTimers();
  const older = Promise.withResolvers<ReturnType<typeof loaded>>();
  readHistory.mockRejectedValueOnce(new Error("transport"))
    .mockResolvedValueOnce(loaded(58, 57)).mockReturnValueOnce(older.promise);
  render();
  await vi.advanceTimersByTimeAsync(0);
  const progressive = render();
  expect(progressive).toMatchObject({ pending: false, checking: true, readingOlder: true, readFailed: false });
  expect(progressive.results.size).toBe(1);
  expect(readHistory.mock.calls.map(([, , before]) => before)).toEqual([undefined, undefined, 57]);
  older.resolve(loaded(3));
  await vi.advanceTimersByTimeAsync(0);
  expect(render()).toMatchObject({ checking: false, incomplete: false, readingOlder: false });
});

it("stops after two failed cold reads and distinguishes this from paginated history", async () => {
  vi.useFakeTimers();
  readHistory.mockRejectedValue(new Error("transport"));
  render();
  await vi.advanceTimersByTimeAsync(0);
  expect(render()).toMatchObject({ pending: false, checking: false, incomplete: true, readFailed: true, hasOlder: false });
  expect(readHistory).toHaveBeenCalledTimes(2);
});
