// A FAC observation contains only the queue's course, assignment and attempt link.
const facQueueUrl = "https://fac.strayer.edu/grading/needs-grading";

function queueConfiguration(worker) {
  return worker?.recipe?.queue || { courseCode: "CIS376", weeks: [] };
}
function queueBacklog(worker) {
  return worker?.mode === "queue" && (worker.queuePolicy === "existing-and-new" || queueConfiguration(worker).assignment === "all-assignments");
}
function queueBacklogCounts(worker) {
  const counts = { pending: 0, drafted: 0, skipped: 0, needsReview: 0 };
  if (worker.canvasDelivery) { counts.submitted = 0; counts.closed = 0; }
  const submitted = new Set(), closed = new Set();
  for (const item of worker.queueItems || []) {
    const state = ["opening", "dispatched"].includes(item.state) ? "pending" : item.state;
    if (state !== "submitted" && Object.hasOwn(counts, state)) counts[state]++;
    const delivery = item.delivery;
    const confirmed = delivery?.phase === "both-confirmed" &&
      [delivery.assessmentReceiptFingerprint, delivery.commentReceiptFingerprint].every(value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value));
    if (!worker.canvasDelivery || !confirmed || typeof item.url !== "string" || !item.url) continue;
    submitted.add(item.url);
    const owner = item.automationTabOwner;
    if (delivery.closed === true && owner?.nonce && owner.ownerId === worker.ownerId && owner.instanceId === worker.instanceId &&
        owner.dedicatedWindowSession === worker.dedicatedWindowSession && owner.windowId === worker.windowId &&
        Number.isInteger(owner.tabId) && owner.tabId === item.tabId && owner.tabId !== worker.tabId && owner.url === item.url)
      closed.add(owner.tabId);
  }
  if (worker.canvasDelivery) { counts.submitted = submitted.size; counts.closed = closed.size; }
  return counts;
}
function queueDiagnostics(worker) {
  const labels = {
    "draft-ready": "Draft ready; nothing posted", "submission-complete": "Assessment and feedback submitted", "existing-work": "Existing work preserved", "no-longer-listed": "Attempt no longer listed in the verified queue",
    "generation-review": "Feedback generation needs review", "identity-review": "Attempt identity needs review",
    "prior-feedback-review": "Existing feedback needs attempt review; preserved",
    "rubric-review": "Native rubric needs review", "submission-review": "Submitted artifact needs review",
    "target-review": "Browser target needs review", "assessment-review": "Assessment evidence needs review",
    "manual-review": "Instructor review needed",
  };
  const totals = {};
  for (const item of worker.queueItems || []) {
    let code;
    if (item.state === "drafted") code = "draft-ready";
    else if (item.state === "skipped") code = /No longer present/i.test(item.reason || "") ? "no-longer-listed" : "existing-work";
    else if (item.state === "needsReview") {
      const reason = typeof item.reason === "string" ? item.reason : "";
      code = reason === "Prior published feedback could not be attributed to this submission revision. It was preserved for review." ? "prior-feedback-review" :
        /generation|fresh.*draft/i.test(reason) ? "generation-review" : /learner identity|selected learner|student navigation|identity|revision|conflict/i.test(reason) ? "identity-review" :
        /rubric/i.test(reason) ? "rubric-review" : /submission|artifact|page|document|render/i.test(reason) ? "submission-review" :
        /window|tab|moved|redirect/i.test(reason) ? "target-review" : /assess|grader|evidence/i.test(reason) ? "assessment-review" : "manual-review";
    }
    if (code) totals[code] = (totals[code] || 0) + 1;
  }
  const submitted = queueBacklogCounts(worker).submitted;
  if (submitted) totals["submission-complete"] = submitted;
  const config = queueConfiguration(worker);
  const safeCourse = /^[A-Z]{2,8}[0-9]{2,4}$/.test(config.courseCode) ? config.courseCode : null;
  const verifiedSections = [...new Set((worker.queueCourseSections || []).filter(value => safeCourse && typeof value === "string" &&
    new RegExp("^" + config.courseCode + "-([0-9]{3})-[0-9]+$").test(value) &&
    (!Array.isArray(config.sections) || config.sections.includes(value.split("-")[1]))))].sort();
  const authorization = { verified: "Account assignment verified", "temporary-unavailable": "Account check temporarily unavailable",
    "sign-in-required": "Sign in to the original account", "assignment-changed": "Saved account assignment needs verification" };
  return { verifiedSections, reasons: Object.keys(labels).filter(code => totals[code]).map(code => ({ code, label: labels[code], count: totals[code] })),
    ...(Object.hasOwn(authorization, worker.authorizationReason) ? { authorization: { code: worker.authorizationReason, label: authorization[worker.authorizationReason] } } : {}) };
}

