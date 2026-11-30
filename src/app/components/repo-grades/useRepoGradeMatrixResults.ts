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
  onNewestPage?: (results: RepoGradeSavedResults) => void, retryNewest = false,
) {
  const results = new Map<string, RepoGradeSavedResult>();
  const deadline = performance.now() + HISTORY_BATCH_TIMEOUT_MS;
  // Keep the latest status and latest usable score for each repository and folder.
  for (let pageIndex = 0; isCurrent() && pageIndex < MAX_HISTORY_PAGES; pageIndex++) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) break;
    let page = await loadRepoGradeHistoryPage(courseId, accountId, before, isCurrent, remaining);
    if (!isCurrent()) return null;
    if (retryNewest && before === undefined && page.status !== "loaded" && page.status !== "course-unavailable") {
      const budget = deadline - performance.now();
      if (budget > 0) page = await loadRepoGradeHistoryPage(courseId, accountId, before, isCurrent, budget);
      if (!isCurrent()) return null;
    }
    if (page.status === "course-unavailable") {
      return { results: EMPTY_RESULTS, complete: false, nextBefore: null, courseUnavailable: true };
    }
    if (page.status !== "loaded") return { results, complete: false, nextBefore: before ?? null, courseUnavailable: false, readFailed: true };
    addRepoGradeSavedPage(results, page.rows);
    if (page.nextBefore === null) return { results, complete: true, nextBefore: null, courseUnavailable: false };
    if (before === undefined) onNewestPage?.(new Map(results));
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
    readingOlder: boolean;
    readFailed: boolean;
    nextBefore: number | null;
  } | null>(null);
  const current = snapshot?.accountId === accountId && snapshot.courseId === courseId ? snapshot : null;
  const sameScope = request.courseId === courseId && request.accountId === accountId;
  const checking = accountId !== null && (!sameScope || current?.requestId !== request.id || current?.readingOlder === true);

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
      const page = await loadRepoGradeMatrixPages(courseId, accountId, before, () => active, (newest) => {
        if (!active) return;
        setSnapshot((previous) => ({
          accountId, courseId, requestId: id, complete: false, nextBefore: null, readingOlder: true, readFailed: false,
          results: previous?.accountId === accountId && previous.courseId === courseId
            ? mergeIncompleteRepoGradeResults(previous.results, newest) : newest,
        }));
      }, !request.background && before === undefined);
      if (!active || !page) return;
      setSnapshot((previous) => ({
        accountId, courseId, requestId: id,
        complete: page.complete, nextBefore: page.nextBefore,
        readingOlder: false, readFailed: page.readFailed === true,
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
    pending: checking && !current?.readingOlder && (!request.background || !current),
    checking,
    incomplete: current?.complete === false,
    readingOlder: current?.readingOlder === true,
    readFailed: current?.readFailed === true,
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
