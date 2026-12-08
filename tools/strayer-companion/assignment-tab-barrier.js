// A worker keeps every assignment reference until Chrome positively proves
// closure. This is separate from grading reservations: releasing a tab never
// clears a receipt, dispatch marker, draft or review outcome.
const assignmentOpenJobs = new Set();
function rememberQueueAssignmentTabs(worker) {
  worker.assignmentTabs ||= [];
  const remember = (id, url) => {
    if (!Number.isInteger(id) || id === worker.tabId) return;
    const existing=worker.assignmentTabs.find(value => value.id === id);
    if (existing) delete existing.source;
    else worker.assignmentTabs.push({id,url:url || null,closed:false});
  };
  for (const item of worker.queueItems || []) {
    remember(item.tabId,item.url);
    remember(item.automationTabOwner?.tabId,item.url);
  }
  remember(worker.activeTabId,worker.queueCandidate);
  remember(worker.reviewTabId,null);
}
async function queueTabClosed(id) {
  try { await chrome.tabs.get(id); return false; }
  catch (error) {
    if (error.message === `No tab with id: ${id}.` || error.message === `No tab with id: ${id}`) return true;
    throw error;
  }
}
async function closedUndispatchedAssignment(worker,item) {
  if (item.assignmentUnmutated!==true || !["pending","opening"].includes(item.state) || !Number.isInteger(item.tabId)) return false;
  const key=attemptKey(item.url);
  if (!key || watchAttempts[JSON.stringify([worker.ownerId,key])] || Object.entries(watchAttempts).some(([saved,marker])=>{
    if(marker.ownerId!==worker.ownerId)return false;
    try{return JSON.parse(saved)[0]===key;}catch{return false;}
  })) return false;
  const evidence=await listRead(async()=>({pending:(await chrome.storage.session.get(`pending:${item.tabId}`))[`pending:${item.tabId}`],
    generation:(await chrome.storage.session.get(`generation:${item.tabId}:${key}`))[`generation:${item.tabId}:${key}`]}),null);
  return !!evidence && !evidence.pending && !evidence.generation;
}
async function holdQueueAssignment(worker, uncertain = false, count = 1) {
  if (pendingControl(worker)) return false;
  worker.state = "idle";
  worker.reason = "waiting-assignment-closure";
  const unknownOpening=worker.assignmentOpening && !Number.isInteger(worker.assignmentOpening.returnedTabId);
  worker.status = unknownOpening
    ? "The earlier assignment opening returned no tab ID, so this worker cannot verify its closure. Preserve any edits in its original window, stop this worker, and use a new dedicated instance after reviewing that unresolved opening."
    : uncertain
    ? "An assignment opening or tab inspection has no confirmed outcome. Review this worker's original window and preserve any edits. New assignment tabs are held until that opening or tab is reconciled."
    : count > 1 ? `${count} assignment tabs are already open in this worker's window. Review and preserve their edits. Close resolved tabs to let this worker continue; no new assignment will open meanwhile.`
    : "One assignment is still open for this worker. Finish or close its preserved tab; the queue will continue after Chrome confirms it closed.";
  await chrome.alarms.create(alarmName(worker),{periodInMinutes:1});
  if (pendingControl(worker)) await chrome.alarms.clear(alarmName(worker));
  await saveWorkers();
  return false;
}
async function queueAssignmentBarrier(worker, observation, candidate) {
  if (!queueBacklog(worker)) return true;
  const identifiers=[worker.activeTabId,worker.reviewTabId,...(worker.queueItems || []).map(item=>item.tabId)]
    .filter(value=>value!==undefined && value!==null);
  if (identifiers.some(id=>!Number.isInteger(id) || id<0 || id===worker.tabId)) return holdQueueAssignment(worker,true);
  rememberQueueAssignmentTabs(worker);
  delete worker.assignmentAdoptUrl;
  let inventory;
  try {
    inventory = await listRead(() => chrome.tabs.query({}),null);
    if (!Array.isArray(inventory) || inventory.some(tab => !Number.isInteger(tab.id) || !Number.isInteger(tab.windowId)) ||
        new Set(inventory.map(tab => tab.id)).size !== inventory.length) return holdQueueAssignment(worker,true);
    for (const ref of worker.assignmentTabs) if (!ref.closed && await queueTabClosed(ref.id)) {
      ref.closed = true;
      for (const item of worker.queueItems || []) if (item.tabId===ref.id && await closedUndispatchedAssignment(worker,item)) {
        item.state="needsReview";
        item.reason="The unfinished assignment tab closed. Its dispatch history was preserved without automatic repeat.";
      }
    }
  } catch { return holdQueueAssignment(worker,true); }
  if (pendingControl(worker)) return false;
  const activeClosed = worker.assignmentTabs.some(ref => ref.id === worker.activeTabId && ref.closed);
  const active=inventory.find(tab=>tab.id===worker.activeTabId);
  if (active && (active.windowId!==worker.windowId || nativeQueueAttempt(active.url)?.canonical!==worker.queueCandidate ||
      attemptKey(worker.queueCandidate)!==worker.activeKey))
    throw new Error("The active assignment pointer no longer matches its original window or verified attempt. Its work was preserved.");
  if (activeClosed && !worker.inFlight && !running.has(worker.activeTabId) && !runningAttempts.has(worker.activeKey)) {
    if (!await clearTerminalQueueTarget(worker)) throw new Error("The closed attempt has no verified safe terminal boundary. Its exact pointer, draft and reservation were preserved for review.");
  }
  if (worker.reviewOpening && Number.isInteger(worker.reviewTabId)) delete worker.reviewOpening;
  if (worker.reviewOpening && !worker.assignmentOpening) worker.assignmentOpening = {url:null,beforeIds:null};
  if (worker.assignmentOpening && !assignmentOpenJobs.has(worker.instanceId)) {
    const opening = worker.assignmentOpening;
    // Neither an empty inventory nor a new tab at the intended URL proves
    // which create operation completed. Only its actual returned tab ID can
    // release an ambiguous opening after positive closure of that exact ID.
    const returned=Number.isInteger(opening.returnedTabId) && opening.returnedTabId!==worker.tabId ? opening.returnedTabId : null;
    if (returned!==null && !worker.assignmentTabs.some(ref=>ref.id===returned)) worker.assignmentTabs.push({id:returned,url:opening.url,closed:false});
    let closed=false;
    try {if(returned!==null) closed=await queueTabClosed(returned);} catch {return holdQueueAssignment(worker,true);}
    if (closed) {
      worker.assignmentTabs.find(ref=>ref.id===returned).closed=true;
      delete worker.assignmentOpening; delete worker.reviewOpening;
    }
    if (worker.assignmentOpening) return holdQueueAssignment(worker,true);
  }
  const held = worker.assignmentTabs.filter(ref => !ref.closed);
  const resuming = worker.resumeToken && Number.isInteger(worker.activeTabId) && held.length === 1 && held[0].id === worker.activeTabId;
  const loneInventory = held.length===1 && held[0].source==="inventory" && !worker.activeTabId && !worker.resumeToken;
  if (held.length && !resuming && !loneInventory) {
    const here=held.filter(ref => inventory.some(tab => tab.id===ref.id && tab.windowId===worker.windowId)).length;
    return holdQueueAssignment(worker,here!==held.length,here);
  }
  if (observation || candidate) {
    const rows = observation ? observation.rows.filter(row => eligibleQueueRow(row,queueConfiguration(worker))) : worker.queueItems || [];
    const urls = new Set(rows.map(row => canonicalQueueAttempt(row.url)).filter(Boolean));
    const courses = new Set([...(worker.assignmentCourseIds || []),...urls].map(value => {
      try {return new URL(value).pathname.match(/^\/courses\/([1-9][0-9]*)\//)?.[1] || value;} catch {return value;}
    }).filter(value => /^[1-9][0-9]*$/.test(value)));
    worker.assignmentCourseIds = [...courses];
    const external = inventory.filter(tab => tab.windowId === worker.windowId && tab.id !== worker.tabId && !held.some(ref => ref.id === tab.id)).map(tab => {
      const committed = nativeQueueAttempt(tab.url)?.canonical, pending = nativeQueueAttempt(tab.pendingUrl)?.canonical;
      const url = committed || pending;
      const course = url && new URL(url).pathname.match(/^\/courses\/([1-9][0-9]*)\//)?.[1];
      return url && (urls.has(url) || courses.has(course)) ? {tab,url,conflicting:!!tab.pendingUrl && pending !== committed} : null;
    }).filter(Boolean);
    const possible=external.slice();
    if (loneInventory) {
      const tab=inventory.find(tab=>tab.id===held[0].id && tab.windowId===worker.windowId);
      const url=tab && nativeQueueAttempt(tab.url)?.canonical;
      if (!url || url!==held[0].url || tab.pendingUrl) return holdQueueAssignment(worker,true);
      possible.push({tab,url,conflicting:false});
    }
    const adoptable = (!held.length || loneInventory) && possible.length === 1 && !possible[0].conflicting && urls.has(possible[0].url) &&
      (worker.queueItems || []).some(item => item.state === "pending" && item.url === possible[0].url && !Number.isInteger(item.tabId));
    if (adoptable && candidate) worker.assignmentAdoptUrl = possible[0].url;
    else if (possible.length) {
      for (const {tab,url} of external) if (!worker.assignmentTabs.some(ref => ref.id===tab.id)) worker.assignmentTabs.push({id:tab.id,url,closed:false,source:"inventory"});
      return holdQueueAssignment(worker,false,possible.length+(resuming?held.length:0));
    }
  }
  await saveWorkers();
  return true;
}
Object.assign(globalThis,{queueAssignmentBarrier,queueTabClosed,rememberQueueAssignmentTabs});