async function clearTerminalQueueTarget(worker) {
  if (!queueBacklog(worker) || !worker.activeTabId || worker.inFlight || worker.resumeToken || running.has(worker.activeTabId) || runningAttempts.has(worker.activeKey)) return false;
  const matches = (worker.queueItems || []).filter(item => ["drafted", "submitted", "skipped", "needsReview"].includes(item.state) &&
    item.tabId === worker.activeTabId && item.url === worker.queueCandidate && attemptKey(item.url) === worker.activeKey);
  if (matches.length !== 1) return false;
  const item = matches[0];
  const reservation = watchAttempts[JSON.stringify([worker.ownerId, worker.activeKey])];
  if (item.state === "needsReview" && reservation?.state === "dispatched") return false;
  const pendingKey = `pending:${worker.activeTabId}`;
  const generationKey = `generation:${worker.activeTabId}:${worker.activeKey}`;
  const state = await listRead(async () => ({ pending: (await chrome.storage.session.get(pendingKey))[pendingKey], generation: (await chrome.storage.session.get(generationKey))[generationKey] }), null);
  if (!state || state.pending || state.generation && !state.generation.verified) return false;
  // Only the original verified FAC/window/account may release this redundant
  // terminal pointer. No tab is touched and the terminal item stays durable.
  await verifyFacQueueWindow(worker);
  if (!await workerAuthorization(worker)) return false;
  const fresh = await listRead(async () => ({ pending: (await chrome.storage.session.get(pendingKey))[pendingKey], generation: (await chrome.storage.session.get(generationKey))[generationKey] }), null);
  if (!fresh || fresh.pending || fresh.generation && !fresh.generation.verified || worker.activeTabId !== item.tabId ||
      worker.queueCandidate !== item.url || worker.activeKey !== attemptKey(item.url)) return false;
  if (worker.inFlight || worker.resumeToken || running.has(worker.activeTabId) || runningAttempts.has(worker.activeKey)) return false;
  clearQueueTarget(worker);
  await saveWorkers();
  return true;
}
function clearQueueTarget(worker) {
  if (queueBacklog(worker)) rememberQueueAssignmentTabs(worker);
  delete worker.activeNativeUrl;
  delete worker.activeNativeFrozen;
  delete worker.queueCandidate;
  delete worker.queueWeek;
  delete worker.queueTitle;
  delete worker.activeTabId;
  delete worker.activeKey;
  delete worker.resumeToken;
  worker.approvedScope = null;
  worker.inFlight = false;
}
async function recoverExistingQueue(worker,message) {
  const eligible=worker && queueBacklog(worker) && (worker.state==="paused" && worker.reason==="reauthentication-required" ||
    worker.state==="idle" && worker.reason==="retrying-authorization" || worker.state==="blocked" && ["scope-unavailable","watch-evidence-unavailable"].includes(worker.reason));
  if (!eligible || watchBusy.has(worker.instanceId) || worker.inFlight || worker.resumeToken ||
      running.has(worker.activeTabId) || runningAttempts.has(worker.activeKey)) throw new Error("This queue has unresolved work or is not eligible for in-place recovery. Its attempts were preserved.");
  assertExistingQueueBinding(worker,message);
  const control=workerControlRevision(worker);
  // Explicit recovery resumes this exact object. No recipe, attempt marker,
  // window binding, draft, receipt or completed count is reset or reconstructed.
  worker.state="running";
  try {
    const app=await explicitQueueAppContext(worker,message);
    const authorized=await workerAuthorization(app.worker,app.owner);
    if(workerControlRevision(worker)!==control||pendingControl(worker))return controlledWorkerResponse(worker);
    if (!authorized) {
      worker.authorizationReason=app.worker.authorizationReason;
      await queueAuthorizationFailure(worker);await saveWorkers();return {worker:workerSnapshot(worker)};
    }
    await verifyFacQueueWindow(app.worker);
    worker.appTabId=app.worker.appTabId;
    await verifyFacQueueWindow(worker);
    if (!await queueAssignmentBarrier(worker)) return {worker:workerSnapshot(worker)};
    if (worker.activeTabId && !await clearTerminalQueueTarget(worker)) {
      if (worker.authorizationReason==="temporary-unavailable") {await queueAuthorizationFailure(worker);await saveWorkers();return {worker:workerSnapshot(worker)};}
      throw new Error("The stale attempt pointer has no verified safe terminal boundary. Its draft and reservation were preserved.");
    }
    await workerScope(worker);
    if (pendingControl(worker)) return controlledWorkerResponse(worker);
    await retryUndispatchedQueueReviews(worker);
    if(workerControlRevision(worker)!==control||pendingControl(worker))return controlledWorkerResponse(worker);
    worker.state="idle";worker.reason="queue-recovered";worker.status="The original account, FAC queue and dedicated window are verified. Continuing this same queue.";
    await saveWorkers();
    await chrome.alarms.create(alarmName(worker),{periodInMinutes:1});
    if (!pendingControl(worker)) Promise.resolve().then(()=>watchTick(worker)).catch(()=>{});
  } catch(error) {
    if (!pendingControl(worker)) {
      if(["temporary-unavailable","sign-in-required","assignment-changed"].includes(worker.authorizationReason)) await queueAuthorizationFailure(worker);
      else {worker.state="blocked";worker.reason="scope-unavailable";worker.status=error.message||"The original queue could not be safely recovered.";}
    }
    await saveWorkers();
  }
  return {worker:workerSnapshot(worker)};
}
function assertExistingQueueBinding(worker,message) {
  for (const field of ["ownerId","instanceId","workflowId","workflowVersion","institutionId","institutionOrigin","windowId","tabId","key","dedicatedWindowSession","bindingToken"])
    if (message[field]!==worker[field]) throw new Error("Recovery must keep the original queue account, workflow, institution, browser binding and window session.");
  if ((message.institutionRevision??0)!==(worker.institutionRevision??0)) throw new Error("The institution assignment changed before recovery.");
}
async function explicitQueueAppContext(worker,message) {
  // appTabId is supplied by the trusted external sender, never an LMS tab.
  // Rebinding only this read-only account surface requires first-party proof;
  // the execution window/session/tab/attempt binding never changes.
  if (!Number.isInteger(message.appTabId) || message.appTabId===worker.appTabId) return {worker};
  const candidate={...worker,appTabId:message.appTabId};
  const result=await readQueueAuthorizationFromApp(candidate,"owner");
  if (!result?.owner) throw new Error("The new Teaching Assistant tab could not verify this original account and instance. The queue was preserved.");
  return {worker:candidate,owner:result.owner};
}
async function adoptExistingQueueDelivery(worker,message) {
  if (!workerCapabilities.canvasAssessmentCommentDelivery || !worker || !queueBacklog(worker) || worker.canvasDelivery || worker.recipe.queue?.assignment!=="all-assignments" ||
      worker.queuePolicy!=="existing-and-new" || worker.recipe.queue.policy!=="existing-and-new" ||
      !["paused","blocked","idle"].includes(worker.state) || watchBusy.has(worker.instanceId) || worker.inFlight || worker.resumeToken ||
      running.has(worker.activeTabId) || runningAttempts.has(worker.activeKey)) throw new Error("This worker cannot safely adopt Canvas delivery while work is unresolved or delivery is unavailable.");
  assertExistingQueueBinding(worker,message);
  const control=workerControlRevision(worker);
  const delivery=parseCanvasDelivery(message.canvasDelivery);
  if (!delivery || !Number.isSafeInteger(message.nextWorkflowVersion) || message.nextWorkflowVersion!==worker.workflowVersion+1)
    throw new Error("Adoption requires the immediately approved next delivery version.");
  const app=await explicitQueueAppContext(worker,message);
  const owner=app.owner||await readWorkerOwner(app.worker);
  if (!owner || owner.canvasDeliveryPreviousVersion!==worker.workflowVersion || owner.workflowVersion!==message.nextWorkflowVersion ||
      !owner.executionRecipe || recipeFingerprint(owner.executionRecipe)!==recipeFingerprint(worker.recipe) ||
      !parseCanvasDelivery(owner.canvasDelivery)) throw new Error("The server could not prove an unchanged recipe and explicit delivery-only version transition. The original worker was preserved.");
  const candidate={...app.worker,workflowVersion:message.nextWorkflowVersion,canvasDelivery:delivery};
  if (!await workerAuthorization(candidate,app.owner)) throw new Error("The new delivery version and original dedicated account binding could not be freshly verified.");
  await verifyFacQueueWindow(candidate);
  if(workerControlRevision(worker)!==control)return controlledWorkerResponse(worker);
  // Consent changes only these two fields on the original object. Existing
  // terminal/uncertain items and receipts remain authoritative and untouched.
  worker.workflowVersion=candidate.workflowVersion;worker.canvasDelivery=delivery;worker.appTabId=candidate.appTabId;
  worker.state="paused";worker.reason="reauthentication-required";
  await saveWorkers();
  return recoverExistingQueue(worker,{...message,workflowVersion:worker.workflowVersion});
}
async function retryUndispatchedQueueReviews(worker) {
  const observation=await currentQueueRows(worker);
  if (!observation) throw new Error("A fresh complete FAC observation is required before retrying an undispatched review item.");
  if (pendingControl(worker)) return;
  for (const item of worker.queueItems||[]) {
    if (item.state!=="needsReview" || !item.title || !item.section || !item.learnerHash || running.has(item.tabId) || runningAttempts.has(attemptKey(item.url))) continue;
    const key=attemptKey(item.url);
    const reserved=watchAttempts[JSON.stringify([worker.ownerId,key])] || Object.entries(watchAttempts).some(([saved,marker])=>{
      if (marker.ownerId!==worker.ownerId) return false;
      try {return JSON.parse(saved)[0]===key;}catch{return false;}
    });
    if (reserved) continue;
    const rows=observation.rows.filter(row=>canonicalQueueAttempt(row.url)===item.url);
    if (!rows.length || rows.some(row=>row.title!==item.title || row.courseCode!==item.section || row.learnerHash!==item.learnerHash)) continue;
    if (Number.isInteger(item.tabId)) {
      const keys=[`pending:${item.tabId}`,`generation:${item.tabId}:${key}`];
      const states=await Promise.all(keys.map(async name=>(await chrome.storage.session.get(name))[name]));
      if (states.some(Boolean)) continue;
    }
    if (pendingControl(worker)) return;
    item.reviewHistory=[...(item.reviewHistory||[]),{state:item.state,reason:item.reason,verifiedNoDispatchAt:Date.now()}];
    item.state="pending";item.reason="";
  }
  if (!await workerAuthorization(worker)) throw new Error("The account assignment changed while undispatched review items were checked.");
  await saveWorkers();
}
function recoverQueueBacklog(worker) {
  rememberQueueAssignmentTabs(worker);
  for (const item of worker.queueItems || []) {
    if (item.state === "dispatched") {
      item.state = "needsReview";
      item.reason = "Execution was interrupted after dispatch was reserved. Inspect the preserved attempt tab.";
    }
    // Opening can have succeeded before its tab id was persisted. The next
    // observation searches the window for the exact link before creating a tab.
    if (item.state === "opening") {
      if (!Number.isInteger(item.tabId)) worker.assignmentOpening ||= {url:item.url || null,beforeIds:null};
      item.state = "pending";
    }
  }
  clearQueueTarget(worker);
}

