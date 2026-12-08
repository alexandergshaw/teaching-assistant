importScripts("workflow-windows.js");
importScripts("submission-queue.js");
importScripts("assignment-tab-barrier.js");
importScripts("assignment-assessment.js");
importScripts("canvas-delivery.js");
importScripts("canvas-review-queue.js");
const appOrigin = "https://teaching-assistant-pi.vercel.app";
const canvasOrigin = "https://canvas.strayer.edu";
const reportOrigin = "https://canvadocs.instructure.com";
const running = new Set();
const runningAttempts = new Set();
const workers = new Map();
const watchBusy = new Set();
const workerControls = new WeakMap();
const workerControlRevision = worker => workerControls.get(worker) || 0;
const noteWorkerControl = worker => workerControls.set(worker,workerControlRevision(worker)+1);
let watchAttempts = {};
let workersLoaded;
let workerBindingToken;
const liveWorkerStates = new Set(["running", "pausing", "stopping", "watching", "idle"]);
const workerCapabilities = { explicitStrayerTab: true, genericBoundTab: true, automaticMonitoring: true, watchOpenStrayerAttempts: true, queueDiscovery: true, queueBacklog: true, queueRecovery: true, recordedQueueConfiguration: true, selectedFacSections: true, generalAssignmentAssessment: true, canvasDeliveryPreflight: true, canvasAssessmentCommentDelivery: true, facCourseSelection: true, pauseAtSafeBoundary: true, neverPosts: false, draftByDefault: true, dedicatedWorkflowWindows: true, optionalWindowThumbnails: true, canvasReviewQueue: true };
const alarmName = worker => `ta-worker:${worker.instanceId}`;
const monitoring = mode => mode === "watch" || mode === "queue" || mode === "canvas-review-queue";
const pendingControl = worker => worker && ["pausing", "stopping", "paused", "stopped"].includes(worker.state);
function queueConfigValues(queue) {
  return queue ? [queue.source, queue.courseCode, queue.sections, queue.assignment, queue.weeks, queue.policy] : null;
}
function recipeFingerprint(value) {
  const recipe = parseReplayRecipe(value);
  return JSON.stringify([recipe.title, recipe.steps.map(step => [step.kind, step.target, step.timeSec]), queueConfigValues(recipe.queue)]);
}
async function controlledWorkerResponse(worker) {
  if (worker.state === "pausing") worker.state = "paused";
  if (worker.state === "stopping") worker.state = "stopped";
  worker.status = "Control request acknowledged before observation or execution started.";
  if (monitoring(worker.mode)) await chrome.alarms.clear(alarmName(worker));
  worker.updatedAt = Date.now();
  await saveWorkers();
  return { worker: workerSnapshot(worker) };
}
function approvedWatchScope(raw) {
  if (!attemptKey(raw)) return null;
  const url = new URL(raw);
  return JSON.stringify([url.origin, url.pathname, url.searchParams.get("assignment_id")]);
}

