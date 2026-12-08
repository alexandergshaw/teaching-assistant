import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("./strayer-companion/canvas-review-queue.js", import.meta.url), "utf8");
const rize = "https://canvas.rize.education";
const mpcc = "https://mpcc.instructure.com";
const nativeCourses = [{ id: 10, workflow_state: "available" }, { id: 11, workflow_state: "completed" }];
const nativeSubmission = { assignment_id: 20, user_id: 30, attempt: 2, workflow_state: "submitted", submitted_at: "2026-12-07", grade: null };

function harness(origin, mock = {}) {
  const requests = [];
  const opened = [];
  const directTabs = [];
  const dashboard = { id: 1, windowId: 3, url: origin + "/" };
  const watchBusy = new Set();
  const worker = { instanceId: "worker", tabId: dashboard.id, windowId: dashboard.windowId, state: "idle", institutionOrigin: origin };
  const context = {
    URL, URLSearchParams, AbortSignal, location: new URL(dashboard.url), watchBusy,
    fetch: async (raw, options) => {
      const url = new URL(raw);
      requests.push(url.href);
      assert.equal(url.origin, origin);
      assert.equal(options.credentials, "same-origin");
      assert.equal(options.redirect, "error");
      assert.equal(options.method, undefined);
      if (mock.fetch) return mock.fetch(url, worker);
      const rows = {
        "/api/v1/courses": nativeCourses,
        "/api/v1/courses/10/assignments": [{ id: 20, needs_grading_count: 2 }, { id: 21, needs_grading_count: 1, anonymous_grading: true }],
        "/api/v1/courses/10/assignments/20/submissions": [
          { ...nativeSubmission, user_id: 31, grade: "5", grade_matches_current_submission: true },
          nativeSubmission,
          { ...nativeSubmission, user_id: 32 },
        ],
      }[url.pathname];
      assert.ok(rows, url.pathname);
      return Response.json(rows);
    },
    chrome: {
      tabs: {
        get: async id => {
          const tab = directTabs.find(item => item.id === id);
          if (!tab) throw new Error("No tab with id: " + id);
          return tab;
        },
        create: async input => {
          opened.push(input);
          const tab = { id: 40 + opened.length, windowId: input.windowId };
          directTabs.push(tab);
          return tab;
        },
      },
      webNavigation: { getAllFrames: async () => [{ frameId: 0, frameType: "outermost_frame", documentLifecycle: "active", url: dashboard.url }] },
      alarms: { clear: async () => {} },
    },
    workerAuthorization: async current => mock.authorize ? mock.authorize(current) : true,
    boundTab: async () => dashboard,
    execute: async (_id, fn, args) => {
      const result = await fn(...args);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    pendingControl: current => ["pausing", "stopping", "paused", "stopped"].includes(current.state),
    alarmName: () => "test-alarm",
    saveWorkers: async () => {},
  };
  const api = runInNewContext(source + "\n({isCanvasReviewDashboard, watchCanvasReviewQueue})", context);
  return { ...api, dashboard, worker, requests, opened, directTabs };
}

for (const origin of [rize, mpcc]) {
  test(`${origin} opens one current ungraded attempt, waits while open, and advances`, async () => {
    const h = harness(origin);
    await h.watchCanvasReviewQueue(h.worker);
    assert.equal(h.worker.state, "idle");
    assert.equal(h.worker.reason, "canvas-review-open");
    assert.equal(h.opened.length, 1);
    assert.equal(h.opened[0].url, origin + "/courses/10/gradebook/speed_grader?assignment_id=20&student_id=30");
    const firstScan = h.requests.length;
    await h.watchCanvasReviewQueue(h.worker);
    assert.equal(h.requests.length, firstScan);
    assert.equal(h.opened.length, 1);
    h.directTabs.length = 0;
    await h.watchCanvasReviewQueue(h.worker);
    assert.equal(h.opened.length, 2);
    assert.match(h.opened[1].url, /student_id=32$/);
    assert.ok(h.requests.every(url => !url.includes("due_at") && !url.includes("courses/11/") && !url.includes("/21/submissions")));
  });
}

test("an empty queue discovers a later arrival", async () => {
  let arrived = false;
  const h = harness(rize, { fetch: url => Response.json(url.pathname === "/api/v1/courses" ? nativeCourses :
    url.pathname.endsWith("/assignments") ? (arrived ? [{ id: 20, needs_grading_count: 1 }] : []) : [nativeSubmission]) });
  await h.watchCanvasReviewQueue(h.worker);
  assert.equal(h.worker.reason, "canvas-review-waiting");
  assert.equal(h.opened.length, 0);
  arrived = true;
  await h.watchCanvasReviewQueue(h.worker);
  assert.equal(h.worker.reason, "canvas-review-open");
  assert.equal(h.opened.length, 1);
});

test("auth changes, pause during observation, and off-origin pagination open no attempt", async () => {
  let checks = 0;
  const unauthorized = harness(mpcc, { authorize: () => ++checks === 1 });
  await unauthorized.watchCanvasReviewQueue(unauthorized.worker);
  assert.equal(unauthorized.worker.state, "paused");
  assert.equal(unauthorized.opened.length, 0);

  const paused = harness(rize, { fetch: (_url, worker) => {
    worker.state = "pausing";
    return Response.json([]);
  } });
  await paused.watchCanvasReviewQueue(paused.worker);
  assert.equal(paused.worker.state, "paused");
  assert.equal(paused.opened.length, 0);

  const pagination = harness(rize, { fetch: () => Response.json([], { headers: { link: `<${mpcc}/api/v1/courses>; rel="next"` } }) });
  await pagination.watchCanvasReviewQueue(pagination.worker);
  assert.equal(pagination.worker.state, "paused");
  assert.equal(pagination.requests.length, 1);
  assert.equal(pagination.opened.length, 0);
});

test("the monitor refuses the portal, off-origin pages, attempt pages, and interrupted opens", async () => {
  const h = harness(mpcc);
  assert.equal(h.isCanvasReviewDashboard(mpcc + "/dashboard", mpcc), true);
  assert.equal(h.isCanvasReviewDashboard(rize + "/", mpcc), false);
  assert.equal(h.isCanvasReviewDashboard("https://myapplications.microsoft.com/", mpcc), false);
  assert.equal(h.isCanvasReviewDashboard(mpcc + "/courses/10/gradebook/speed_grader", mpcc), false);
  h.worker.reviewOpening = true;
  await h.watchCanvasReviewQueue(h.worker);
  assert.equal(h.worker.state, "blocked");
  assert.equal(h.opened.length, 0);
});
