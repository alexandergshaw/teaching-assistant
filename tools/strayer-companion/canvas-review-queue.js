const canvasReviewOrigins = new Set(["https://canvas.rize.education", "https://mpcc.instructure.com"]);

function isCanvasReviewDashboard(raw, origin) {
  if (!canvasReviewOrigins.has(origin)) return false;
  try {
    const url = new URL(raw);
    return url.origin === origin && !url.username && !url.password &&
      ["/", "/dashboard"].includes(url.pathname) && !url.search && !url.hash;
  } catch { return false; }
}

// Runs in the bound Canvas document. Only counts and exact attempt IDs leave it.
async function readCanvasReviewQueue(expectedUrl, reviewed) {
  const id = value => Number.isSafeInteger(value) && value > 0;
  const origin = location.origin;
  const budget = AbortSignal.timeout(25000);
  let pages = 0;
  async function* readPages(path, fields) {
    const first = new URL(path + "?" + new URLSearchParams({ per_page: "100", ...fields }), origin);
    let next = first;
    const seen = new Set();
    while (next) {
      if (location.href !== expectedUrl) throw new Error("The Canvas dashboard changed.");
      if (++pages > 200 || seen.has(next.href)) throw new Error("Canvas returned an incomplete or cyclic grading queue.");
      seen.add(next.href);
      const response = await fetch(next.href, { credentials: "same-origin", redirect: "error", cache: "no-store", signal: budget, headers: { Accept: "application/json" } });
      if (response.status === 401 || response.status === 403) throw new Error("Restore the instructor's Canvas session, then resume.");
      if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) throw new Error("The signed-in Canvas queue could not be read.");
      const page = await response.json();
      if (!Array.isArray(page)) throw new Error("Canvas returned an unexpected grading queue.");
      yield* page;
      const links = response.headers.get("link")?.matchAll(/<([^<>]+)>\s*;\s*rel="?next"?(?=\s*(?:,|;|$))/g);
      const candidates = [...(links || [])];
      if (candidates.length > 1) throw new Error("Canvas returned conflicting pagination.");
      next = candidates.length ? new URL(candidates[0][1], origin) : null;
      if (next && (next.origin !== origin || next.pathname !== first.pathname || next.username || next.password || next.hash ||
          Object.entries(fields).some(([key, value]) => next.searchParams.getAll(key).length !== 1 || next.searchParams.get(key) !== value))) {
        throw new Error("Canvas pagination left the approved grading scope.");
      }
    }
  }
  try {
    if (location.href !== expectedUrl) throw new Error("The Canvas dashboard changed.");
    const assignments = [];
    for await (const course of readPages("/api/v1/courses", { enrollment_type: "teacher", enrollment_state: "active" })) {
      if (!id(course?.id) || course.workflow_state !== "available") continue;
      for await (const assignment of readPages(`/api/v1/courses/${course.id}/assignments`, { bucket: "ungraded", "include[]": "needs_grading_count" })) {
        if (id(assignment?.id) && id(assignment.needs_grading_count)) assignments.push({ courseId: course.id, assignment });
      }
    }
    let candidate = null;
    let review = 0;
    let count = 0;
    const priorRevisions = new Set(reviewed);
    for (const { courseId, assignment } of assignments) {
      count += assignment.needs_grading_count;
      if (assignment.anonymous_grading || assignment.moderated_grading || assignment.group_category_id) {
        review += assignment.needs_grading_count;
        continue;
      }
      if (candidate) continue;
      const rows = readPages(`/api/v1/courses/${courseId}/assignments/${assignment.id}/submissions`, {});
      for await (const row of rows) {
        if (row?.assignment_id !== assignment.id || !id(row.user_id) || !id(row.attempt) ||
            !["submitted", "pending_review"].includes(row.workflow_state) || row.excused || !row.submitted_at ||
            row.grade != null && row.grade_matches_current_submission !== false) continue;
        const revision = [courseId, assignment.id, row.user_id, row.attempt].join(":");
        if (priorRevisions.has(revision)) continue;
        candidate = { courseId, assignmentId: assignment.id, studentId: row.user_id, revision };
        break;
      }
      if (!candidate) review += assignment.needs_grading_count;
    }
    return { ok: true, value: { count, review, candidate } };
  } catch (error) {
    return { ok: false, error: error.name === "TimeoutError" ? "Canvas queue timed out. Resume to scan it again." : error.message };
  }
}