async function loadWorkers() {
  if (!workersLoaded) workersLoaded = (async () => {
    workerBindingToken = (await chrome.storage.session.get("workerBindingToken")).workerBindingToken || crypto.randomUUID();
    await chrome.storage.session.set({ workerBindingToken });
    watchAttempts = (await chrome.storage.session.get("watchAttempts")).watchAttempts || {};
    const saved = (await chrome.storage.session.get("workerInstances")).workerInstances || [];
    for (const worker of saved) {
      if (legacyFacSignInBlock(worker)) {
        await chrome.alarms.create(alarmName(worker), { periodInMinutes: 1 });
      } else if (queueBacklog(worker) && liveWorkerStates.has(worker.state)) {
        recoverQueueBacklog(worker);
        worker.state = worker.state === "stopping" ? "stopped" : worker.state === "pausing" ? "paused" : "idle";
        if (worker.state === "idle") await chrome.alarms.create(alarmName(worker), { periodInMinutes: 1 });
      } else if (monitoring(worker.mode) && ["idle", "watching"].includes(worker.state) && !worker.inFlight) {
        worker.state = "idle";
        await chrome.alarms.create(alarmName(worker), { periodInMinutes: 1 });
      } else if (liveWorkerStates.has(worker.state)) {
        Object.assign(worker, { state: "blocked", reason: "session-restart", status: "The companion restarted during execution or observation. Inspect the attempt before starting a new instance." });
        await chrome.alarms?.clear(alarmName(worker));
      }
      workers.set(worker.instanceId, worker);
    }
  })();
  return workersLoaded;
}
async function watchTick(worker) {
  if (worker.mode === "canvas-review-queue") return watchCanvasReviewQueue(worker);
  if (queueBacklog(worker)) return watchQueueBacklog(worker);
  if (watchBusy.has(worker.instanceId) || !["idle", "watching"].includes(worker.state)) return;
  watchBusy.add(worker.instanceId);
  worker.state = "watching";
  try {
    if (!await workerAuthorization(worker)) {
      worker.state = ["stopping", "stopped"].includes(worker.state) ? "stopped" : "paused";
      worker.reason = "reauthentication-required";
      worker.status = "Sign in to the original account and restore this instance assignment, then explicitly resume observation.";
      await chrome.alarms.clear(alarmName(worker));
      return;
    }
    await workerScope(worker);
    const tabs = worker.mode === "queue" ? await discoverQueueAttempt(worker) : await listRead(() => chrome.tabs.query({ windowId: worker.windowId, url: canvasOrigin + "/courses/*/gradebook/speed_grader*" }), null);
    if (!Array.isArray(tabs)) throw new Error("The assigned window inventory could not be verified.");
    let eligibleCount = 0;
    const resumeTarget = worker.resumeToken ? { tabId: worker.activeTabId, key: worker.activeKey } : null;
    for (const tab of tabs) {
      if (!["watching", "idle"].includes(worker.state)) break;
      if (tab.windowId !== worker.windowId || !tab.url || approvedWatchScope(tab.url) !== worker.approvedScope || tab.discarded || tab.frozen) continue;
      const key = attemptKey(tab.url);
      if (resumeTarget && (tab.id !== resumeTarget.tabId || key !== resumeTarget.key)) continue;
      worker.activeTabId = tab.id;
      worker.activeKey = key;
      await workerScope(worker);
      const report = worker.mode === "queue" ? await readyQueueReport(worker, tab) : await listRead(() => readReport(tab), null);
      if (pendingControl(worker)) break;
      if (!report) throw new Error("An approved open attempt's report is unavailable or ambiguous. Observation stopped without grading it.");
      const revision = JSON.stringify([key, report.name.normalize("NFKC").toLowerCase(), report.week, report.correct]);
      if (watchAttempts[revision] && !(worker.resumeToken && watchAttempts[revision].instanceId === worker.instanceId)) {
        if (worker.mode === "queue") throw new Error("This newly listed attempt already has a recorded dispatch. Review its draft manually.");
        continue;
      }
      const eligibility = worker.resumeToken ? { eligible: true } : await listRead(() => execute(tab.id, pageAction, [tab.url, "watchEligibility", "", report], report.top), null);
      if (!eligibility || typeof eligibility.eligible !== "boolean") throw new Error("The attempt's ungraded state could not be verified. Observation stopped without grading it.");
      if (!eligibility.eligible) {
        if (worker.mode === "queue") throw new Error("The new attempt already has a grade, rubric selection or feedback. Review it manually.");
        continue;
      }
      if (!["watching", "idle"].includes(worker.state)) break;
      if (watchAttempts[revision] && !(worker.resumeToken && watchAttempts[revision].instanceId === worker.instanceId)) {
        if (worker.mode === "queue") throw new Error("This newly listed attempt already has a recorded dispatch. Review its draft manually.");
        continue;
      }
      if (runningAttempts.has(key)) {
        if (worker.mode === "queue") throw new Error("This attempt is already being processed in another instance.");
        continue;
      }
      if (!await workerAuthorization(worker)) {
        worker.state = ["stopping", "stopped"].includes(worker.state) ? "stopped" : "paused";
        worker.reason = "reauthentication-required";
        worker.status = "Sign in to the original Teaching Assistant account, then explicitly resume observation. No new attempt was dispatched.";
        break;
      }
      if (!["watching", "idle"].includes(worker.state)) break;
      if (watchAttempts[revision] && !(worker.resumeToken && watchAttempts[revision].instanceId === worker.instanceId)) {
        if (worker.mode === "queue") throw new Error("This newly listed attempt already has a recorded dispatch. Review its draft manually.");
        continue;
      }
      eligibleCount++;
      watchAttempts[revision] = { instanceId: worker.instanceId, ownerId: worker.ownerId, state: "dispatched" };
      await chrome.storage.session.set({ watchAttempts });
      worker.inFlight = true;
      worker.status = "Preparing one verified ungraded open attempt. No posting or LMS navigation.";
      await saveWorkers();
      const result = await handle({ action: "replay", id: tab.id, key, recipe: worker.recipe, resumeToken: worker.resumeToken }, worker);
      worker.resumeToken = result.resumeToken;
      worker.inFlight = false;
      if (result.cancelled || worker.state === "stopping") worker.state = "stopped";
      else if (result.paused) worker.state = "paused";
      else if (result.resumeToken) worker.state = "manual";
      else if (worker.mode === "queue") { worker.state = "completed"; worker.completedAttempt = true; }
      watchAttempts[revision].state = result.resumeToken ? "paused" : result.cancelled ? "stopped" : "completed";
      await chrome.storage.session.set({ watchAttempts });
      worker.status = result.status;
      if (!["watching", "idle"].includes(worker.state)) break;
      delete worker.activeTabId;
      delete worker.activeKey;
    }
    if (worker.state === "pausing") worker.state = "paused";
    if (worker.state === "stopping") worker.state = "stopped";
    if (["watching", "idle"].includes(worker.state)) {
      worker.state = "idle";
      worker.reason = worker.mode === "queue" ? "waiting-new-submission" : "waiting-open-attempts";
      worker.status = worker.mode === "queue" ? `Watching all ${worker.queueCourseSections?.length || "verified"} approved course sections for one newly listed extra-credit quiz in FAC Needs Grading.` : `Watching approved open attempts only; ${eligibleCount} prepared this check. Existing grades/drafts and previously seen revisions are skipped. Wider queue discovery is unavailable.`;
      delete worker.activeTabId;
      delete worker.activeKey;
    } else await chrome.alarms.clear(alarmName(worker));
  } catch (error) {
    if (worker.mode==="queue" && worker.authorizationReason==="temporary-unavailable" && !worker.inFlight && !pendingControl(worker)) {
      await queueAuthorizationFailure(worker);return;
    }
    if (worker.mode === "queue" && error.retryableFacObservation && !worker.inFlight && !worker.activeTabId && !pendingControl(worker)) {
      worker.state = "idle";
      worker.reason = "retrying-fac-observation";
      worker.status = `FAC observation will retry automatically; the verified baseline is preserved. ${error.message || "The page is still loading."}`;
      return;
    }
    worker.state = "blocked";
    worker.reason = worker.inFlight ? "dispatch-needs-review" : "watch-evidence-unavailable";
    worker.status = error.message || "Observation stopped because attempt evidence could not be verified.";
    await chrome.alarms.clear(alarmName(worker));
  } finally {
    watchBusy.delete(worker.instanceId);
    worker.updatedAt = Date.now();
    try { await saveWorkers(); } catch { worker.state = "blocked"; worker.reason = "status-persistence"; }
  }
}
const ownerProbeTimeoutMs = 4000;
async function readQueueAuthorizationInApp(expectedOrigin, query) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),3000);
  try {
    if (expectedOrigin!=="https://teaching-assistant-pi.vercel.app" || location.origin!==expectedOrigin || top!==self ||
        !["owner","workflowWindow"].includes(query?.probe) || typeof query.workflowId!=="string" || !query.workflowId || typeof query.instanceId!=="string" || !query.instanceId)
      return {ok:true,value:{denied:true}};
    const response=await fetch("/api/recorded-grading-workflows?"+new URLSearchParams(query),{
      method:"GET",credentials:"same-origin",cache:"no-store",redirect:"error",signal:controller.signal,
    });
    if (!response.ok) return {ok:true,value:{denied:true,transient:response.status>=500&&response.status<=599,signIn:response.status===401||response.status===403}};
    let owner;
    try {owner=await response.json();}catch(error){return {ok:true,value:{denied:true,transient:["TypeError","AbortError"].includes(error?.name)}};}
    if (location.origin!==expectedOrigin || top!==self || !owner || typeof owner!=="object" || Array.isArray(owner)) return {ok:true,value:{denied:true}};
    return {ok:true,value:{owner}};
  }catch{return {ok:true,value:{denied:true,transient:true}};}
  finally{clearTimeout(timer);}
}
async function readQueueAuthorizationFromApp(worker,probe) {
  if (worker.mode!=="queue" || !Number.isInteger(worker.appTabId)) return null;
  try {
    const tab=await chrome.tabs.get(worker.appTabId);
    if (!tab.url || new URL(tab.url).origin!==appOrigin || tab.pendingUrl) return null;
    const frames=await chrome.webNavigation.getAllFrames({tabId:tab.id});
    const tops=frames.filter(frame=>frame.frameId===0 && frame.url===tab.url && frame.frameType==="outermost_frame" && frame.documentLifecycle==="active" && frame.documentId);
    if(tops.length!==1)return null;
    return await execute(tab.id,readQueueAuthorizationInApp,[appOrigin,{probe,workflowId:worker.workflowId,instanceId:worker.instanceId}],tops[0]);
  }catch{return null;}
}
async function readWorkerOwner(worker, probe = "owner") {
  for (let attempt = 0; attempt < 2; attempt++) {
    const abort = new AbortController();
    let timer;
    try {
      const query = new URLSearchParams({ probe, workflowId: worker.workflowId, instanceId: worker.instanceId });
      const timeoutMs=probe==="owner"?ownerProbeTimeoutMs:3000;
      const timeout = new Promise((_,reject) => { timer = setTimeout(() => { abort.abort(); reject(new Error("Owner probe timed out.")); }, timeoutMs); });
      const result = await Promise.race([(async () => {
        const response = await fetch(appOrigin + "/api/recorded-grading-workflows?" + query, { credentials: "include", cache: "no-store", redirect: "error", signal: abort.signal });
        // Extension-origin cookies can be unavailable while the original app
        // document remains signed in. Only 401 permits this same-endpoint,
        // first-party read; explicit denial or mismatched data never does.
        if (response.status===401) return await readQueueAuthorizationFromApp(worker,probe)||{denied:true,signIn:true};
        if (!response.ok) return { denied: true, transient: response.status >= 500 && response.status <= 599, signIn: response.status === 401 || response.status === 403 };
        let owner;
        try { owner = await response.json(); } catch (error) {
          // Malformed/protocol JSON is a definite refusal. A body transport
          // abort/rejection has the same bounded retry as the fetch itself.
          return { denied: true, transient: ["TypeError","AbortError"].includes(error?.name) };
        }
        if (!owner || typeof owner !== "object" || Array.isArray(owner)) return { denied: true };
        return { owner };
      })(), timeout]);
      if (result.denied) {
        if (result.transient && attempt === 0) continue;
        worker.authorizationReason = result.transient ? "temporary-unavailable" : result.signIn ? "sign-in-required" : "assignment-changed";
        return null;
      }
      return result.owner;
    } catch {
      if (attempt === 1) { worker.authorizationReason = "temporary-unavailable"; return null; }
    } finally { clearTimeout(timer); }
  }
  return null;
}
async function workerAuthorization(worker, suppliedOwner) {
  worker.authorizationReason = "assignment-changed";
  const owner = suppliedOwner || await readWorkerOwner(worker);
  if (!owner) return false;
  worker.authorizationReason = "assignment-changed";
  try {
    const savedDelivery = parseCanvasDelivery(owner.canvasDelivery);
    const requestedDelivery = parseCanvasDelivery(worker.canvasDelivery);
    if ((owner.canvasReviewQueue === true) !== (worker.mode === "canvas-review-queue")) return false;
    if (!!savedDelivery !== !!requestedDelivery || savedDelivery && !workerCapabilities.canvasAssessmentCommentDelivery) return false;
    if (owner?.workflowVersion !== undefined && owner.workflowVersion !== worker.workflowVersion) return false;
    if (worker.recipe.queue) {
      if (owner?.workflowVersion !== worker.workflowVersion || !owner.queueConfig) return false;
      const saved = parseReplayRecipe({ ...worker.recipe, queue: owner.queueConfig }).queue;
      if (JSON.stringify(queueConfigValues(saved)) !== JSON.stringify(queueConfigValues(worker.recipe.queue))) return false;
    } else if (owner?.queueConfig) return false;
    const verified = owner.ownerId === worker.ownerId && owner.windowId === worker.windowId && owner.institutionId === worker.institutionId && owner.institutionOrigin === worker.institutionOrigin && owner.bindingToken === worker.bindingToken;
    if (!verified) return false;
    if (worker.mode === "queue") {
      await loadDedicatedWindows();
      const record = dedicatedWindows.get(dedicatedKey(worker));
      if (!record || record.windowId !== worker.windowId || record.bindingToken !== worker.bindingToken ||
          record.dedicatedWindowSession !== worker.dedicatedWindowSession || record.institutionId !== worker.institutionId || record.institutionOrigin !== canvasOrigin) return false;
      // Network authorization has its own budget; never wrap it in the short
      // Chrome inventory timeout or erase transient-vs-denied classification.
      const probe = await readWorkerOwner(worker,"workflowWindow");
      if (!probe) return false;
      if (probe.ownerId !== record.ownerId || probe.workflowId !== record.workflowId || probe.instanceId !== record.instanceId ||
          probe.url !== record.url || !dedicatedCommitted(record,probe)) { worker.authorizationReason="assignment-changed";return false; }
    }
    if (verified) worker.authorizationReason = "verified";
    return verified;

  } catch { return false; }
}
async function queueAuthorizationFailure(worker) {
  if (pendingControl(worker)) return;
  if (worker.mode === "queue" && worker.authorizationReason === "temporary-unavailable") {
    worker.state="idle";
    worker.reason="retrying-authorization";
    worker.status="The account check is temporarily unavailable. The original queue, drafts and reservations are preserved; authorization will retry before any action.";
    await chrome.alarms.create(alarmName(worker),{periodInMinutes:1});
  } else {
    worker.state="paused";
    worker.reason="reauthentication-required";
    worker.status="Restore the original account and exact saved assignment, then recover this same queue.";
    await chrome.alarms.clear(alarmName(worker));
  }
}
const workerSnapshot = worker => {
  const snapshot = { ...worker };
  // These fields contain execution state and native attempt evidence private to the companion.
  for (const field of ["recipe", "resumeToken", "authorizationReason", "activeNativeUrl", "activeNativeFrozen", "queueBaseline",
    "queueCandidate", "queueTitle", "queueFilters", "queueScope", "queueCourseSections", "queueItems",
    "reviewOpening", "reviewTabId", "reviewRevision", "reviewedRevisions", "facSignInRecovery",
    "assignmentTabs", "assignmentOpening", "assignmentAdoptUrl", "assignmentCourseIds"]) delete snapshot[field];
  return queueBacklog(worker) ? { ...snapshot, queueCounts: queueBacklogCounts(worker), queueDiagnostics: queueDiagnostics(worker) } : snapshot;
};
async function saveWorkers() {
  await chrome.storage.session.set({ workerInstances: [...workers.values()] });
}
async function workerScope(worker) {
  if (!worker) return;
  if (worker.mode === "queue") { await verifyFacQueueWindow(worker); await clearTerminalQueueTarget(worker); }
  if (worker.mode === "queue" && !worker.activeTabId) return;
  if (worker.mode === "queue" && (!worker.queueCandidate || attemptKey(worker.queueCandidate) !== worker.activeKey)) throw new Error("The queue attempt does not match the verified FAC link.");
  const verified = await listRead(async () => {
    const tab = await boundTab(worker.activeTabId || worker.tabId, worker.activeKey || worker.key);
    return tab.windowId === worker.windowId && (worker.mode !== "queue" || !tab.pendingUrl && verifyQueueNativeTab(worker,tab)) && new URL(tab.url).origin === worker.institutionOrigin && (!worker.approvedScope || approvedWatchScope(tab.url) === worker.approvedScope);
  }, false);
  if (!verified) throw new Error("The assigned tab moved, closed, changed institution or could not be verified. Start a new explicitly selected instance.");
}
async function workerAction(message) {
  if (message.action === "workerWindows") {
    await loadWorkers();
    const listed = await handle({ action: "list" });
    const windows = new Map();
    const scopedTabs = await Promise.all(listed.tabs.map(item => listRead(async () => {
      const tab = await boundTab(item.id, item.key);
      return Number.isInteger(tab.windowId) ? { tab, item } : null;
    }, null)));
    const queues = await dedicatedFacTabs(message.ownerId,message.appTabId);
    for (const queue of queues) {
      const index = scopedTabs.findIndex(scoped => scoped?.tab.id === queue.tab.id);
      if (index >= 0) scopedTabs[index] = queue;
      else scopedTabs.push(queue);
    }
    for (const scoped of scopedTabs) {
      if (!scoped) continue;
      const { tab, item } = scoped;
      if (!windows.has(tab.windowId)) windows.set(tab.windowId, { id: tab.windowId, tabs: [] });
      const origin = new URL(tab.url).origin;
      windows.get(tab.windowId).tabs.push({ ...item, origin,
        ...(["https://canvas.rize.education", "https://mpcc.instructure.com"].includes(origin) &&
          isCanvasReviewDashboard(tab.url, origin) && { canvasDashboard: true }) });
    }
    return { version: "1.6.1", bindingToken: workerBindingToken, capabilities: workerCapabilities, windows: [...windows.values()] };
  }
  if (typeof message.ownerId !== "string" || !message.ownerId.trim() || message.ownerId.length > 200) throw new Error("An explicit account is required.");
  await loadWorkers();
  if (message.action === "workerPrepareQueue") return prepareQueueTab(message);
  if (message.action === "workerStatus") return { workers: [...workers.values()].filter(worker => worker.ownerId === message.ownerId && (!message.instanceId || worker.instanceId === message.instanceId)).map(workerSnapshot), capabilities: workerCapabilities };
  if (message.action === "workerStopOwner") {
    for (const entry of workers.values()) {
      if (entry.ownerId !== message.ownerId) continue;
      noteWorkerControl(entry);
      await chrome.alarms.clear(alarmName(entry));
      if (liveWorkerStates.has(entry.state) && (!monitoring(entry.mode) || watchBusy.has(entry.instanceId))) entry.state = "stopping";
      else if ([...liveWorkerStates, "paused", "manual"].includes(entry.state)) entry.state = "stopped";
      entry.reason = "account-session-ended";
      entry.status = "Account session ended. In-flight actions must settle; no further actions will start.";
      entry.updatedAt = Date.now();
    }
    await saveWorkers();
    return { workers: [...workers.values()].filter(entry => entry.ownerId === message.ownerId).map(workerSnapshot) };
  }
  if (typeof message.instanceId !== "string" || !message.instanceId.trim() || message.instanceId.length > 200) throw new Error("An explicit instance is required.");
  const previous = workers.get(message.instanceId);
  if (previous && previous.ownerId !== message.ownerId) throw new Error("This instance belongs to another account.");
  if (message.action === "workerPause" || message.action === "workerStop") {
    if (!previous) throw new Error("The instance was not found.");
    noteWorkerControl(previous);
    if (monitoring(previous.mode)) await chrome.alarms.clear(alarmName(previous));
    if (monitoring(previous.mode) && !watchBusy.has(previous.instanceId) && ["watching", "idle"].includes(previous.state)) {
      previous.state = message.action === "workerStop" ? "stopped" : "paused";
      previous.status = "Observation suspended. No further attempts will be inspected.";
      await saveWorkers();
      return { worker: workerSnapshot(previous) };
    }
    if (liveWorkerStates.has(previous.state)) {
      previous.state = message.action === "workerStop" ? "stopping" : previous.state === "stopping" ? "stopping" : "pausing";
      previous.status = previous.canvasDelivery
        ? "Waiting for the current Canvas action to finish. Check its submission receipt before resuming."
        : "Waiting for the current action to finish. It may already have changed the unposted draft.";
    } else if (message.action === "workerStop") {
      previous.state = "stopped";
      previous.status = "Stopped. No automatic monitoring or further replay.";
      delete previous.resumeToken;
    }
    previous.updatedAt = Date.now();
    await saveWorkers();
    return { worker: workerSnapshot(previous) };
  }
  if (message.action === "workerRecoverQueue") return recoverExistingQueue(previous,message);
  if (message.action === "workerAdoptCanvasDelivery") return adoptExistingQueueDelivery(previous,message);
  if (message.action !== "workerStart") throw new Error("Unsupported worker action.");
  const canvasDelivery = parseCanvasDelivery(message.canvasDelivery);
  if (canvasDelivery && !workerCapabilities.canvasAssessmentCommentDelivery) throw new Error("Canvas submission is not enabled in this companion. Durable consent and persisted save receipts must be verified before delivery can start.");
  if (!Number.isInteger(message.windowId) || !Number.isInteger(message.tabId) || typeof message.key !== "string" || typeof message.workflowId !== "string" || !message.workflowId.trim() || !Number.isSafeInteger(message.workflowVersion) || message.workflowVersion < 1) throw new Error("Select a workflow version, Chrome window and supported attempt tab explicitly.");
  const recipe = parseReplayRecipe(message.recipe);
  const mode = message.mode || "once";
  if (canvasDelivery && (mode !== "queue" || message.queuePolicy!=="existing-and-new" || recipe.queue?.policy!=="existing-and-new" || message.institutionOrigin !== canvasOrigin || recipe.queue?.assignment !== "all-assignments"))
    throw new Error("Canvas delivery requires an explicitly saved Strayer all-assignment FAC queue.");
  if (previous && !!parseCanvasDelivery(previous.canvasDelivery) !== !!canvasDelivery) throw new Error("A paused worker must retain its original delivery policy.");
  if (message.queuePolicy !== undefined && (mode !== "queue" || !["existing-and-new", "one-new"].includes(message.queuePolicy))) throw new Error("Unsupported queue policy.");
  if (mode === "queue" && recipe.queue && (message.queuePolicy || "one-new") !== recipe.queue.policy) throw new Error("The explicit queue policy must match the saved recording.");
  if (mode === "watch" && recipe.queue) throw new Error("A recorded FAC queue configuration requires explicit queue mode or single Run.");
  if (previous && previous.queuePolicy !== message.queuePolicy) throw new Error("A paused instance must keep its original queue policy.");
  if (!["once", "watch", "queue", "canvas-review-queue"].includes(mode)) throw new Error("Unsupported execution mode.");
  if (mode === "canvas-review-queue" && (!canvasReviewOrigins.has(message.institutionOrigin) || recipe.queue ||
    recipe.steps.some(step => !["verify", "manual"].includes(step.kind)))) throw new Error("Canvas queue review requires an assigned Rize or MPCC review workflow.");
  if ((mode === "watch" || mode === "queue") && (message.institutionOrigin !== canvasOrigin || recipe.steps.length > 2 || recipe.steps[0].kind !== "rubricFromReport" || recipe.steps.some(step => !["rubricFromReport", "generateFeedback"].includes(step.kind)))) throw new Error("Watch requires a reviewed Strayer report-backed rubric workflow, optionally followed by feedback. Other workflows require explicit single Run.");
  if (message.bindingToken !== workerBindingToken || typeof message.institutionId !== "string" || !message.institutionId.trim() || typeof message.institutionOrigin !== "string") throw new Error("Refresh Chrome windows and select the institution explicitly.");
  const institutionUrl = new URL(message.institutionOrigin);
  if (institutionUrl.protocol !== "https:" || institutionUrl.origin !== message.institutionOrigin) throw new Error("The institution requires an exact HTTPS origin.");
  if (previous && !["paused", "manual"].includes(previous.state)) throw new Error("This instance already started. Reconcile its status; use a new instance for another attempt.");
  if (previous?.inFlight) {
    previous.state = "blocked";
    previous.reason = "dispatch-needs-review";
    previous.status = "The previous action has not settled. Inspect its preserved draft before starting more work.";
    await chrome.alarms.clear(alarmName(previous));
    await saveWorkers();
    return { worker: workerSnapshot(previous) };
  }
  if (previous && ((previous.mode || "once") !== mode || previous.institutionId !== message.institutionId || previous.institutionOrigin !== message.institutionOrigin || previous.windowId !== message.windowId || previous.tabId !== message.tabId || previous.key !== message.key || previous.workflowId !== message.workflowId || previous.workflowVersion !== message.workflowVersion || recipeFingerprint(previous.recipe) !== recipeFingerprint(recipe))) throw new Error("A paused instance must keep its exact mode, institution, window, tab and workflow version.");
  for (const other of workers.values()) {
    if (mode === "canvas-review-queue" && other.mode === mode && other.instanceId !== message.instanceId &&
      other.institutionOrigin === message.institutionOrigin && [...liveWorkerStates, "paused"].includes(other.state)) {
      throw new Error("This Canvas institution already has a queue monitor. Stop that instance before starting another.");
    }
    if (other.instanceId !== message.instanceId && liveWorkerStates.has(other.state) && (other.windowId === message.windowId ||
        other.key === message.key && !(mode === "queue" && other.mode === "queue" && message.key === facQueueUrl)))
      throw new Error("This Chrome window or attempt is already assigned to an active instance.");
    if (mode === "once" && other.instanceId !== message.instanceId && other.key === message.key && (other.completedAttempt || other.state === "completed")) throw new Error("This attempt already completed in another instance. Review it manually; automatic repeat is blocked.");
  }
  const worker = { ownerId: message.ownerId, instanceId: message.instanceId, institutionId: message.institutionId, institutionOrigin: message.institutionOrigin, bindingToken: workerBindingToken, workflowId: message.workflowId, workflowVersion: message.workflowVersion, windowId: message.windowId, tabId: message.tabId, key: message.key, recipe, state: "running", reason: "", status: "Running the explicitly selected attempt once. Automatic monitoring is unavailable.", updatedAt: Date.now(), ...(previous?.resumeToken ? { resumeToken: previous.resumeToken } : {}) };
  if (canvasDelivery) worker.canvasDelivery = canvasDelivery;
  if (message.institutionRevision !== undefined) worker.institutionRevision = message.institutionRevision;
  worker.mode = mode;
  if (mode === "canvas-review-queue" && previous) {
    worker.reviewTabId = previous.reviewTabId;
    worker.reviewOpening = previous.reviewOpening;
    worker.reviewRevision = previous.reviewRevision;
    worker.reviewedRevisions = previous.reviewedRevisions;
  }
  if (Number.isInteger(message.appTabId)) worker.appTabId = message.appTabId;
  else if (previous?.appTabId) worker.appTabId = previous.appTabId;
  if (message.queuePolicy || mode === "queue" && recipe.queue?.assignment === "all-assignments") {
    if (message.queuePolicy) worker.queuePolicy = message.queuePolicy;
    worker.queueItems = previous?.queueItems || [];
    worker.queueInitialized = previous?.queueInitialized || false;
    for (const field of ["assignmentTabs","assignmentOpening","assignmentCourseIds","reviewTabId","reviewOpening"])
      if (previous?.[field] !== undefined) worker[field] = previous[field];
  }
  if (mode === "queue") {
    if (worker.key !== facQueueUrl || recipe.steps.length !== 2 || recipe.steps[1].kind !== "generateFeedback" || !message.dedicatedWindowSession || (previous && previous.dedicatedWindowSession !== message.dedicatedWindowSession)) throw new Error("Select the bound FAC Needs Grading tab in this dedicated Strayer window and a rubric plus feedback workflow.");
    worker.dedicatedWindowSession = message.dedicatedWindowSession;
    if (previous?.queueBaseline) {
      worker.queueBaseline = previous.queueBaseline;
      worker.queueScope = previous.queueScope;
      worker.queueFilters = previous.queueFilters;
      worker.queueCourseSections = previous.queueCourseSections;
    }
    if (previous?.queueCandidate) { worker.queueCandidate = previous.queueCandidate; worker.queueWeek = previous.queueWeek; worker.queueTitle = previous.queueTitle; }
  }
  if (previous?.activeTabId) Object.assign(worker, { activeTabId: previous.activeTabId, activeKey: previous.activeKey, approvedScope: previous.approvedScope,
    activeNativeUrl:previous.activeNativeUrl,activeNativeFrozen:previous.activeNativeFrozen });
  // Reserve synchronously before any Chrome await so concurrent starts collide.
  workers.set(worker.instanceId, worker);
  await saveWorkers();
  if (!await workerAuthorization(worker)) {
    if (mode === "queue") { await queueAuthorizationFailure(worker);await saveWorkers();return {worker:workerSnapshot(worker)}; }
    worker.state = ["stopping", "stopped"].includes(worker.state) ? "stopped" : "paused";
    worker.reason = "reauthentication-required";
    worker.status = "Sign in to the original account and restore this instance's exact window assignment before resuming.";
    await saveWorkers();
    return { worker: workerSnapshot(worker) };
  }
  try {
    if (queueBacklog(worker)) {
      await verifyFacQueueWindow(worker);
      if (!await queueAssignmentBarrier(worker)) return {worker:workerSnapshot(worker)};
    }
    await workerScope(worker); await saveWorkers();
  }
  catch (error) {
    if (mode === "queue" && worker.authorizationReason === "temporary-unavailable") await queueAuthorizationFailure(worker);
    else { worker.state = "blocked"; worker.reason = "scope-unavailable"; worker.status = error.message; }
    await saveWorkers(); return { worker: workerSnapshot(worker) };
  }
  if (pendingControl(worker)) return controlledWorkerResponse(worker);
  if (monitoring(mode)) {
    const selected = mode === "queue" ? await exactFacQueueTab(worker.tabId, worker.windowId) : await boundTab(worker.tabId, worker.key);
    if (pendingControl(worker)) return controlledWorkerResponse(worker);
    worker.approvedScope = mode === "watch" ? approvedWatchScope(selected.url) : previous?.approvedScope || null;
    if (mode === "watch" && !worker.approvedScope || mode === "canvas-review-queue" && !isCanvasReviewDashboard(selected.url, worker.institutionOrigin)) {
      worker.state = "blocked"; worker.reason = "unsupported-watch-scope"; await saveWorkers(); return { worker: workerSnapshot(worker) };
    }
    worker.state = "idle";
    worker.status = mode === "canvas-review-queue" ? "Reading the assigned Canvas grading queue." : mode === "queue" ? "Reading the FAC queue before watching for a new approved-course extra-credit quiz." : "Watching only verified open attempts in the approved Chrome window, course and assignment. No queue discovery or navigation.";
    await saveWorkers();
    if (pendingControl(worker)) return controlledWorkerResponse(worker);
    await chrome.alarms.create(alarmName(worker), { periodInMinutes: 1 });
    if (pendingControl(worker)) return controlledWorkerResponse(worker);
    Promise.resolve().then(() => watchTick(worker)).catch(() => {});
    return { worker: workerSnapshot(worker) };
  }
  Promise.resolve().then(async () => {
    try {
      const result = await handle({ action: "replay", id: worker.tabId, key: worker.key, recipe: worker.recipe, resumeToken: worker.resumeToken }, worker);
      worker.resumeToken = result.resumeToken;
      worker.state = result.cancelled || ["stopping", "stopped"].includes(worker.state) ? "stopped" : result.paused ? "paused" : result.resumeToken ? "manual" : "completed";
      if (!result.paused && !result.resumeToken && !result.cancelled) worker.completedAttempt = true;
      worker.status = result.status;
    } catch (error) {
      worker.state = "blocked";
      worker.reason = error.uncertain ? "generation-uncertain" : "replay-blocked";
      worker.status = error.message || "Replay could not be verified. Inspect the assigned attempt.";
    }
    worker.updatedAt = Date.now();
    try { await saveWorkers(); } catch { worker.state = "blocked"; worker.reason = "status-persistence"; worker.status = "Execution ended but its status could not be saved. Inspect the attempt."; }
  });
  return { worker: workerSnapshot(worker) };
}
const listReadTimeoutMs = 1500;