async function prepareQueueTab(message) {
  // The app dispatches with a 15-second SLA. Leave time for the final owner
  // probe and Chrome reads after waiting for a cold tab to commit its URL.
  const navigationDeadline = Date.now() + 8000;
  const responseDeadline = Date.now() + 14000;
  const preparedRead = read => new Promise((resolve,reject) => {
    const remaining = responseDeadline - Date.now();
    if (remaining <= 0) { reject(new Error("Queue preparation timed out. Retry after Chrome finishes loading its preserved FAC tab.")); return; }
    const timer = setTimeout(() => reject(new Error("Queue preparation timed out. Retry after Chrome finishes loading its preserved FAC tab.")), remaining);
    Promise.resolve().then(read).then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
  await preparedRead(() => loadDedicatedWindows());
  if (message.bindingToken !== workerBindingToken || !Number.isInteger(message.windowId) ||
      [message.institutionId, message.workflowId, message.instanceId, message.dedicatedWindowSession].some(value => typeof value !== "string" || !value.trim() || value.length > 200))
    throw new Error("Refresh and select this instance's saved dedicated Strayer window.");
  const key = dedicatedKey(message);
  // An explicit Start shares the preview lock across all app tabs. Wait for
  // the current preview operation, within this request's existing deadline,
  // then revalidate the saved record and account before preparing any tab.
  if (dedicatedPreparationWaiters.has(key)) throw new Error("This dedicated window is already being prepared.");
  dedicatedPreparationWaiters.add(key);
  try {
    const preview = dedicatedPreviewJobs.get(key);
    if (preview) await preparedRead(() => preview);
    if (dedicatedJobs.has(key)) throw new Error("This dedicated window is already being updated.");
    dedicatedJobs.add(key);
  } finally { dedicatedPreparationWaiters.delete(key); }
  try {
    const record = dedicatedWindows.get(key);
    if (!record || record.ownerId !== message.ownerId || record.windowId !== message.windowId ||
        record.institutionId !== message.institutionId || record.institutionOrigin !== canvasOrigin ||
        record.bindingToken !== message.bindingToken || record.dedicatedWindowSession !== message.dedicatedWindowSession)
      throw new Error("The saved dedicated Strayer assignment changed.");
    if ([...dedicatedWindows.values()].filter(value => value.windowId === record.windowId && value.bindingToken === workerBindingToken).length !== 1)
      throw new Error("The dedicated window assignment is ambiguous. Refresh its saved assignment before starting.");
    dedicatedUrl(record.url);
    if (new URL(record.url).protocol !== "https:") throw new Error("Queue preparation requires the saved HTTPS workflow URL.");
    const verify = async () => {
      const probe = await preparedRead(() => dedicatedProbe(record));
      if (!dedicatedCommitted(record, probe) || probe.bindingToken && probe.bindingToken !== workerBindingToken)
        throw new Error("The account or dedicated window assignment changed.");
      const window = await preparedRead(() => listRead(() => chrome.windows.get(record.windowId), null));
      if (!window) throw new Error("The assigned Chrome window could not be verified.");
      if (window.type !== "normal") throw new Error("Select the assigned normal Chrome window.");
    };
    await verify();
    const execution = workers.get(message.instanceId);
    if (execution && liveWorkerStates.has(execution.state)) throw new Error("Reconcile the active queue before preparing its tab.");
    const inventory = await preparedRead(() => listRead(() => chrome.tabs.query({ windowId: record.windowId }), null));
    if (!Array.isArray(inventory)) throw new Error("The assigned window's tab inventory could not be verified.");
    const matches = inventory.filter(tab => tab.url === facQueueUrl || tab.pendingUrl === facQueueUrl);
    if (matches.length > 1) throw new Error("Multiple FAC Needs Grading tabs are ambiguous. Select one before starting.");
    let tab = matches[0];
    if (tab?.pendingUrl && tab.pendingUrl !== facQueueUrl)
      throw new Error("The FAC tab is navigating to an unrelated page. It was preserved.");
    await verify();
    if (Date.now() >= navigationDeadline) throw new Error("Queue preparation is still waiting for Chrome. Retry after its FAC tab finishes loading.");
    if (!tab) {
      // Persist intent before creation: an interrupted request must not open a
      // second queue tab. A later request may adopt the one exact existing tab.
      if (record.queueTabOpening) throw new Error("A prior queue tab opening needs reconciliation in its assigned window.");
      record.queueTabOpening = true;
      await preparedRead(() => saveDedicatedWindows());
      tab = await preparedRead(() => chrome.tabs.create({ windowId: record.windowId, url: facQueueUrl, active: true }));
    }
    if (!Number.isInteger(tab?.id) || tab.windowId !== record.windowId ||
        (tab.url !== facQueueUrl && tab.pendingUrl !== facQueueUrl)) throw new Error("The queue tab did not open in the assigned window.");
    const tabId = tab.id;
    do {
      tab = await preparedRead(() => listRead(() => chrome.tabs.get(tabId), null));
      if (!tab || tab.windowId !== record.windowId) throw new Error("The intended FAC tab moved or closed before its URL committed.");
      if (tab.pendingUrl && tab.pendingUrl !== facQueueUrl || tab.url && tab.url !== facQueueUrl && !tab.pendingUrl)
        throw new Error("The intended FAC tab redirected or started unrelated navigation. It was preserved.");
      const current = await preparedRead(() => listRead(() => chrome.tabs.query({ windowId: record.windowId }), null));
      if (!Array.isArray(current)) throw new Error("The current FAC tab inventory could not be verified.");
      const exact = current.filter(value => value.url === facQueueUrl || value.pendingUrl === facQueueUrl);
      if (exact.length !== 1 || exact[0].id !== tabId) throw new Error("The current FAC tabs are ambiguous. They were preserved.");
      if (tab.url === facQueueUrl && !tab.pendingUrl) break;
      if (Date.now() >= navigationDeadline) throw new Error("The FAC tab has not committed its exact queue URL yet. Retry after it finishes loading; its existing tab was preserved.");
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (true);
    await verify();
    // Authorization yields to Chrome events; return only a still-committed
    // target so the immediately following workerStart can verify the same tab.
    tab = await preparedRead(() => listRead(() => chrome.tabs.get(tabId), null));
    if (!tab || tab.windowId !== record.windowId || tab.url !== facQueueUrl || tab.pendingUrl)
      throw new Error("The FAC tab changed before preparation completed. Retry with its preserved tab.");
    const finalInventory = await preparedRead(() => listRead(() => chrome.tabs.query({ windowId: record.windowId }), null));
    const finalMatches = Array.isArray(finalInventory) ? finalInventory.filter(value => value.url === facQueueUrl || value.pendingUrl === facQueueUrl) : [];
    if (finalMatches.length !== 1 || finalMatches[0].id !== tabId || finalMatches[0].url !== facQueueUrl || finalMatches[0].pendingUrl)
      throw new Error("The FAC tab inventory changed before preparation completed. Its tabs were preserved.");
    delete record.queueTabOpening;
    if (record.provisional) record.provisional = false;
    await preparedRead(() => saveDedicatedWindows());
    return { queueTab: { id: tab.id, key: facQueueUrl, origin: new URL(facQueueUrl).origin, title: "Strayer FAC Needs Grading" } };
  } finally { dedicatedJobs.delete(key); }
}

function reconcileQueueBacklog(worker, observation) {
  const { rows, courseSections } = observation;
  if (!Array.isArray(courseSections) || !courseSections.length) throw new Error("The current approved course section inventory was not verified.");
  const configuration = queueConfiguration(worker);
  worker.queueItems ||= [];
  // An identifiable row with no safe destination must never poison otherwise
  // verified rows or be opened speculatively. Retain only its queue metadata.
  for (const row of rows.filter(row => eligibleQueueRow(row, configuration) && !canonicalQueueAttempt(row.url))) {
    const identity = JSON.stringify([row.courseCode, row.title]);
    if (!worker.queueItems.some(item => item.invalidIdentity === identity)) worker.queueItems.push({
      invalidIdentity: identity, state: "needsReview", reason: "A matching assignment has no unique verified direct attempt link. Inspect its FAC row manually." });
  }
  const urls = eligibleQueueUrls(rows.filter(row => canonicalQueueAttempt(row.url)), configuration);
  if (worker.queuePolicy !== "existing-and-new" && !worker.queueInitialized) {
    worker.queueBaseline = urls;
    worker.queueInitialized = true;
  }
  for (const item of worker.queueItems) {
    if (item.state === "opening" && !worker.resumeToken) item.state = "pending";
    if (item.state === "skipped" && item.reason === "No longer present in the current verified Needs Grading queue." && urls.includes(item.url)) {
      item.state = "pending";
      item.reason = "";
    }
  }
  for (const url of urls) {
    const matches = rows.filter(row => canonicalQueueAttempt(row.url) === url);
    const titles = new Set(matches.map(row => row.title));
    const title = titles.size === 1 ? [...titles][0] : null;
    const sections = new Set(matches.map(row => row.courseCode));
    const section = sections.size === 1 ? [...sections][0] : null;
    const existing = worker.queueItems.find(item => item.url === url);
    if (existing) {
      if (!existing.title && title) existing.title = title;
      if (!existing.section && section) existing.section = section;
      if (existing.state === "pending" && (!section || section !== existing.section)) {
        existing.state = "needsReview";
        existing.reason = "The FAC attempt's course section changed or is ambiguous.";
      }
      continue;
    }
    if (worker.queuePolicy !== "existing-and-new" && worker.queueBaseline?.includes(url)) continue;
    const assignment = facAssignmentIdentity(title, url);
    const week = assignment ? queueAssignmentWeek(assignment.title) : null;
    const identities = new Set(rows.filter(row => canonicalQueueAttempt(row.url) === url).map(row => row.learnerHash).filter(Boolean));
    const learnerHash = identities.size === 1 ? [...identities][0] : null;
    const valid = !!assignment && !!section && (configuration.assignment === "all-assignments" ? !!quizQueueWeek(assignment.title) || !!learnerHash : !!quizQueueWeek(assignment.title));
    worker.queueItems.push({ url, week, title, section, learnerHash, state: valid ? "pending" : "needsReview", reason: valid ? "" : "The FAC assignment, course section or learner identity is ambiguous." });
  }
  for (const item of worker.queueItems) {
    if (item.state === "pending" && !urls.includes(item.url)) {
      item.state = "skipped";
      item.reason = "No longer present in the current verified Needs Grading queue.";
    }
  }
  worker.queueInitialized = true;
  worker.queueScope = observation.scope;
  worker.queueFilters = observation.filters;
  worker.queueCourseSections = courseSections;
  return worker.queueItems.find(item => item.state === "dispatched" && worker.resumeToken && item.url === worker.queueCandidate) ||
    worker.queueItems.find(item => item.state === "pending");
}

async function openBacklogAttempt(worker, item) {
  if (!await queueAssignmentBarrier(worker,undefined,item)) return null;
  if (worker.assignmentAdoptUrl && worker.assignmentAdoptUrl !== item.url) return null;
  const [windowTabs, attemptTabs] = await Promise.all([
    chrome.tabs.query({ windowId: worker.windowId }),
    chrome.tabs.query({ url: canvasOrigin + "/courses/*/gradebook/speed_grader*" }),
  ]);
  const inventory = [...new Map([...windowTabs, ...attemptTabs].map(tab => [tab.id, tab])).values()];
  const ambiguousRevision = raw => {
    const candidate=nativeQueueAttempt(raw)?.canonical;
    if (!candidate || candidate===item.url) return false;
    const left=new URL(candidate),right=new URL(item.url);
    return left.pathname===right.pathname && ["assignment_id","student_id"].every(key=>left.searchParams.get(key)===right.searchParams.get(key)) &&
      (!left.searchParams.get("facAttempt") || !right.searchParams.get("facAttempt"));
  };
  const matchingTabs = inventory.filter(tab => nativeQueueAttempt(tab.url)?.canonical === item.url || nativeQueueAttempt(tab.pendingUrl)?.canonical === item.url ||
    ambiguousRevision(tab.url) || ambiguousRevision(tab.pendingUrl));
  if (matchingTabs.some(tab=>ambiguousRevision(tab.url)||ambiguousRevision(tab.pendingUrl)))
    throw new Error("This learner and assignment already have an open tab whose revision cannot be proved distinct. Its tab and edits were preserved for review.");
  if (matchingTabs.some(tab => tab.windowId !== worker.windowId)) throw new Error("This attempt is already open in another window. Its tab and edits were preserved for review.");
  const matches = matchingTabs.filter(tab => tab.windowId === worker.windowId);
  if (matches.length > 1) throw new Error("Multiple tabs match this attempt. They were preserved for review.");
  if (!worker.resumeToken) item.state = "opening";
  await saveWorkers();
  if (pendingControl(worker)) return null;
  let created = matches[0];
  if (!created) {
    worker.assignmentOpening = {url:item.url,nonce:crypto.randomUUID()};
    await saveWorkers();
    if (pendingControl(worker)) {delete worker.assignmentOpening;return null;}
    assignmentOpenJobs.add(worker.instanceId);
    try {created = await chrome.tabs.create({ windowId: worker.windowId, url: item.url, active: true });}
    finally {assignmentOpenJobs.delete(worker.instanceId);}
    if (Number.isInteger(created?.id)) {
      worker.assignmentOpening.returnedTabId=created.id;
      await saveWorkers();
    }
  }
  if (!Number.isInteger(created?.id) || created.windowId !== worker.windowId) throw new Error("The attempt did not open in its assigned window.");
  if (!matches.length) item.automationTabOwner = { ownerId:worker.ownerId,instanceId:worker.instanceId,windowId:worker.windowId,
    dedicatedWindowSession:worker.dedicatedWindowSession,tabId:created.id,url:item.url,nonce:crypto.randomUUID() };
  item.tabId = created.id;
  if (!worker.resumeToken) item.assignmentUnmutated = !watchAttempts[JSON.stringify([worker.ownerId,attemptKey(item.url)])];
  worker.activeTabId = created.id;
  worker.activeKey = attemptKey(item.url);
  rememberQueueAssignmentTabs(worker);
  delete worker.assignmentOpening;
  await saveWorkers();
  return waitQueueAttemptCommitted(worker, created.id, item.url);
}

async function waitQueueAttemptCommitted(worker, tabId, candidate) {
  const until = Date.now() + 25000;
  do {
    if (pendingControl(worker)) return null;
    // A new Chrome tab may still expose about:blank or only pendingUrl. The
    // original FAC binding remains authoritative until the attempt commits;
    // strict boundTab/workerScope must never run against this provisional URL.
    await verifyFacQueueWindow(worker);
    if (worker.activeTabId !== tabId || worker.queueCandidate !== candidate || worker.activeKey !== attemptKey(candidate))
      throw new Error("The pending queue attempt identity changed before its document committed.");
    const tab = await chrome.tabs.get(tabId);
    const committed = nativeQueueAttempt(tab.url)?.canonical === candidate;
    const pending = nativeQueueAttempt(tab.pendingUrl)?.canonical === candidate;
    const blank = !tab.url || tab.url === "about:blank";
    if (tab.windowId !== worker.windowId || tab.pendingUrl && !pending || !committed && !(blank && pending))
      throw new Error("The attempt moved or redirected. Its tab was preserved.");
    if (tab.status === "complete" && committed && !tab.pendingUrl) {
      await workerScope(worker);
      const final = await boundTab(tabId, worker.activeKey);
      if (final.windowId !== worker.windowId || final.status !== "complete" || final.pendingUrl || nativeQueueAttempt(final.url)?.canonical !== candidate)
        throw new Error("The attempt changed before its committed document could be used. Its tab was preserved.");
      return final;
    }
    await new Promise(resolve => setTimeout(resolve, 400));
  } while (Date.now() < until);
  throw new Error("The attempt did not finish loading. Inspect its preserved tab.");
}

async function watchQueueBacklog(worker) {
  const legacySignIn = legacyFacSignInBlock(worker);
  if (watchBusy.has(worker.instanceId) || !["idle", "watching"].includes(worker.state) && !legacySignIn) return;
  watchBusy.add(worker.instanceId);
  try {
    if (legacySignIn && !worker.facSignInRecovery) {
      // The old FAC-left error also covered unrelated navigation. Only an
      // observed sign-in in the original bound tab may establish provenance.
      if (!await workerAuthorization(worker)) { await queueAuthorizationFailure(worker); return; }
      if (pendingControl(worker)) return;
      try { await verifyFacQueueWindow(worker); }
      catch (error) { if (await holdFacSignIn(worker,error)) return; throw error; }
      await chrome.alarms.clear(alarmName(worker));
      return;
    }
    worker.state = "watching";
    while (!pendingControl(worker)) {
      if (!await workerAuthorization(worker)) {
        await queueAuthorizationFailure(worker);
        break;
      }
      await verifyFacQueueWindow(worker);
      if (!await queueAssignmentBarrier(worker)) break;
      await workerScope(worker);
      const observation = await currentQueueRows(worker);
      if (!observation || pendingControl(worker)) break;
      if (worker.facSignInRecovery && worker.queueCourseSections?.length &&
          JSON.stringify(observation.courseSections) !== JSON.stringify(worker.queueCourseSections))
        throw new Error("The approved FAC sections changed after sign-in. Recover this same queue after verifying its saved scope.");
      delete worker.facSignInRecovery;
      let item = reconcileQueueBacklog(worker, observation);
      if (!await queueAssignmentBarrier(worker,observation,item)) break;
      if (worker.assignmentAdoptUrl) item = worker.queueItems.find(value => value.state === "pending" && value.url === worker.assignmentAdoptUrl);
      await saveWorkers();
      if (!item) {
        worker.reason = "waiting-new-submission";
        worker.status = worker.canvasDelivery ? `Existing eligible ${queueConfiguration(worker).courseCode} assignments are handled. Watching ${worker.queueCourseSections.length} verified sections; only receipt-verified owned attempt tabs close.` : `Existing eligible ${queueConfiguration(worker).courseCode} assignments are handled. Watching all ${worker.queueCourseSections.length} verified sections for new submissions; drafts remain open and unposted.`;
        break;
      }
      if (!await workerAuthorization(worker)) {await queueAuthorizationFailure(worker);break;}
      await verifyFacQueueWindow(worker);
      if (pendingControl(worker)) break;
      worker.queueCandidate = item.url;
      worker.queueWeek = item.week;
      worker.queueTitle = item.title;
      worker.approvedScope = approvedWatchScope(item.url);
      worker.reason = "grading-queue";
      worker.status = worker.canvasDelivery ? `Preparing one verified ${queueConfiguration(worker).courseCode} assignment across ${worker.queueCourseSections.length} approved sections for explicitly enabled Canvas delivery.` : `Preparing one verified ${queueConfiguration(worker).courseCode} assignment draft across ${worker.queueCourseSections.length} approved sections. Nothing will be posted.`;
      // Owner-scoped attempt reservations survive worker replacement and MV3
      // suspension, including interruptions before report parsing completes.
      const reservation = JSON.stringify([worker.ownerId, attemptKey(item.url)]);
      const prior = watchAttempts[reservation] || Object.entries(watchAttempts).find(([revision, marker]) => {
        if (marker.ownerId !== worker.ownerId) return false;
        try { return JSON.parse(revision)[0] === attemptKey(item.url); } catch { return false; }
      })?.[1];
      if (prior && !(worker.resumeToken && prior.instanceId === worker.instanceId)) {
        item.state = prior.state === "completed" ? "skipped" : "needsReview";
        item.reason = "This attempt already has a recorded dispatch. Its existing tab and edits were preserved.";
        clearQueueTarget(worker);
        await saveWorkers();
        continue;
      }
      try {
        const tab = await openBacklogAttempt(worker, item);
        if (!tab || pendingControl(worker)) { if (!worker.resumeToken) { item.state = "pending"; clearQueueTarget(worker); } break; }
        const general = !quizQueueWeek(facAssignmentIdentity(item.title, item.url)?.title) && queueConfiguration(worker).assignment === "all-assignments";
        const deliverQuiz = Boolean(worker.canvasDelivery) && !general;
        const nativeAssessment = general || deliverQuiz;
        const report = nativeAssessment ? await readyGeneralAttempt(worker, tab, item, deliverQuiz) : await readyQueueReport(worker, tab);
        if (!report || pendingControl(worker)) { if (!worker.resumeToken) { item.state = "pending"; clearQueueTarget(worker); } break; }
        const eligibility = nativeAssessment ? { eligible: report.eligible } : worker.resumeToken ? { eligible: true } : await execute(tab.id, pageAction, [tab.url, "watchEligibility", "", report], report.top);
        if (typeof eligibility?.eligible !== "boolean") throw new Error("The native grade and draft state could not be verified.");
        if (!eligibility.eligible) {
          item.state = report.reviewReason ? "needsReview" : "skipped";
          item.reason = report.reviewReason || "An existing grade, rubric selection or draft was preserved.";
        } else {
          // Scope/account failures are global and must never be classified as
          // one bad attempt. Recheck them again after per-attempt handling.
          await workerScope(worker);
          if (!await workerAuthorization(worker)) {
            if (!worker.resumeToken) item.state = "pending";
            await queueAuthorizationFailure(worker);
            break;
          }
          if (pendingControl(worker)) { if (!worker.resumeToken) item.state = "pending"; break; }
          // Loading a report can take time. Refresh and verify the complete
          // source again before reserving any rubric or feedback mutation.
          let fresh;
          try {
            fresh = await currentQueueRows(worker);
            if (fresh && (fresh.scope !== observation.scope || fresh.filters !== observation.filters ||
                JSON.stringify(fresh.courseSections) !== JSON.stringify(observation.courseSections)))
              throw Object.assign(new Error("The approved FAC course or section scope changed before dispatch. A fresh complete observation will retry."), { retryableFacObservation: true });
          } catch (error) { error.globalQueueScope = true; throw error; }
          if (!fresh || pendingControl(worker)) { if (!worker.resumeToken) item.state = "pending"; break; }
          if (!eligibleQueueUrls(fresh.rows.filter(row => canonicalQueueAttempt(row.url)), queueConfiguration(worker)).includes(item.url)) {
            item.state = worker.resumeToken ? "needsReview" : "skipped";
            item.reason = "No longer present in the current verified Needs Grading queue.";
            clearQueueTarget(worker);
            await saveWorkers();
            continue;
          }
          const currentTitles = new Set(fresh.rows.filter(row => canonicalQueueAttempt(row.url) === item.url).map(row => row.title));
          if (currentTitles.size !== 1 || !currentTitles.has(item.title)) throw new Error("The FAC assignment identity changed before dispatch.");
          if (item.section && fresh.rows.some(row => canonicalQueueAttempt(row.url) === item.url && row.courseCode !== item.section))
            throw new Error("The FAC assignment's approved course section changed before dispatch.");
          const key = attemptKey(item.url);
          if (runningAttempts.has(key)) throw new Error("Another replay already owns this attempt. Review it before retrying.");
          // Another instance may have reserved this attempt while the report
          // and final queue read were pending. Reserve synchronously so two
          // different windows cannot both pass the last check.
          const reserved = watchAttempts[reservation];
          if (reserved && !(worker.resumeToken && reserved.instanceId === worker.instanceId)) {
            item.state = reserved.state === "completed" ? "skipped" : "needsReview";
            item.reason = "Another instance already reserved this attempt. Its draft was preserved.";
            clearQueueTarget(worker);
            await saveWorkers();
            continue;
          }
          item.state = "dispatched";
          item.assignmentUnmutated = false;
          worker.inFlight = true;
          watchAttempts[reservation] = { ownerId: worker.ownerId, instanceId: worker.instanceId, state: "dispatched" };
          await chrome.storage.session.set({ watchAttempts });
          await saveWorkers();
          const result = nativeAssessment ? await gradeGeneralAttempt(worker, tab, item, report) : await handle({ action: "replay", id: tab.id, key, recipe: worker.recipe, resumeToken: worker.resumeToken }, worker);
          worker.inFlight = false;
          worker.resumeToken = result.resumeToken;
          if (result.paused || result.resumeToken) {
            worker.state = "paused";
            item.state = "dispatched";
            worker.status = result.status;
            break;
          }
          if (result.cancelled || pendingControl(worker)) {
            item.state = "needsReview";
            item.reason = "Execution stopped at a safe boundary. Inspect the preserved attempt.";
            break;
          }
          if (worker.canvasDelivery) {
            if (!result.deliveryCompletion || item.delivery?.phase !== "both-confirmed") throw new Error("Canvas delivery has not verified both durable receipts. Preserve this attempt for review.");
            item.state = "submitted";
            item.reason = "Assessment and feedback were submitted with persisted receipts.";
            watchAttempts[reservation].state = "completed";
            await chrome.storage.session.set({ watchAttempts });
            await saveWorkers();
            await closeCompletedCanvasTab(worker,tab,item,result.deliveryCompletion);
          } else {
            item.state = "drafted";
            item.reason = "Verified feedback draft left open and unposted.";
          }
          watchAttempts[reservation].state = "completed";
          await chrome.storage.session.set({ watchAttempts });
          if (worker.queuePolicy !== "existing-and-new") {
            worker.state = "completed";
            worker.completedAttempt = true;
            worker.status = worker.canvasDelivery ? "One assessment and feedback comment were submitted with persisted receipts." : "One verified assignment draft is ready in its preserved tab. Nothing was posted.";
            clearQueueTarget(worker);
            break;
          }
        }
      } catch (error) {
        if (error.globalQueueScope) throw error;
        item.state = item.delivery?.phase === "both-confirmed" ? "submitted" : "needsReview";
        item.reason = error.message || "The attempt could not be safely verified.";
        worker.inFlight = false;
      }
      await saveWorkers();
      // A changed window, account, FAC document or section scope blocks the
      // entire observer even when first noticed during a local attempt read.
      await verifyFacQueueWindow(worker);
      if (!await workerAuthorization(worker)) {
        await queueAuthorizationFailure(worker);
        break;
      }
      clearQueueTarget(worker);
      await saveWorkers();
      if (!await queueAssignmentBarrier(worker)) break;
    }
    if (worker.state === "pausing") worker.state = "paused";
    if (worker.state === "stopping") worker.state = "stopped";
    if (worker.state === "watching") worker.state = "idle";
    if (!["idle", "watching"].includes(worker.state)) await chrome.alarms.clear(alarmName(worker));
  } catch (error) {
    if (await holdFacSignIn(worker,error)) return;
    if (worker.authorizationReason==="temporary-unavailable" && !worker.inFlight && !pendingControl(worker)) {
      await queueAuthorizationFailure(worker);return;
    }
    if (error.retryableFacObservation && !worker.inFlight && !worker.resumeToken) {
      for (const item of worker.queueItems || []) if (item.state === "opening") item.state = "pending";
      clearQueueTarget(worker);
    }
    worker.state = ["stopping", "stopped"].includes(worker.state) ? "stopped" : ["pausing", "paused"].includes(worker.state) ? "paused" :
      error.retryableFacObservation && !worker.inFlight ? "idle" : "blocked";
    worker.reason = worker.state === "idle" ? "retrying-fac-observation" : "watch-evidence-unavailable";
    worker.status = error.message || "The queue scope could not be verified.";
    if (worker.state === "blocked") await chrome.alarms.clear(alarmName(worker));
  } finally {
    watchBusy.delete(worker.instanceId);
    worker.updatedAt = Date.now();
    await saveWorkers();
  }
}

function canonicalQueueAttempt(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.origin !== "https://canvas.strayer.edu" || url.username || url.password || url.hash ||
      !/^\/courses\/[1-9]\d*\/gradebook\/speed_grader\/?$/.test(url.pathname)) return null;
  const params = url.searchParams;
  if ([...params.keys()].some(k => !["assignment_id", "student_id", "facAttempt"].includes(k)) ||
      ["student_id", "assignment_id"].some(k => params.getAll(k).length !== 1 || !/^[1-9]\d*$/.test(params.get(k))) ||
      params.getAll("facAttempt").length > 1 || (params.has("facAttempt") && !/^[0-9]{1,20}$/.test(params.get("facAttempt")))) return null;
  params.sort();
  return url.href;
}
function nativeQueueAttempt(raw) {
  if(typeof raw!=="string" || raw.length>4096 || /[\u0000-\u0020\u007f\\]/.test(raw))return null;
  let url;try{url=new URL(raw);}catch{return null;}
  const aliases=url.searchParams.getAll("anonymous_id");
  if(aliases.length>1 || aliases.length && (!/^[A-Za-z0-9_-]{1,128}$/.test(aliases[0]) || !/^[1-9][0-9]*$/.test(url.searchParams.get("facAttempt")||"")))return null;
  url.searchParams.delete("anonymous_id");
  const canonical=canonicalQueueAttempt(url.href);
  return canonical?{canonical,anonymousId:aliases[0]||null}:null;
}
function sameNativeQueueUrl(left,right) {
  const a=nativeQueueAttempt(left),b=nativeQueueAttempt(right);
  return !!a&&!!b&&a.canonical===b.canonical&&a.anonymousId===b.anonymousId;
}
function verifyQueueNativeTab(worker,tab,freeze=false) {
  const native=nativeQueueAttempt(tab.url);
  if(!native || native.canonical!==worker.queueCandidate)return false;
  const item=worker.queueItems?.find(value=>value.url===worker.queueCandidate&&value.tabId===tab.id);
  const previous=worker.activeNativeUrl||item?.nativeUrl;
  if(previous&&!sameNativeQueueUrl(previous,tab.url)) {
    const before=nativeQueueAttempt(previous);
    const untouched=!worker.activeNativeFrozen&&!worker.inFlight&&!worker.resumeToken&&(!item||["opening","pending"].includes(item.state))&&
      !watchAttempts[JSON.stringify([worker.ownerId,worker.activeKey])];
    if(!untouched||!before||before.anonymousId||!native.anonymousId||before.canonical!==native.canonical)return false;
  }
  worker.activeNativeUrl=tab.url;
  if(item)item.nativeUrl=tab.url;
  if(freeze)worker.activeNativeFrozen=true;
  return true;
}

function quizQueueWeek(title) {
  const match = /^Week\s+([1-9]\d?)\s*[-\u2013\u2014:]\s*Submit Extra Credit Quiz Results$/i.exec(String(title).trim());
  return match ? Number(match[1]) : null;
}

function queueAssignmentWeek(title) {
  const match = /\bWeek\s+([1-9]\d?)(?!\d)/i.exec(String(title));
  return match ? Number(match[1]) : null;
}

function facAssignmentIdentity(rawTitle, rawUrl) {
  if (typeof rawTitle !== "string" || !rawTitle.trim()) return null;
  const url = canonicalQueueAttempt(rawUrl);
  const revision = url ? new URL(url).searchParams.get("facAttempt") : null;
  const suffix = /^(.*) - Attempt ([0-9]+)$/.exec(rawTitle);
  if (!suffix) return { title: rawTitle, revision };
  if (!url || !suffix[1].trim() || !/^[1-9][0-9]*$/.test(suffix[2]) || revision !== suffix[2]) return null;
  return { title: suffix[1], revision };
}

function eligibleQueueRow(row, configuration) {
  const assignment = facAssignmentIdentity(row.title, row.url);
  return typeof row.courseCode === "string" &&
    new RegExp("^" + configuration.courseCode.replace(/([A-Z]+)([0-9]+)/, "$1\\s*$2") + "(?:$|[\\s:-]|\\d{3}[A-Z]{2})", "i").test(row.courseCode.trim()) &&
    (!Array.isArray(configuration.sections) || configuration.sections.includes(new RegExp("^" + configuration.courseCode + "-([0-9]{3})-[0-9]+$").exec(row.courseCode.trim())?.[1])) &&
    (configuration.assignment === "all-assignments" ? typeof row.title === "string" && !!row.title.trim() : !!quizQueueWeek(assignment?.title)) &&
    (!configuration.weeks.length || configuration.weeks.includes(queueAssignmentWeek(assignment?.title || row.title)));
}
function eligibleQueueUrls(rows, configuration = { courseCode: "CIS376", weeks: [] }) {
  if (!Array.isArray(rows) || rows.length > 10000) throw new Error("The queue could not be verified.");
  const urls = [];
  for (const row of rows) {
    if (!eligibleQueueRow(row, configuration)) continue;
    const url = canonicalQueueAttempt(row.url);
    if (!url) throw new Error("A matching approved-course quiz is missing a direct, verifiable Strayer SpeedGrader attempt link.");
    urls.push(url);
  }
  return [...new Set(urls)];
}

function nextQueueAttempt(previous, rows, configuration) {
  const urls = eligibleQueueUrls(rows, configuration);
  if (!Array.isArray(previous)) return null;
  const seen = new Set(previous);
  return urls.find(url => !seen.has(url)) || null;
}

// Executed in the exact FAC document. Extract only data from an identifiable queue table.
function reconcileFacCourseFilter(expected, course = "CIS376", requestedSections = "all") {
  const fail = error => ({ok:false,error});
  if (location.href !== expected) return fail("The FAC queue changed or requires sign-in.");
  const text = el => (el?.innerText || el?.textContent || "").replace(/\s+/g," ").trim();
  if (!/^[A-Z]{2,8}[0-9]{2,4}$/.test(course) || requestedSections !== "all" && (!Array.isArray(requestedSections) || !requestedSections.length || requestedSections.length > 999 ||
      [...requestedSections].some(value => typeof value !== "string" || !/^(?!000)[0-9]{3}$/.test(value)) || new Set(requestedSections).size !== requestedSections.length))
    return fail("The approved FAC course or named section selection is invalid.");
  const pickers = [...document.querySelectorAll(".course-filter")].filter(el => el.getClientRects().length);
  if (pickers.length !== 1) return fail("Waiting for one identifiable FAC Courses picker.");
  const picker = pickers[0];
  const toggles = [...picker.querySelectorAll(".action-menu--toggle")].filter(el => el.getClientRects().length && text(el) === "Courses");
  if (toggles.length !== 1) return fail("The FAC Courses control is ambiguous.");
  const toggle = toggles[0];
  const open = toggle.classList.contains("active") || picker.classList.contains("active") || toggle.getAttribute("aria-expanded") === "true";
  if (!open) { toggle.click(); return {ok:true,value:{ready:false}}; }
  const groups = [...picker.querySelectorAll('label.course-group input[type="checkbox"][name="course"]')];
  const sections = [...picker.querySelectorAll('label.course-section input[type="checkbox"]')];
  if (!groups.length || !sections.length) {
    if (!open) { toggle.click(); return {ok:true,value:{ready:false}}; }
    return fail("Waiting for the FAC Courses section inventory.");
  }
  if (new Set(groups.map(el => el.value)).size !== groups.length || groups.some(el => !/^[A-Z]+\d+$/.test(el.value)) ||
      new Set(sections.map(el => el.value)).size !== sections.length || sections.some(el => !/^([A-Z]+\d+)-\d{3}-\d+$/.test(el.value) || !groups.some(group => el.value.startsWith(group.value + "-"))))
    return fail("The FAC course and section inventory is ambiguous.");
  const target = groups.filter(el => el.value === course && text(el.closest("label.course-group").querySelector("div")) === course);
  const courseSections = sections.filter(el => el.value.startsWith(course + "-"));
  if (target.length !== 1 || !courseSections.length) return fail("The current approved course sections could not be identified.");
  const count = [...target[0].closest("label.course-group").children].map(el => /^(\d+)\s+sections?$/.exec(text(el))).find(Boolean);
  if (!count || Number(count[1]) !== courseSections.length) return fail("The approved course section inventory is incomplete.");
  const subset = Array.isArray(requestedSections);
  const wanted = subset ? requestedSections.map(number => courseSections.filter(el => el.value.split("-")[1] === number)) : [courseSections];
  if (subset && wanted.some(matches => matches.length !== 1)) return fail("A requested FAC section is missing or ambiguous across terms. No selection was widened.");
  const selectedSections = wanted.flat();
  const selectedValues = new Set(selectedSections.map(el => el.value));
  const completeCourse = selectedSections.length === courseSections.length;
  // Native clicks let FAC update its own state. Never change unrelated controls.
  const mismatch = sections.find(el => el.checked !== selectedValues.has(el.value) || el.indeterminate);
  const groupMismatch = groups.find(el => el === target[0] && !completeCourse ? el.checked : el.checked !== (el === target[0]) || el.indeterminate);
  if (mismatch || groupMismatch) {
    if (!open) { toggle.click(); return {ok:true,value:{ready:false}}; }
    // Named scopes never toggle a group, which could momentarily select every
    // section. Each fresh observation clicks one exact section checkbox only.
    const control = subset ? mismatch : groupMismatch || mismatch;
    if (!control) return fail("The FAC course group does not reflect the exact named section selection.");
    if (control.disabled || !control.getClientRects().length) return fail("A FAC course checkbox is unavailable.");
    control.click();
    return {ok:true,value:{ready:false}};
  }
  const chips = [...document.querySelectorAll(".list--tags.active-filter-list button")].filter(el => el.getClientRects().length && /^(?:[A-Z]+\d+)(?:-\d{3}-\d+)?$/.test(text(el)));
  const verifiedSections = [...selectedValues].sort();
  const chipValues = chips.map(text).sort();
  const courseChip = chipValues.length === 1 && chipValues[0] === course;
  const sectionChips = JSON.stringify(chipValues) === JSON.stringify(verifiedSections);
  if (subset && !completeCourse ? !sectionChips : !courseChip) return fail("Waiting for the exact approved FAC course or section filter tags.");
  // Keep a named-scope inventory mounted for every page read. A course-only
  // chip cannot independently prove a partial scope if native options unmount.
  if (open && !subset) toggle.click();
  return {ok:true,value:{ready:true,sections:verifiedSections}};
}

function readFacQueue(expected, expectedSections, selectedCourse = "CIS376", includeLearnerIdentity = false, requestedSections = "all") {
  if (location.href !== expected) return {ok:false, error:"The FAC queue changed or requires sign-in."};
  const subset = Array.isArray(requestedSections);
  if (!/^[A-Z]{2,8}[0-9]{2,4}$/.test(selectedCourse) || requestedSections !== "all" && (!subset || !requestedSections.length || requestedSections.length > 999 ||
      [...requestedSections].some(value => typeof value !== "string" || !/^(?!000)[0-9]{3}$/.test(value)) || new Set(requestedSections).size !== requestedSections.length))
    return {ok:false,error:"The approved FAC course or named section selection is invalid."};
  const text = el => (el?.innerText || el?.textContent || "").replace(/\s+/g, " ").trim();
  const visible = el => !!el?.getClientRects().length;
  const learnerHash = value => {
    const normalized = (String(value).normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).sort().join(" ");
    if (!normalized) return null;
    let first = 14695981039346656037n, second = 7809847782465536322n;
    for (const char of normalized) {
      const code = BigInt(char.codePointAt(0));
      first = BigInt.asUintN(64, (first ^ code) * 1099511628211n);
      second = BigInt.asUintN(64, (second ^ code) * 1099511628211n);
    }
    return first.toString(16).padStart(16,"0") + second.toString(16).padStart(16,"0");
  };
  // Every page read verifies the native picker state, including hidden checkboxes.
  if (expectedSections) {
    const pickers = [...document.querySelectorAll(".course-filter")].filter(visible);
    if (pickers.length !== 1) return {ok:false,error:"The verified FAC course picker disappeared."};
    const groups = [...pickers[0].querySelectorAll('label.course-group input[type="checkbox"][name="course"]')];
    const sections = [...pickers[0].querySelectorAll('label.course-section input[type="checkbox"]')];
    const actual = sections.filter(el => el.value.startsWith(selectedCourse + "-")).map(el => el.value).sort();
    const chips = [...document.querySelectorAll(".list--tags.active-filter-list button")].filter(el => visible(el) && /^(?:[A-Z]+\d+)(?:-\d{3}-\d+)?$/.test(text(el)));
    const target = groups.filter(el => el.value === selectedCourse && text(el.closest("label.course-group").querySelector("div")) === selectedCourse);
    const count = target.length === 1 && [...target[0].closest("label.course-group").children].map(el => /^(\d+)\s+sections?$/.exec(text(el))).find(Boolean);
    const unmounted = !groups.length && !sections.length && ![...pickers[0].querySelectorAll(".action-menu--toggle")].some(el => el.classList.contains("active") || el.getAttribute("aria-expanded") === "true");
    if (subset && unmounted) return {ok:false,error:"The exact named FAC section inventory must remain mounted for observation."};
    const requested = subset ? requestedSections.map(number => actual.filter(value => value.split("-")[1] === number)) : [actual];
    if (subset && requested.some(matches => matches.length !== 1)) return {ok:false,error:"A requested FAC section is missing or ambiguous across terms."};
    const wanted = requested.flat().sort();
    const completeCourse = wanted.length === actual.length;
    const chipValues = chips.map(text).sort();
    const validChips = subset && !completeCourse ? JSON.stringify(chipValues) === JSON.stringify(wanted) : chipValues.length === 1 && chipValues[0] === selectedCourse;
    if ((!unmounted && (groups.filter(el => el.value === selectedCourse).length !== 1 ||
        !count || Number(count[1]) !== actual.length ||
        new Set(groups.map(el => el.value)).size !== groups.length || groups.some(el => !/^[A-Z]+\d+$/.test(el.value)) ||
        new Set(sections.map(el => el.value)).size !== sections.length || sections.some(el => !/^([A-Z]+\d+)-\d{3}-\d+$/.test(el.value) || !groups.some(group => el.value.startsWith(group.value + "-"))) ||
        groups.some(el => el.value === selectedCourse && !completeCourse ? el.checked : el.indeterminate || el.checked !== (el.value === selectedCourse)) ||
        sections.some(el => el.indeterminate || el.checked !== wanted.includes(el.value)) ||
        JSON.stringify(wanted) !== JSON.stringify(expectedSections))) || !validChips)
      return {ok:false,error:"The FAC approved course or section selection changed."};
  }
  const index = (labels, pattern) => labels.findIndex(label => pattern.test(label));
  const tables = [...document.querySelectorAll("table,[role=table],[role=grid]")].filter(visible).map(table => {
    const labels = [...table.querySelectorAll("thead th,[role=columnheader]")].map(text);
    const name = index(labels, /^name$/i);
    return {table, name, course:index(labels,/^course(?:\s+(?:code|name|section|number))?$/i), title:index(labels,/^(?:assignment|assessment|activity|item)(?:\s+(?:name|title))?$/i)};
  }).filter(item => (item.course >= 0 || item.name >= 0) && item.title >= 0);
  if (tables.length !== 1 || document.querySelector('[aria-busy=true]')) return {ok:false,error:"Waiting for a readable FAC Needs Grading table with course and assignment columns."};
  const {table, course, name, title} = tables[0];
  const rows = [];
  for (const tr of table.querySelectorAll("tbody tr,[role=row]")) {
    if (!visible(tr)) continue;
    const cells = [...tr.querySelectorAll(":scope > td,:scope > [role=cell],:scope > [role=gridcell]")];
    if (!cells.length) continue;
    if (!cells[course >= 0 ? course : name] || !cells[title]) {
      if (/^(?:no (?:results|records|submissions|items)|nothing to grade)/i.test(text(tr))) continue;
      return {ok:false,error:"The FAC queue contains an incomplete row."};
    }
    const nativeFac = course < 0;
    const courseNodes = nativeFac ? [...tr.querySelectorAll("td.td-user.td-learner button.toggle-user .fwn")] : [cells[course]];
    if (courseNodes.length !== 1) return {ok:false,error:"The course section could not be verified for every FAC queue row."};
    const anchorRoot = nativeFac ? cells[title] : tr;
    const links = [...new Set([...anchorRoot.querySelectorAll("a[href]")].map(a=>a.href).filter(h=>{try {const u=new URL(h);return u.origin==="https://canvas.strayer.edu" && /^\/courses\/\d+\/gradebook\/speed_grader\/?$/.test(u.pathname);}catch{return false;}}))];
    const itemLinks = nativeFac ? [...cells[title].querySelectorAll("a[href]")].filter(a=>links.includes(a.href)) : [];
    const courseCode = text(courseNodes[0]);
    if (expectedSections && !expectedSections.includes(courseCode)) return {ok:false,error:"Waiting for FAC results scoped to the selected approved course sections."};
    let identity;
    if (includeLearnerIdentity) {
      const toggle = nativeFac ? courseNodes[0].closest("button.toggle-user") : null;
      const whole = toggle ? text(toggle) : name >= 0 ? text(cells[name]) : "";
      const learner = toggle ? whole.endsWith(courseCode) ? whole.slice(0,-courseCode.length).trim() : "" : whole;
      identity = learnerHash(learner);
    }
    rows.push({courseCode,title:itemLinks.length===1?text(itemLinks[0]):text(cells[title]),url:links.length===1?links[0]:null,...(includeLearnerIdentity ? {learnerHash:identity} : {})});
  }
  let scope = "course-column";
  let filters = "[]";
  let pagination;
  if (course < 0) {
    const pagers = [...document.querySelectorAll('label:has(select option[name="pagination"])')].filter(visible);
    const counters = [...document.querySelectorAll(".tableSortable--pagination-wrapper > span")]
      .filter(el => visible(el) && /\bresults?\b/i.test(text(el)));
    const number = value => Number(value.replace(/,/g, ""));
    const pagerInfo = pager => {
      const select = pager.querySelector("select");
      const options = [...select.options];
      const totalText = /^of\s+([\d,]+)$/i.exec(text(pager.querySelector("b")));
      const total = totalText && number(totalText[1]);
      if (total === null || total > 10000 || !options.length || options.length > 50) return null;
      const page = select.selectedIndex + 1;
      if (page < 1 || page > options.length) return null;
      if (total === 0) return rows.length === 0 && options.length === 1 ? {page, total, ranges:[]} : null;
      const ranges = [];
      let start = 1;
      for (const [i, option] of options.entries()) {
        const match = /^(\d[\d,]*)\s*[-\u2013]\s*(\d[\d,]*)$/.exec(text(option));
        if (!match || option.getAttribute("name") !== "pagination" || option.getAttribute("value") !== String(i + 1)) return null;
        const end = number(match[2]);
        if (number(match[1]) !== start || end < start || end > total) return null;
        ranges.push([start, end]);
        start = end + 1;
      }
      if (start !== total + 1 || ranges[page-1][1] - ranges[page-1][0] + 1 !== rows.length) return null;
      return {page,total,ranges};
    };
    const info = pagers.map(pagerInfo);
    if (info.length && (!info[0] || !info.every(item => JSON.stringify(item) === JSON.stringify(info[0]))))
      return {ok:false,error:"The FAC queue page ranges or row counts are incomplete."};
    const totalRows = info.length ? info[0].total : rows.length;
    if (totalRows > 10000) return {ok:false,error:"The FAC queue exceeds the supported observation size."};
    if (info[0]?.ranges.length > 1) pagination = info[0];
    const exactTotal = el => {
      const match = /^(0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)\s+results?$/i.exec(text(el));
      return match && number(match[1]) === totalRows;
    };
    if ((!pagers.length && !counters.length) || !counters.every(exactTotal))
      return {ok:false,error:"The FAC queue total could not be verified."};
    scope = pagers.length ? "pager" : "results";
    const controls = [...document.querySelectorAll('select,input[type="search"],input[type="text"],input[type="checkbox"],input[type="radio"],[role="combobox"]')]
      .filter(el => visible(el) && !el.closest("table,[role=table],[role=grid],.course-filter") && !el.querySelector('option[name="pagination"]'));
    filters = JSON.stringify(controls.map(el => [
      el.getAttribute("name") || el.getAttribute("aria-label") || el.id || el.tagName,
      el.type === "checkbox" || el.type === "radio" ? [el.value, el.checked] : el.tagName === "SELECT"
        ? [...el.selectedOptions].map(option => option.value || text(option)) : el.value ?? text(el)
    ]));
  }
  if (!rows.length && !/\b(?:no (?:results|records|submissions|items)|nothing to grade|0 (?:results|records|items))\b/i.test(text(table))) return {ok:false,error:"Waiting for the FAC queue to finish loading."};
  return {ok:true,value:{scope,filters,rows,...(expectedSections && {courseSections:expectedSections}),...(pagination && {pagination})}};
}

async function exactFacQueueTab(id, windowId) {
  const tab = await chrome.tabs.get(id);
  if (tab.windowId === windowId &&
      (strayerSignInUrl(tab.url) && (!tab.pendingUrl || strayerSignInUrl(tab.pendingUrl) || tab.pendingUrl === facQueueUrl) ||
       tab.url === facQueueUrl && strayerSignInUrl(tab.pendingUrl)))
    throw Object.assign(new Error("Sign in to Strayer in this queue's original FAC tab. Its queue and reservations are preserved; watching will resume after the original account and sections are verified."), { facSignInRequired:true });
  if (tab.windowId !== windowId || tab.url !== facQueueUrl || tab.pendingUrl && tab.pendingUrl !== facQueueUrl)
    throw new Error("The selected tab left the FAC Needs Grading queue.");
  return tab;
}

function strayerSignInUrl(raw) {
  try {
    const url = new URL(raw);
    return url.origin === "https://signon.strayer.edu" && url.pathname === "/as/authorization.oauth2" && !url.username && !url.password && !url.hash;
  } catch { return false; }
}
function safeFacSignInBoundary(worker) {
  return queueBacklog(worker) && worker.key === facQueueUrl && Number.isInteger(worker.tabId) && Number.isInteger(worker.windowId) &&
    !worker.inFlight && !worker.resumeToken && !worker.activeTabId && !worker.activeKey && !worker.queueCandidate &&
    !running.has(worker.tabId) && !runningAttempts.has(worker.key);
}
function legacyFacSignInBlock(worker) {
  return worker.state === "blocked" && worker.reason === "watch-evidence-unavailable" &&
    worker.status === "The selected tab left the FAC Needs Grading queue." && safeFacSignInBoundary(worker);
}
async function holdFacSignIn(worker,error) {
  if (!error.facSignInRequired || !safeFacSignInBoundary(worker) || pendingControl(worker)) return false;
  worker.state = "idle";
  worker.reason = "fac-sign-in-required";
  worker.facSignInRecovery = true;
  worker.status = error.message;
  await chrome.alarms.create(alarmName(worker), {periodInMinutes:1});
  if (pendingControl(worker)) await chrome.alarms.clear(alarmName(worker));
  return true;
}

async function dedicatedFacTabs(ownerId,appTabId) {
  if (typeof ownerId !== "string" || !ownerId.trim()) return [];
  await loadDedicatedWindows();
  const tabs = await listRead(() => chrome.tabs.query({url:facQueueUrl}), []);
  const matches=await Promise.all(tabs.map(async tab=>{
    if (tab.url !== facQueueUrl || tab.pendingUrl && tab.pendingUrl !== facQueueUrl) return null;
    const records = [...dedicatedWindows.values()].filter(record => record.ownerId === ownerId && record.windowId === tab.windowId &&
      record.institutionOrigin === canvasOrigin && record.bindingToken === workerBindingToken);
    if (records.length !== 1) return null;
    const record = records[0];
    const existing=workers.get(record.instanceId);
    const probe=await readWorkerOwner({...record,mode:"queue",appTabId:Number.isInteger(appTabId)?appTabId:existing?.appTabId},"workflowWindow");
    const committed=probe && probe.ownerId===record.ownerId && probe.workflowId===record.workflowId && probe.instanceId===record.instanceId &&
      probe.url===record.url && dedicatedCommitted(record,probe);
    return committed?{tab,item:{id:tab.id,key:facQueueUrl,title:"Strayer FAC Needs Grading"}}:null;
  }));
  return matches.filter(Boolean);
}

async function verifyFacQueueWindow(worker) {
  await loadDedicatedWindows();
  const record = dedicatedWindows.get(dedicatedKey(worker));
  if (!record || record.windowId !== worker.windowId || record.institutionId !== worker.institutionId ||
      record.dedicatedWindowSession !== worker.dedicatedWindowSession || record.bindingToken !== worker.bindingToken ||
      record.institutionOrigin !== canvasOrigin) throw new Error("The dedicated Strayer window assignment changed.");
  await exactFacQueueTab(worker.tabId, worker.windowId);
}

async function queueTop(tabId, url) {
  const frames = await chrome.webNavigation.getAllFrames({tabId});
  return frames.find(frame => frame.frameId === 0 && frame.url === url && frame.frameType === "outermost_frame" && frame.documentLifecycle === "active" && frame.documentId);
}

// Executed inside the pinned FAC document. Only the native paging select is changed.
function selectFacQueuePage(expected, page) {
  if (location.href !== expected || !Number.isInteger(page) || page < 1 || page > 50)
    return {ok:false,error:"The FAC pagination target changed."};
  const selects = [...document.querySelectorAll('label:has(select option[name="pagination"]) select')]
    .filter(el => el.getClientRects().length);
  if (!selects.length || !selects.every(select => [...select.options].filter(option =>
    option.getAttribute("name") === "pagination" && option.value === String(page)).length === 1))
    return {ok:false,error:"The requested FAC page is unavailable."};
  const select = selects[0];
  if (select.value !== String(page)) {
    select.value = String(page);
    select.dispatchEvent(new Event("change",{bubbles:true}));
  }
  return {ok:true,value:page};
}

async function collectFacQueuePages(first, readPage, selectPage, isCancelled) {
  if (!first.pagination) return first;
  const {total,ranges} = first.pagination;
  const plan = JSON.stringify(ranges);
  const pages = [];
  const seen = new Set();
  let restored = false;
  const read = async page => {
    if (isCancelled()) throw new Error("FAC observation was cancelled.");
    await selectPage(page);
    const view = await readPage(page);
    if (view.pagination?.page !== page || view.pagination.total !== total ||
        JSON.stringify(view.pagination.ranges) !== plan || view.scope !== first.scope || view.filters !== first.filters ||
        JSON.stringify(view.courseSections) !== JSON.stringify(first.courseSections))
      throw new Error("FAC pagination or filters changed while scanning the queue.");
    return view.rows;
  };
  // Scan each page twice. Matching totals alone cannot detect a reordered list.
  try {
    for (let page = 1; page <= ranges.length; page++) {
      const rows = page === 1 && first.pagination.page === 1 ? first.rows : await read(page);
      for (const row of rows) {
        const key = canonicalQueueAttempt(row.url);
        if (!key || seen.has(key)) throw new Error("FAC pages contain overlapping or unverifiable attempt links.");
        seen.add(key);
      }
      pages.push(rows);
    }
    for (let page = 1; page <= ranges.length; page++) {
      const rows = await read(page);
      if (JSON.stringify(rows) !== JSON.stringify(pages[page-1]))
        throw new Error("The FAC queue changed during the scan.");
    }
    if (seen.size !== total) throw new Error("The full FAC result set could not be verified.");
    if (JSON.stringify(await read(1)) !== JSON.stringify(pages[0])) throw new Error("FAC page one changed before the scan finished.");
    restored = true;
    return {scope:first.scope,filters:first.filters,rows:pages.flat(),...(first.courseSections && {courseSections:first.courseSections})};
  } finally {
    if (!restored) await selectPage(1);
  }
}

async function currentQueueRows(worker) {
  const previous = await queueTop(worker.tabId, facQueueUrl);
  if (!previous) throw Object.assign(new Error("Waiting for the signed-in FAC Needs Grading document to finish loading."),{retryableFacObservation:true});
  // Refresh the queue only, never a grading tab containing a draft.
  await chrome.tabs.reload(worker.tabId);
  const until = Date.now() + 25000;
  let reason = "The FAC queue did not return after refresh.";
  let frame;
  do {
    if (pendingControl(worker)) return null;
    await verifyFacQueueWindow(worker);
    frame = await queueTop(worker.tabId, facQueueUrl);
    if (frame && frame.documentId !== previous.documentId) {
      reason = "Waiting for automatic approved course selection and complete FAC results.";
      let first;
      let courseSections;
      try {
        const selection = await execute(worker.tabId, reconcileFacCourseFilter, [facQueueUrl,queueConfiguration(worker).courseCode,queueConfiguration(worker).sections || "all"], frame);
        if (selection.ready) {
          courseSections = selection.sections;
          first = await execute(worker.tabId, readFacQueue, [facQueueUrl,courseSections,queueConfiguration(worker).courseCode,queueConfiguration(worker).assignment === "all-assignments",queueConfiguration(worker).sections || "all"], frame);
          // A filter click can precede its network response. Require settled evidence.
          await new Promise(resolve => setTimeout(resolve,400));
          const settled = await execute(worker.tabId, readFacQueue, [facQueueUrl,courseSections,queueConfiguration(worker).courseCode,queueConfiguration(worker).assignment === "all-assignments",queueConfiguration(worker).sections || "all"], frame);
          if (JSON.stringify(first) !== JSON.stringify(settled)) first = null;
        }
      }
      catch (error) { first = null; reason = error.message; }
      if (first) {
        const selectPage = async page => {
          await verifyFacQueueWindow(worker);
          return execute(worker.tabId,selectFacQueuePage,[facQueueUrl,page],frame);
        };
        const readPage = async page => {
          let message = "The FAC page did not finish switching.";
          do {
            if (pendingControl(worker)) throw new Error("FAC observation was cancelled.");
            await verifyFacQueueWindow(worker);
            try {
              const view = await execute(worker.tabId,readFacQueue,[facQueueUrl,courseSections,queueConfiguration(worker).courseCode,queueConfiguration(worker).assignment === "all-assignments",queueConfiguration(worker).sections || "all"],frame);
              if (view.pagination?.page === page) return view;
            } catch (error) { message = error.message; }
            await new Promise(resolve => setTimeout(resolve,150));
          } while (Date.now() < until);
          throw new Error(message);
        };
        try { return await collectFacQueuePages(first, readPage, selectPage, () => pendingControl(worker) || Date.now() >= until); }
        catch (error) {
          if (pendingControl(worker)) return null;
          reason = error.message;
        }
      }
    }
    await new Promise(resolve => setTimeout(resolve, 400));
  } while (Date.now() < until);
  const error = new Error(reason);
  error.retryableFacObservation = true;
  throw error;
}

async function discoverQueueAttempt(worker) {
  if (worker.queueCandidate && worker.activeTabId) {
    const tab = await boundTab(worker.activeTabId, worker.activeKey);
    if (tab.windowId !== worker.windowId || !verifyQueueNativeTab(worker,tab)) throw new Error("The pending queue attempt changed.");
    return [tab];
  }
  if (worker.queueCandidate) throw new Error("Opening the pending attempt was interrupted. Review the dedicated window.");
  const observation = await currentQueueRows(worker);
  if (!observation || pendingControl(worker)) return [];
  const { rows, scope, filters, courseSections } = observation;
  if (!Array.isArray(courseSections) || !courseSections.length) throw new Error("The FAC approved course section scope was not verified.");
  // A different presentation or filter can reveal older submissions.
  const sameScope = worker.queueScope === scope && worker.queueFilters === filters && JSON.stringify(worker.queueCourseSections) === JSON.stringify(courseSections);
  const candidate = sameScope ? nextQueueAttempt(worker.queueBaseline, rows, queueConfiguration(worker)) : null;
  if (!candidate) {
    worker.queueBaseline = [...new Set([...(worker.queueBaseline || []), ...eligibleQueueUrls(rows, queueConfiguration(worker))])];
    worker.queueScope = scope;
    worker.queueFilters = filters;
    worker.queueCourseSections = courseSections;
    return [];
  }
  if (!await workerAuthorization(worker)) throw new Error("The queue instance assignment could not be verified.");
  await workerScope(worker);
  if (pendingControl(worker)) return [];
  worker.queueCandidate = candidate;
  const weeks = new Set(rows.filter(row => canonicalQueueAttempt(row.url) === candidate).map(row => quizQueueWeek(facAssignmentIdentity(row.title, row.url)?.title)));
  if (weeks.size !== 1 || ![...weeks][0]) throw new Error("The FAC assignment week is ambiguous.");
  const titles = new Set(rows.filter(row => canonicalQueueAttempt(row.url) === candidate).map(row => row.title));
  if (titles.size !== 1) throw new Error("The FAC assignment title is ambiguous.");
  worker.queueTitle = [...titles][0];
  worker.queueWeek = [...weeks][0];
  worker.approvedScope = approvedWatchScope(candidate);
  await saveWorkers();
  if (!await workerAuthorization(worker)) throw new Error("The account or instance assignment changed before opening the new attempt.");
  await workerScope(worker);
  if (pendingControl(worker)) return [];
  // Recheck the native selection and current results immediately before opening.
  const frame = await queueTop(worker.tabId,facQueueUrl);
  if (pendingControl(worker)) return [];
  try {
    let selection;
    const verificationUntil = Date.now() + 5000;
    do {
      if (pendingControl(worker)) { delete worker.queueCandidate; return []; }
      selection = await execute(worker.tabId,reconcileFacCourseFilter,[facQueueUrl,queueConfiguration(worker).courseCode,queueConfiguration(worker).sections || "all"],frame);
      if (selection.ready) break;
      await new Promise(resolve => setTimeout(resolve,150));
    } while (Date.now() < verificationUntil);
    if (!selection.ready || JSON.stringify(selection.sections) !== JSON.stringify(courseSections)) {
      delete worker.queueCandidate;
      delete worker.queueCourseSections;
      return [];
    }
    if (pendingControl(worker)) return [];
    const finalView = await execute(worker.tabId,readFacQueue,[facQueueUrl,courseSections,queueConfiguration(worker).courseCode,queueConfiguration(worker).assignment === "all-assignments",queueConfiguration(worker).sections || "all"],frame);
    if (finalView.scope !== scope || finalView.filters !== filters || (finalView.pagination && (finalView.pagination.page !== 1 || finalView.pagination.total !== rows.length)) ||
        JSON.stringify(finalView.rows) !== JSON.stringify(rows.slice(0,finalView.rows.length)))
      throw new Error("The FAC results changed before opening; observation will retry.");
  } catch (error) {
    delete worker.queueCandidate;
    error.retryableFacObservation = true;
    throw error;
  }
  if (pendingControl(worker)) { delete worker.queueCandidate; return []; }
  const tab = await openBacklogAttempt(worker, { url: candidate });
  if (!tab && pendingControl(worker)) { clearQueueTarget(worker); await saveWorkers(); }
  return tab ? [tab] : [];
}

async function readyQueueReport(worker, tab) {
  const until = Date.now() + 25000;
  let reason;
  do {
    if (pendingControl(worker)) return null;
    await workerScope(worker);
    const current=await boundTab(tab.id,worker.activeKey);
    if(current.pendingUrl||!verifyQueueNativeTab(worker,current))throw new Error("The native queue attempt changed while its report was mounting.");
    tab.url=current.url;
    try {
      const report=await readReport(tab, queueConfiguration(worker).courseCode, worker.queueWeek, worker.queueTitle);
      if(!verifyQueueNativeTab(worker,current,true))throw new Error("The native queue attempt changed before its report was attested.");
      return report;
    }
    catch (error) { reason = error; }
    await new Promise(resolve => setTimeout(resolve,400));
  } while (Date.now() < until);
  throw reason;
}

Object.assign(globalThis, { queueDiagnostics, adoptExistingQueueDelivery });