async function watchCanvasReviewQueue(worker) {
  if (watchBusy.has(worker.instanceId) || !["idle", "watching"].includes(worker.state)) return;
  watchBusy.add(worker.instanceId);
  worker.state = "watching";
  try {
    if (!await workerAuthorization(worker)) throw new Error("Restore the signed-in app account and the original window assignment, then resume.");
    const dashboard = await boundTab(worker.tabId, worker.key);
    if (!isCanvasReviewDashboard(dashboard.url, worker.institutionOrigin) || dashboard.windowId !== worker.windowId ||
        dashboard.pendingUrl || dashboard.discarded || dashboard.frozen) throw new Error("Restore the original Canvas dashboard tab, then resume.");
    if (pendingControl(worker)) return;

    // The instructor closes the attempt when finished. A still-open attempt
    // is never replaced or moved, including after the companion wakes up.
    if (Number.isInteger(worker.reviewTabId)) {
      const attempt = await chrome.tabs.get(worker.reviewTabId).catch(error => {
        if (/no tab with id/i.test(error.message)) return null;
        throw error;
      });
      if (attempt) {
        worker.reason = "canvas-review-open";
        worker.status = "An attempt is open in Canvas. Close the attempt tab after reviewing it to continue.";
        return;
      }
      delete worker.reviewTabId;
      worker.reviewedRevisions = [...(worker.reviewedRevisions || []), worker.reviewRevision];
      delete worker.reviewRevision;
      await saveWorkers();
    }
    if (worker.reviewOpening) throw new Error("The previous attempt may already have opened. Inspect the dedicated window before starting another instance.");
    const frames = await chrome.webNavigation.getAllFrames({ tabId: dashboard.id });
    const top = frames?.filter(frame => frame.frameId === 0 && frame.documentLifecycle === "active" && frame.frameType === "outermost_frame" && frame.url === dashboard.url);
    if (top?.length !== 1) throw new Error("The approved Canvas dashboard document could not be verified.");
    const queue = await execute(dashboard.id, readCanvasReviewQueue, [dashboard.url, worker.reviewedRevisions || []], top[0]);
    if (pendingControl(worker)) return;
    worker.reason = "canvas-review-waiting";
    worker.status = queue.count
      ? `${queue.count} Canvas submissions need grading. ${queue.review} require direct review.`
      : "No submissions need grading. Checking again in one minute.";
    if (!queue.candidate) return;
    const { courseId, assignmentId, studentId, revision } = queue.candidate;
    if (![courseId, assignmentId, studentId].every(id => Number.isSafeInteger(id) && id > 0)) throw new Error("Canvas returned an invalid attempt identity.");
    if (typeof revision !== "string" || !new RegExp(`^${courseId}:${assignmentId}:${studentId}:[1-9]\\d*$`).test(revision) ||
        worker.reviewedRevisions?.includes(revision)) throw new Error("Canvas returned an invalid or already reviewed attempt revision.");
    if (!await workerAuthorization(worker)) throw new Error("The saved instance changed before the attempt could open.");
    const confirmed = await boundTab(worker.tabId, worker.key);
    if (confirmed.windowId !== worker.windowId || confirmed.pendingUrl || !isCanvasReviewDashboard(confirmed.url, worker.institutionOrigin)) {
      throw new Error("The approved Canvas dashboard moved before the attempt could open.");
    }
    if (pendingControl(worker)) return;
    const url = new URL(`/courses/${courseId}/gradebook/speed_grader`, worker.institutionOrigin);
    url.search = new URLSearchParams({ assignment_id: String(assignmentId), student_id: String(studentId) }).toString();
    worker.reviewOpening = true;
    await saveWorkers();
    if (pendingControl(worker)) { delete worker.reviewOpening; return; }
    const opened = await chrome.tabs.create({ windowId: worker.windowId, url: url.href, active: false });
    if (!Number.isInteger(opened?.id) || opened.windowId !== worker.windowId) throw new Error("Chrome could not verify the newly opened attempt tab.");
    worker.reviewTabId = opened.id;
    worker.reviewRevision = revision;
    delete worker.reviewOpening;
    worker.reason = "canvas-review-open";
    worker.status = "The next ungraded Canvas attempt opened for instructor review.";
  } catch (error) {
    if (!pendingControl(worker)) {
      worker.state = worker.reviewOpening ? "blocked" : "paused";
      worker.reason = "canvas-review-unavailable";
      worker.status = error.message || "Canvas queue observation could not be verified.";
    }
  } finally {
    if (worker.state === "pausing") worker.state = "paused";
    else if (worker.state === "stopping") worker.state = "stopped";
    else if (worker.state === "watching") worker.state = "idle";
    watchBusy.delete(worker.instanceId);
    if (worker.state !== "idle") await chrome.alarms.clear(alarmName(worker));
    worker.updatedAt = Date.now();
    await saveWorkers();
  }
}

Object.assign(globalThis, { watchCanvasReviewQueue });