// A suspended renderer can leave Chrome reads pending indefinitely.
function listRead(read, fallback) {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(fallback), listReadTimeoutMs);
    Promise.resolve().then(read).then(value => {
      clearTimeout(timer);
      resolve(value);
    }, () => {
      clearTimeout(timer);
      resolve(fallback);
    });
  });
}

function attemptKey(raw) {
  const native=nativeQueueAttempt(raw);
  if(!native)return null;
  const url = new URL(raw);
  if (url.origin !== canvasOrigin || !/^\/courses\/\d+\/gradebook\/speed_grader\/?$/.test(url.pathname)) return null;
  const ids = [url.searchParams.get("assignment_id")||"",url.searchParams.get("student_id")||"","",url.searchParams.get("facAttempt")||""];
  return ids[0] && (ids[1] || ids[2]) ? JSON.stringify([url.pathname, ...ids]) : null;
}

// This function is serialized by Chrome. Keep every DOM helper inside it.
async function pageAction(expectedUrl, action, target, report) {
  let dispatched = false;
  async function run() {
  const norm = value => String(value || "").normalize("NFKC").replace(/[\s\u200B]+/g, " ").trim();
  const visible = el => !!el?.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
  const text = el => norm(el?.innerText ?? el?.textContent);
  const nativeText = el => norm(el?.textContent);
  const identity = value => norm(value).toLowerCase();
  const fail = message => { throw new Error(message); };
  const guard = () => {
    if(location.href===expectedUrl)return;
    try {
      const expected=new URL(expectedUrl),current=new URL(location.href);
      if(expected.origin==="https://canvas.strayer.edu"&&/^\/courses\/[1-9][0-9]*\/gradebook\/speed_grader\/?$/.test(expected.pathname)) {
        expected.searchParams.sort();current.searchParams.sort();if(expected.href===current.href)return;
      }
    }catch{}
    fail("The selected page or attempt changed. Refresh the list.");
  };
  function learnerLabel(expectedName) {
    // Canvas nests the learner controls inside a second, page-wide navigation.
    // A landmark owns a heading only when it is the heading's nearest nav.
    const navs = [...document.querySelectorAll("nav")].filter(nav => visible(nav) &&
      [...nav.querySelectorAll("h2")].some(h => h.closest("nav") === nav && nativeText(h) === "Student navigation"));
    if (navs.length !== 1) fail("The student navigation region is missing or ambiguous.");
    const buttons = [...navs[0].querySelectorAll("button")].filter(visible);
    const controlName = button => norm(button.getAttribute("aria-label")) || nativeText(button);
    if (buttons.length !== 3 || controlName(buttons[0]) !== "Previous student" || controlName(buttons[2]) !== "Next student") fail("The student navigation direction controls are missing or ambiguous.");
    const middle = buttons[1];
    const leaves = [...middle.querySelectorAll("span")].filter(span => !span.children.length).map(nativeText).filter(Boolean);
    const labels = [...new Set(leaves.length ? leaves : [nativeText(middle)].filter(Boolean))];
    // Accept only an exact whole learner label and its own initials. Never use
    // substrings or rendered line breaks to decide which student is selected.
    const candidates = labels.filter(label => {
      if (expectedName && identity(label) !== identity(expectedName)) return false;
      const words = norm(label).split(" ");
      const initials = new Set([words.map(word => [...word][0]).join(""), words.length > 1 ? [...words[0]][0] + [...words.at(-1)][0] : ""].map(identity));
      const onlyInitials = value => {
        const compact = identity(value).replace(/\s/g, "");
        return !compact || [...initials].filter(Boolean).some(initial => compact.length % initial.length === 0 && initial.repeat(compact.length / initial.length) === compact);
      };
      const whole = identity(nativeText(middle)).split(identity(label));
      return whole.length === 2 && whole.every(onlyInitials) && labels.every(other => identity(other) === identity(label) || initials.has(identity(other)));
    });
    if (candidates.length !== 1) fail("The report and selected student do not uniquely match: missing or conflicting learner labels.");
    return candidates[0];
  }
  guard();
  if (action === "label") {
    const name = learnerLabel();
    const assignment = new URL(expectedUrl).searchParams.get("assignment_id");
    const course = new URL(expectedUrl).pathname.match(/^\/courses\/(\d+)/)?.[1];
    const titles = new Set([...document.querySelectorAll("a[href]")].filter(el => visible(el) && new URL(el.href).pathname === `/courses/${course}/assignments/${assignment}`).map(text));
    return name && titles.size === 1 ? `${[...titles][0]} — ${name}` : "";
  }
  if (action === "report") {
    if (!Number.isInteger(report?.frameIndex) || parent === self || parent.frames[report.frameIndex] !== self) fail("The report document does not belong to the visible preview.");
    const layers = [...document.querySelectorAll(".textLayer")].filter(visible);
    return { text: layers.map(el => el.innerText).join("\n"),
      // PDF text spans preserve field order even when innerText loses line breaks.
      domText: layers.map(el => {
        const spans = [...el.querySelectorAll("span")].filter(span => !span.children.length).map(nativeText).filter(Boolean);
        return spans.length ? spans.join("\n") : el.textContent;
      }).join("\n") };
  }
  if (action === "preview") {
    const frames = [...document.querySelectorAll("iframe#submission-preview-iframe")].filter(visible);
    if (frames.length !== 1) fail("Open one visible submission report preview.");
    const frameIndex = [...Array(window.frames.length).keys()].find(index => window.frames[index] === frames[0].contentWindow);
    if (!Number.isInteger(frameIndex)) fail("The preview window could not be identified.");
    return { src: frames[0].src, frameIndex };
  }
  function editor() {
    const frames = [...document.querySelectorAll('iframe[title^="Rich Text Area"]')].filter(visible);
    if (frames.length !== 1) return null;
    const body = frames[0].contentDocument?.body;
    return body?.isContentEditable ? body : null;
  }
  function rubric() {
    const inputs = [...document.querySelectorAll("input")].filter(input => visible(input) &&
      [...(input.labels || [])].some(label => nativeText(label) === "Criterion Score"));
    const rows = inputs.map(input => ({ input, row: input.closest("tr") }));
    const matches = rows.filter(({row}) => row && text(row).includes("Number of correct quiz answers"));
    if (matches.length !== 1 || rows.length !== 1) fail("This rubric requires instructor judgment. Complete it manually.");
    const { input, row } = matches[0];
    const buttons = [...row.querySelectorAll("button")].filter(visible);
    const matching = buttons.filter(button => new RegExp(`(?:^|\\s)${report.correct} correct\\.`).test(text(button)));
    if (matching.length !== 1) fail("The report count has no unique matching rubric rating.");
    const rating = matching[0];
    const points = text(rating).match(/(?:^|\s)(\d+(?:\.\d+)?)\s*(?:to\s*>?\s*\d+(?:\.\d+)?\s*)?pts\b/i);
    if (!points) fail("Cannot verify the rating's numeric point value.");
    const selected = buttons.filter(button => button.getAttribute("aria-pressed") === "true" || button.getAttribute("aria-selected") === "true" || [...button.querySelectorAll("span")].some(span => nativeText(span) === "Selected" || norm(span.getAttribute("aria-label")) === "Selected"));
    const raw = norm(input.value);
    if (selected.length > 1 || (selected.length && selected[0] !== rating) || (raw && Number(raw) !== Number(points[1])))
      fail("The existing rubric disagrees with the report. It was preserved for instructor review.");
    return { input, rating, points: Number(points[1]), selected: selected.length === 1 };
  }
  function reportGuard() {
    guard();
    learnerLabel(report.name);
    const assignment = new URL(expectedUrl).searchParams.get("assignment_id");
    const course = new URL(expectedUrl).pathname.match(/^\/courses\/(\d+)/)?.[1];
    const headings = [...document.querySelectorAll("a[href]")].filter(el => visible(el) && new URL(el.href).pathname === `/courses/${course}/assignments/${assignment}`);
    const titles = new Set(headings.map(text).filter(value => /Week\s+\d+/i.test(value) && /Extra Credit Quiz/i.test(value)));
    if (report.queueWeek) {
      const approved = new RegExp("^Week\\s+" + report.queueWeek + "\\s*[-\\u2013\\u2014:]\\s*Submit Extra Credit Quiz Results$", "i");
      const suffix = typeof report.queueTitle === "string" ? /^(.*) - Attempt ([1-9][0-9]*)$/.exec(report.queueTitle) : null;
      const verifiedSuffix = suffix && new URL(expectedUrl).searchParams.get("facAttempt") === suffix[2] && approved.test(suffix[1]);
      if (![...titles].every(title => approved.test(title) || verifiedSuffix && title === report.queueTitle)) fail("The Canvas assignment title does not match the approved FAC quiz.");
      const expectedAttempt = new URL(expectedUrl).searchParams.get("facAttempt");
      const attempts = [...document.querySelectorAll("select#submission_to_view,select[name='submission_to_view']")].filter(visible);
      if (attempts.length > 1) fail("The selected native quiz attempt revision is ambiguous.");
      const selectedAttempt = attempts.length ? /^Attempt\s+([1-9][0-9]*)$/i.exec(norm(attempts[0].selectedOptions?.[0]?.textContent))?.[1] : null;
      if (expectedAttempt && (selectedAttempt && selectedAttempt !== expectedAttempt || attempts.length && norm(attempts[0].value) !== expectedAttempt))
        fail("The selected native quiz attempt revision conflicts with the FAC link.");
    }
    if (titles.size !== 1 || !new RegExp(`Week\\s+${report.week}(?!\\d)`, "i").test([...titles][0])) fail("The report week and assignment do not uniquely match.");
    const previews = [...document.querySelectorAll("iframe#submission-preview-iframe")].filter(visible);
    if (previews.length !== 1 || previews[0].src !== report.preview.src || window.frames[report.preview.frameIndex] !== previews[0].contentWindow) fail("The submission preview changed.");
  }
  if (report) reportGuard();
  if (action === "verify") {
    const matches = [...document.querySelectorAll("body *")].filter(el => visible(el) && text(el) === norm(target) && ![...el.children].some(child => visible(child) && text(child) === norm(target)));
    if (matches.length !== 1) fail("The exact visible text is missing or ambiguous. Replay stopped.");
    return "Verified exact visible text.";
  }
  if (action === "expand" || action === "tab") {
    // Only semantic disclosure and in-page tab controls; never arbitrary buttons/links.
    const selector = action === "tab" ? '[role="tab"][aria-controls]' : 'button[aria-expanded][aria-controls],summary';
    const matches = [...document.querySelectorAll(selector)].filter(el => visible(el) && text(el) === norm(target));
    if (matches.length !== 1) fail("No unique safe disclosure or tab control matches. Continue manually.");
    const el = matches[0];
    if (el.disabled || el.getAttribute("aria-disabled") === "true" || el.closest("form") || el.form || el.hasAttribute("form") || el.closest("a[href]") || el.hasAttribute("href") || el.hasAttribute("formaction") || /\b(post|save|submit|send|delete|publish|grade|generate|finalize|approve|purchase|pay|confirm|remove|enroll|register)\b/i.test(text(el))) fail("This control needs manual review.");
    if (el.tagName === "SUMMARY" && el.parentElement?.tagName !== "DETAILS") fail("Unsupported disclosure control.");
    if (el.tagName !== "SUMMARY" && !document.getElementById(el.getAttribute("aria-controls"))) fail("The controlled panel is unavailable.");
    const opened = () => action === "tab" ? el.getAttribute("aria-selected") === "true" : (el.tagName === "SUMMARY" ? el.parentElement.open : el.getAttribute("aria-expanded") === "true");
    guard();
    if (!opened()) el.click();
    const deadline = Date.now() + 2000;
    while (!opened() && Date.now() < deadline) { await new Promise(resolve => setTimeout(resolve, 100)); guard(); }
    guard();
    if (!opened() || (el.tagName !== "SUMMARY" && !visible(document.getElementById(el.getAttribute("aria-controls"))))) fail("The panel did not reflect the requested state. Continue manually.");
    return "Opened and verified the in-page control.";
  }
  if (!report) fail("This action needs a verified Strayer report.");
  reportGuard();
  const body = editor();
  if (!body) fail("Wait for the attempt's comment editor to load.");
  const occupied = () => text(body) || body.querySelectorAll("img,video,audio,iframe,object,embed,svg,canvas,table,hr,input,[data-mce-object],[data-mce-p-object]").length ||
    [...body.querySelectorAll("*")].some(node => !["P", "DIV", "BR", "SPAN"].includes(node.tagName) || [...node.attributes].some(attribute => attribute.name !== "data-mce-bogus"));
  function watchUngraded() {
    if (typeof navigator !== "undefined" && navigator.onLine === false) fail("The LMS is offline. Observation stopped.");
    const grades = [...document.querySelectorAll("input")].filter(input => visible(input) && [...(input.labels || [])].some(label => /^Grade out of \d+(?:\.\d+)?$/.test(nativeText(label))));
    if (grades.length !== 1) fail("No unique native final grade field could be verified. Observation stopped.");
    if (norm(grades[0].value) || occupied()) return false;
    const state = rubric();
    return !norm(state.input.value) && !state.selected;
  }
  if (action === "watchEligibility") return { eligible: watchUngraded() };
  if (report.watchRequireUngraded && !watchUngraded()) fail("The attempt acquired an existing grade or draft. It was preserved.");
  if (occupied()) fail("The editor already has a draft or embedded content. It was left untouched.");
  let state = rubric();
  if (action === "rubricFromReport") {
    if (!state.selected) { reportGuard(); state.rating.click(); }
    const deadline = Date.now() + 2000;
    do {
      reportGuard();
      if (editor() !== body || occupied()) fail("The editor changed while selecting the rubric. Review manually.");
      state = rubric();
      if (state.selected && norm(state.input.value) && Number(state.input.value) === state.points) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (Date.now() < deadline);
    if (!state.selected || Number(state.input.value) !== state.points || !norm(state.input.value)) fail("The selected rating's points could not be verified. Review manually.");
    return "Selected and verified the report-matched rubric rating. Nothing was posted.";
  }
  if (action !== "generateFeedback") fail("Unsupported page action.");
  if (!state.selected || Number(state.input.value) !== state.points || !norm(state.input.value)) fail("Select the report-matched rubric rating before generating feedback.");
  const trigger = document.querySelector("button#fa-generate-feedback");
  if (!visible(trigger) || trigger.disabled || text(trigger) !== "Generate Feedback") fail("The feedback extension button is unavailable.");
  reportGuard();
  const snapshot = JSON.stringify([state.input.value, text(state.rating)]);
  dispatched = true;
  trigger.click();
  let previous = "", stableSince = 0;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 250));
    reportGuard();
    if (editor() !== body) fail("The editor changed during generation. Review manually.");
    state = rubric();
    if (!state.selected || snapshot !== JSON.stringify([state.input.value, text(state.rating)])) fail("The rubric changed during generation. Review manually.");
    const fresh = text(body);
    if (fresh !== previous) { previous = fresh; stableSince = Date.now(); }
    if (fresh && Date.now() - stableSince >= 1000) return "Fresh stable feedback appeared in the draft editor. Stopped before posting.";
  }
  fail("Generate Feedback was clicked once, but a fresh stable draft could not be verified. Review manually.");
  }
  try { return { ok: true, value: await run(), dispatched }; }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : "The injected action failed.", dispatched }; }
}

