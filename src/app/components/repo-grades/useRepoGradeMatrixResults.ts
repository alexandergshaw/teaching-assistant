import { useEffect, useState } from "react";
import {
  addRepoGradeSavedPage, mergeIncompleteRepoGradeResults, type RepoGradeSavedResult, type RepoGradeSavedResults,
} from "./repoGradesDashboardModel";
import { loadRepoGradeHistoryPage } from "./useRepoGradeHistory";

const EMPTY_RESULTS: RepoGradeSavedResults = new Map();
const MAX_HISTORY_PAGES = 10;
const HISTORY_BATCH_TIMEOUT_MS = 30_000;

export async function loadRepoGradeMatrixPages(
  courseId: string, accountId: string, before: number | undefined, isCurrent: () => boolean,
) {
  const results = new Map<string, RepoGradeSavedResult>();
  const deadline = performance.now() + HISTORY_BATCH_TIMEOUT_MS;
  // Keep the latest status and latest usable score for each repository and folder.
  for (let pageIndex = 0; isCurrent() && pageIndex < MAX_HISTORY_PAGES; pageIndex++) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) break;
    const page = await loadRepoGradeHistoryPage(courseId, accountId, before, isCurrent, remaining);
    if (!isCurrent()) return null;
    if (page.status === "course-unavailable") {
      return { results: EMPTY_RESULTS, complete: false, nextBefore: null, courseUnavailable: true };
    }
    if (page.status !== "loaded") break;
    addRepoGradeSavedPage(results, page.rows);
    if (page.nextBefore === null) return { results, complete: true, nextBefore: null, courseUnavailable: false };
    before = page.nextBefore;
  }
  return { results, complete: false, nextBefore: before ?? null, courseUnavailable: false };
}

type HistoryRequest = {
  id: number;
  courseId: string;
  accountId: string | null;
  historyRevision: string | number;
  background: boolean;
  before?: number;
};

export function useRepoGradeMatrixResults(courseId: string, accountId: string | null, historyRevision: string | number) {
  const [request, setRequest] = useState<HistoryRequest>({ id: 0, courseId, accountId, historyRevision, background: false });
  const [snapshot, setSnapshot] = useState<{
    accountId: string;
    courseId: string;
    requestId: number;
    results: RepoGradeSavedResults;
    complete: boolean;
    nextBefore: number | null;
  } | null>(null);
  const current = snapshot?.accountId === accountId && snapshot.courseId === courseId ? snapshot : null;
  const sameScope = request.courseId === courseId && request.accountId === accountId;
  const checking = accountId !== null && (!sameScope || current?.requestId !== request.id);

  // Keep a page batch in flight while worker progress publishes new revisions.
  // Once it settles, request the latest revision once for the current scope.
  if (!sameScope || (!checking && request.historyRevision !== historyRevision)) {
    setRequest({ id: request.id + 1, courseId, accountId, historyRevision, background: sameScope && !!current });
  }

  useEffect(() => {
    const { accountId, courseId, id, before } = request;
    if (!accountId) return;
    let active = true;
    const load = async () => {
      const page = await loadRepoGradeMatrixPages(courseId, accountId, before, () => active);
      if (!active || !page) return;
      setSnapshot((previous) => ({
        accountId, courseId, requestId: id,
        complete: page.complete, nextBefore: page.nextBefore,
        results: !page.courseUnavailable && (before !== undefined || !page.complete)
          && previous?.accountId === accountId && previous.courseId === courseId
          ? mergeIncompleteRepoGradeResults(previous.results, page.results) : page.results,
      }));
    };
    void load();
    return () => { active = false; };
  }, [request]);

  return {
    results: current?.results ?? EMPTY_RESULTS,
    pending: checking && (!request.background || !current),
    checking,
    incomplete: current?.complete === false,
    hasOlder: current?.nextBefore != null,
    olderComplete: !checking && current?.complete === true && request.before !== undefined,
    loadOlder: () => {
      if (checking || !current || current.nextBefore === null) return;
      const { nextBefore: before, requestId } = current;
      setRequest((previous) => previous.id === requestId ? {
        ...previous, id: previous.id + 1, before, background: false,
      } : previous);
    },
    refresh: () => setRequest((previous) => ({ ...previous, id: previous.id + 1, before: undefined, background: false })),
  };
}