function parseReport(raw, expectedCourse) {
  const sources = typeof raw === "string" ? [raw] : [raw?.text, raw?.domText].filter(value => typeof value === "string");
  const parsed = [];
  for (const source of sources) {
    const text = source.normalize("NFKC").replace(/[\s\u200B]+/g, " ").trim();
    const cards = [...text.matchAll(/\bREPORT CARD\b/g)];
    // The name occupies the complete field between the report header and printed
    // course code. Do not guess from one PDF span or one rendered line.
    const names = [...text.matchAll(/\bREPORT CARD\s+(.+?)\s+([A-Z]{2,}\s*\d{2,}[A-Z]?)\s*:/g)];
    const weeks = [...text.matchAll(/TOPIC\s+Week\s+(\d+)\s*-\s*Extra Credit Quiz\s+ASSESSMENT DATE/gi)];
    const counts = [...text.matchAll(/Score\s+Your Grade\s+Correct\s+Incorrect\s+Unattempted\s+\d+(?:\.\d+)?%\s+[A-F][+-]?\s+(\d+)\s+(\d+)\s+(\d+)\s+#?\s*LESSONS/gi)];
    if ([cards, names, weeks, counts].some(matches => matches.length > 1)) throw new Error("The report name, week and correct count are not uniquely readable. Continue manually.");
    if (expectedCourse && names.length === 1 && names[0][2].replace(/\s/g, "") !== expectedCourse) throw new Error("The report course does not match the approved course queue.");
    if (cards.length === 1 && names.length === 1 && weeks.length === 1 && counts.length === 1)
      parsed.push({ name: names[0][1].trim(), week: Number(weeks[0][1]), correct: Number(counts[0][1]) });
  }
  if (!parsed.length || parsed.some(value => value.name.toLowerCase() !== parsed[0].name.toLowerCase() || value.week !== parsed[0].week || value.correct !== parsed[0].correct)) throw new Error("The report name, week and correct count are not uniquely readable. Continue manually.");
  return parsed[0];
}
async function execute(tabId, func, args, frame) {
  if (!frame?.documentId) throw new Error("The selected document could not be verified.");
  const results = await chrome.scripting.executeScript({ target: { tabId, documentIds: [frame.documentId] }, func, args });
  const result = results?.[0];
  if (results?.length !== 1 || result.frameId !== frame.frameId || result.documentId !== frame.documentId || result.error || !result.result || typeof result.result.ok !== "boolean") throw new Error("The selected frame could not be verified.");
  if (!result.result.ok) {
    const error = new Error(typeof result.result.error === "string" && result.result.error ? result.result.error : "The injected action failed without an error message.");
    if (typeof result.result.dispatched === "boolean") error.dispatched = result.result.dispatched;
    if (result.result.retryableAssignmentReadiness === true) error.retryableAssignmentReadiness = true;
    throw error;
  }
  if (result.result.value === undefined || result.result.value === null) throw new Error("The injected action returned no verified result.");
  return result.result.value;
}
async function boundTab(id, key) {
  let tab;
  try { tab = await chrome.tabs.get(id); }
  catch (error) { await removeTabBinding(id); throw error; }
  const bindings = await tabBindings();
  const binding = bindings[id];
  if (binding && binding.url !== tab.url) {
    delete bindings[id];
    await chrome.storage.session.set({ bindings });
    if ((await chrome.storage.session.get("binding")).binding?.id === id) await chrome.storage.session.remove("binding");
  }
  if (!tab.url || !(attemptKey(tab.url) === key || (binding?.id === id && binding.key === key && binding.url === tab.url))) throw new Error("The selected page or attempt changed. Refresh the list.");
  return tab;
}
async function tabBindings() {
  const [saved, legacy] = await Promise.all([chrome.storage.session.get("bindings"), chrome.storage.session.get("binding")]);
  return { ...(legacy.binding ? { [legacy.binding.id]: legacy.binding } : {}), ...(saved.bindings || {}) };
}
async function removeTabBinding(id) {
  const bindings = await tabBindings();
  delete bindings[id];
  await chrome.storage.session.set({ bindings });
  if ((await chrome.storage.session.get("binding")).binding?.id === id) await chrome.storage.session.remove("binding");
}
async function readReport(tab, expectedCourse, queueWeek, queueTitle) {
  if(!nativeQueueAttempt(tab.url))throw new Error("The native attempt URL has no unique verified numeric identity.");
  const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id });
  const top = frames.filter(frame => frame.frameId === 0 && sameNativeQueueUrl(frame.url,tab.url) && frame.frameType === "outermost_frame" && frame.documentLifecycle === "active" && frame.documentId);
  if (top.length !== 1) throw new Error("The attempt document could not be verified.");
  const preview = await execute(tab.id, pageAction, [tab.url, "preview"], top[0]);
  if (!preview || !Number.isInteger(preview.frameIndex) || preview.frameIndex < 0 || ![canvasOrigin, reportOrigin].includes(new URL(preview.src).origin)) throw new Error("The report preview origin or frame is unsupported.");
  const candidates = frames.filter(frame => frame.parentFrameId === 0 && new URL(frame.url).origin === reportOrigin && frame.frameType === "sub_frame" && frame.documentLifecycle === "active" && frame.documentId);
  if (candidates.length !== 1) throw new Error("No unique direct report frame matches the preview.");
  const frame = candidates[0];
  const raw = await execute(tab.id, pageAction, [frame.url, "report", "", {frameIndex: preview.frameIndex}], frame);
  const report = parseReport(raw, expectedCourse);
  if (expectedCourse && (!Number.isInteger(queueWeek) || report.week !== queueWeek)) throw new Error("The report week does not match the FAC queue item.");
  return { ...report, ...(expectedCourse ? { queueWeek, ...(queueTitle ? { queueTitle } : {}) } : {}), preview, frame, top: top[0] };
}
function reportFingerprint(report) {
  return JSON.stringify([report.name.toLowerCase(), report.week, report.correct, [report.preview.src, report.preview.frameIndex], report.frame.documentId, report.top.documentId]);
}
async function confirmReport(tab, report, expectedCourse) {
  const current = await readReport(tab, expectedCourse, report.queueWeek, report.queueTitle);
  if (reportFingerprint(current) !== reportFingerprint(report)) throw new Error("The displayed report document changed. Replay stopped.");
}
// Keep this boundary identical to src/lib/recording-workflow.ts. The companion is standalone.
function parseReplayRecipe(value) {
  const kinds = new Set(["verify", "expand", "tab", "manual", "rubricFromReport", "generateFeedback"]);
  function object(value, keys) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object.");
    if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) throw new Error("Unexpected recipe fields.");
    return value;
  }
  function text(value, max) {
    if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u001f]/.test(value)) throw new Error("Invalid recipe text.");
    if (/@|https?:|www\.|\b(?:password|passwd|secret|token|api[ -]?key|bearer|username|account[ -]?id)\b/i.test(value)) throw new Error("Private account data is not allowed in a recipe.");
    if (/\b(?:log[ -]?in|sign[ -]?in|log[ -]?out|sign[ -]?out|publish|submit|post|send)\b/i.test(value)) throw new Error("Login and posting actions are not supported.");
    return value.trim();
  }
  const recipe = object(value, Object.hasOwn(value || {}, "queue") ? ["title", "steps", "queue"] : ["title", "steps"]);
  const title = text(recipe.title, 120);
  if (!Array.isArray(recipe.steps) || !recipe.steps.length || recipe.steps.length > 40) throw new Error("A recipe must contain between 1 and 40 steps.");
  let previousTime = 0, hasRubric = false;
  const steps = recipe.steps.map((value, index) => {
    const step = object(value, ["kind", "target", "timeSec"]);
    if (typeof step.kind !== "string" || !kinds.has(step.kind)) throw new Error("Unsupported recipe step.");
    if (typeof step.timeSec !== "number" || !Number.isFinite(step.timeSec) || step.timeSec < previousTime || step.timeSec > 86_400) throw new Error("Recipe timestamps must be finite and chronological.");
    previousTime = step.timeSec;
    const target = text(step.target, 800);
    if (step.kind === "generateFeedback" && (!hasRubric || index !== recipe.steps.length - 1)) throw new Error("Generate Feedback must be the final step after a report-backed rubric.");
    if (step.kind === "rubricFromReport") hasRubric = true;
    return {kind: step.kind, target, timeSec: step.timeSec};
  });
  let queue;
  if (Object.hasOwn(recipe, "queue")) {
    const config = object(recipe.queue, ["source", "courseCode", "sections", "assignment", "weeks", "policy"]);
    const courseCode = typeof config.courseCode === "string" ? config.courseCode.trim().toUpperCase() : "";
    const sections = config.sections;
    const validSections = sections === "all" || Array.isArray(sections) && sections.length > 0 && sections.length <= 999 &&
      [...sections].every(section => typeof section === "string" && /^(?!000)[0-9]{3}$/.test(section)) && new Set(sections).size === sections.length;
    if (config.source !== "strayer-needs-grading" || !/^[A-Z]{2,8}[0-9]{2,4}$/.test(courseCode) ||
        !validSections || !["weekly-extra-credit-quiz", "all-assignments"].includes(config.assignment) ||
        !["existing-and-new", "one-new"].includes(config.policy) || !Array.isArray(config.weeks) || config.weeks.length > 99 ||
        config.weeks.some(week => !Number.isInteger(week) || week < 1 || week > 99) || new Set(config.weeks).size !== config.weeks.length ||
        steps.length !== 2 || steps[0].kind !== "rubricFromReport" || steps[1].kind !== "generateFeedback")
      throw new Error("Invalid recorded queue configuration.");
    queue = { source: config.source, courseCode, sections: sections === "all" ? "all" : [...sections].sort(), assignment: config.assignment, weeks: [...config.weeks].sort((a,b) => a-b), policy: config.policy };
  }
  return {title, steps, ...(queue ? {queue} : {})};
}
async function handle(message, worker) {
  if (["workflowWindowOpen", "workflowWindowFocus", "workflowWindowCapture", "workflowWindowStatus", "workflowWindowConsent", "workflowWindowRelease"].includes(message?.action)) return workflowWindowAction(message);
  if (["workerWindows", "workerPrepareQueue", "workerRecoverQueue", "workerAdoptCanvasDelivery", "workerStart", "workerStatus", "workerPause", "workerStop", "workerStopOwner"].includes(message?.action)) return workerAction(message);
  if (message?.action === "list") {
    const [tabs, stored] = await Promise.all([
      listRead(() => chrome.tabs.query({ url: canvasOrigin + "/courses/*/gradebook/speed_grader*" }), null),
      listRead(() => tabBindings(), {}),
    ]);
    if (!Array.isArray(tabs)) throw new Error("Open tabs could not be read. Refresh the list.");
    const bindings = Object.values(stored || {});
    const listed = await Promise.all(tabs.filter(tab => tab.url && attemptKey(tab.url)).map(tab => {
      const item = { id: tab.id, key: attemptKey(tab.url), title: `${tab.title || "SpeedGrader"} (tab ${tab.id})` };
      if (tab.discarded || tab.frozen) return item;
      // Bound the entire frame + label chain; all tabs start together. Never mutate
      // the fallback after returning it when an abandoned read eventually settles.
      return listRead(async () => {
        const tops = (await chrome.webNavigation.getAllFrames({tabId:tab.id})).filter(frame => frame.frameId === 0 && frame.url === tab.url && frame.frameType === "outermost_frame" && frame.documentLifecycle === "active" && frame.documentId);
        const label = tops.length === 1 ? await execute(tab.id, pageAction, [tab.url, "label"], tops[0]) : "";
        return typeof label === "string" && label.trim() ? { ...item, title: label } : item;
      }, item);
    }));
    const generic = await Promise.all(bindings.filter(binding => !listed.some(tab => tab.id === binding.id)).map(binding => listRead(async () => {
      const tab = await boundTab(binding.id, binding.key);
      return { id: tab.id, key: binding.key, title: `${tab.title || "Bound page"} (tab ${tab.id})` };
    }, null)));
    listed.push(...generic.filter(Boolean));
    return { tabs: listed };
  }
  if (message?.action === "resolveGeneration") {
    if (!Number.isInteger(message.id) || typeof message.key !== "string" || !message.key) throw new Error("Invalid generation review target.");
    if (running.has(message.id)) throw new Error("Wait for the active replay to finish before resolving generation.");
    running.add(message.id);
    try {
      await boundTab(message.id, message.key);
      const generationKey = `generation:${message.id}:${message.key}`;
      const marker = (await chrome.storage.session.get(generationKey))[generationKey];
      if (!marker || marker.verified) throw new Error("There is no uncertain generation to resolve for this attempt.");
      await chrome.storage.session.remove(generationKey);
      return {status:"Instructor review acknowledged. An uncertain generation may now be retried if the draft editor is empty."};
    } finally { running.delete(message.id); }
  }
  if (message?.action !== "replay" || !Number.isInteger(message.id) || message.id <= 0 || typeof message.key !== "string" || !message.key || message.key.length > 4096) throw new Error("Unsupported companion action.");
  const recipe = parseReplayRecipe(message.recipe);
  if (message.resumeToken !== undefined && (typeof message.resumeToken !== "string" || !message.resumeToken || message.resumeToken.length > 200)) throw new Error("Invalid replay continuation.");
  if (running.has(message.id)) throw new Error("This page already has a replay running.");
  if (runningAttempts.has(message.key)) throw new Error("This attempt already has a replay running in another tab.");
  running.add(message.id);
  runningAttempts.add(message.key);
  try {
    await workerScope(worker);
    const initial = await boundTab(message.id, message.key);
    const pendingKey = `pending:${message.id}`;
    const recipeJson = recipeFingerprint(recipe);
    let startIndex = 0;
    let reportIdentity;
    if (message.resumeToken !== undefined) {
      const pending = (await chrome.storage.session.get(pendingKey))[pendingKey];
      if (!pending || pending.token !== message.resumeToken || pending.recipe !== recipeJson || pending.url !== initial.url || pending.key !== message.key || pending.id !== message.id || !Number.isInteger(pending.nextIndex) || pending.nextIndex < 0 || pending.nextIndex > recipe.steps.length || Date.now() - pending.createdAt > 3600000) throw new Error("The replay continuation is missing, expired or no longer matches this page and recipe.");
      startIndex = pending.nextIndex;
      reportIdentity = pending.reportIdentity;
      if (reportIdentity && (!attemptKey(initial.url) || reportFingerprint(await readReport(initial)) !== reportIdentity)) throw new Error("The displayed report changed during manual review. Replay stopped.");
    }
    await chrome.storage.session.remove(pendingKey);
    await chrome.tabs.update(initial.id, { active: true });
    let status = "Replay completed. Nothing was posted.";
    for (let index = startIndex; index < recipe.steps.length; index++) {
      const step = recipe.steps[index];
      await workerScope(worker);
      if (worker && ["pausing", "stopping"].includes(worker.state)) {
        if (worker.state === "stopping") return { status: "Stopped at a safe boundary. Nothing was posted.", cancelled: true };
        const token = crypto.randomUUID();
        await chrome.storage.session.set({ [pendingKey]: { token, id: message.id, key: message.key, url: initial.url, recipe: recipeJson, nextIndex: index, reportIdentity: reportIdentity || null, createdAt: Date.now() } });
        return { status: "Paused at a safe boundary. Nothing was posted.", paused: true, resumeToken: token };
      }
      const tab = await boundTab(message.id, message.key);
      if (tab.url !== initial.url) throw new Error("The page changed. Replay stopped.");
      if (step.kind === "manual") {
        const token = crypto.randomUUID();
        await chrome.storage.session.set({ [pendingKey]: { token, id: message.id, key: message.key, url: tab.url, recipe: recipeJson, nextIndex: index + 1, reportIdentity: reportIdentity || null, createdAt: Date.now() } });
        return { status: `Manual review required: ${step.target}. Replay stopped. Complete this step, then resume.`, resumeToken: token };
      }
      let report;
      if (attemptKey(tab.url)) {
        report = await readReport(tab, worker?.mode === "queue" ? queueConfiguration(worker).courseCode : undefined, worker?.queueWeek, worker?.queueTitle);
        if (reportIdentity && reportFingerprint(report) !== reportIdentity) throw new Error("The displayed report changed. Replay stopped.");
        reportIdentity = reportFingerprint(report);
        await boundTab(message.id, message.key);
      } else if (["rubricFromReport", "generateFeedback"].includes(step.kind)) throw new Error("This action requires a Strayer SpeedGrader attempt.");
      let top;
      if (report) { await confirmReport(tab, report, worker?.mode === "queue" ? queueConfiguration(worker).courseCode : undefined); top = report.top; }
      else {
        const tops = (await chrome.webNavigation.getAllFrames({tabId: tab.id})).filter(frame => frame.frameId === 0 && frame.url === tab.url && frame.frameType === "outermost_frame" && frame.documentLifecycle === "active" && frame.documentId);
        if (tops.length !== 1) throw new Error("The bound page document could not be verified.");
        top = tops[0];
      }
      if (report && monitoring(worker?.mode) && step.kind === "rubricFromReport") report.watchRequireUngraded = true;
      if (worker && !await workerAuthorization(worker)) {
        const token = crypto.randomUUID();
        await chrome.storage.session.set({ [pendingKey]: { token, id: message.id, key: message.key, url: initial.url, recipe: recipeJson, nextIndex: index, reportIdentity: reportIdentity || null, createdAt: Date.now() } });
        worker.reason = "reauthentication-required";
        return { paused: true, resumeToken: token, status: "Account or instance assignment could not be verified. Paused before dispatch; sign in and restore the assignment before resuming." };
      }
      const generationKey = `generation:${message.id}:${message.key}`;
      if (step.kind === "generateFeedback") {
        if ((await chrome.storage.session.get(generationKey))[generationKey]) { const error = new Error("Feedback generation was already dispatched for this attempt. Review it manually before another generation."); error.uncertain = true; throw error; }
        await chrome.storage.session.set({[generationKey]: {url: tab.url, createdAt: Date.now()}});
      }
      let injectionStarted = false;
      try {
        await workerScope(worker);
        // The last Chrome/auth read can yield to Pause/Stop. Keep this check
        // synchronous with dispatch; there is no await on the normal path.
        if (pendingControl(worker)) {
          if (step.kind === "generateFeedback") await chrome.storage.session.remove(generationKey);
          if (["stopping", "stopped"].includes(worker.state)) return { status: "Stopped before dispatch. Nothing was posted.", cancelled: true };
          const token = crypto.randomUUID();
          await chrome.storage.session.set({ [pendingKey]: { token, id: message.id, key: message.key, url: initial.url, recipe: recipeJson, nextIndex: index, reportIdentity: reportIdentity || null, createdAt: Date.now() } });
          if (["stopping", "stopped"].includes(worker.state)) return { status: "Stopped before dispatch. Nothing was posted.", cancelled: true };
          return { status: "Paused before dispatch. Nothing was posted.", paused: true, resumeToken: token };
        }
        injectionStarted = true;
        status = await execute(tab.id, pageAction, [tab.url, step.kind, step.target, report], top);
      }
      catch (error) {
        if (step.kind === "generateFeedback" && (!injectionStarted || error.dispatched === false)) await chrome.storage.session.remove(generationKey);
        else if (step.kind === "generateFeedback") error.uncertain = true;
        throw error;
      }
      if (step.kind === "generateFeedback") await chrome.storage.session.set({[generationKey]: {url:tab.url,createdAt:Date.now(),verified:true}});
      if (typeof status !== "string" || !status) throw new Error("The replay action returned no verified status.");
    }
    return { status };
  } finally { running.delete(message.id); runningAttempts.delete(message.key); }
}
chrome.action.onClicked.addListener(async tab => {
  try {
    if (!tab.id || !tab.url || new URL(tab.url).protocol !== "https:") return;
    const binding = { id: tab.id, url: tab.url, key: `bound:${crypto.randomUUID()}` };
    await chrome.storage.session.set({ binding, bindings: { ...await tabBindings(), [tab.id]: binding } });
    await chrome.action.setBadgeText({ tabId: tab.id, text: "ON" });
  } catch { /* Restricted browser pages cannot be bound. */ }
});
chrome.runtime.onMessageExternal.addListener((message, sender, respond) => {
  if (sender.origin !== appOrigin || sender.frameId !== 0) return false;
  handle({ ...message, appTabId: sender.tab?.id }).then(respond, error => respond({ error: error.message, ...(error.uncertain ? {uncertain:true} : {}) }));
  return true;
});
chrome.alarms.onAlarm.addListener(alarm => {
  if (!alarm.name.startsWith("ta-worker:")) return;
  loadWorkers().then(() => {
    const worker = workers.get(alarm.name.slice("ta-worker:".length));
    return worker && monitoring(worker.mode) ? watchTick(worker) : undefined;
  }).catch(() => {});
});
chrome.tabs.onRemoved?.addListener(id => { removeTabBinding(id).catch(() => {}); });
