// A FAC observation contains only the queue's course, assignment and attempt link.
const facQueueUrl = "https://fac.strayer.edu/grading/needs-grading";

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

function quizQueueWeek(title) {
  const match = /^Week\s+([1-9]\d?)\s*[-\u2013\u2014:]\s*Submit Extra Credit Quiz Results$/i.exec(String(title).trim());
  return match ? Number(match[1]) : null;
}

function eligibleQueueUrls(rows) {
  if (!Array.isArray(rows) || rows.length > 10000) throw new Error("The queue could not be verified.");
  const urls = [];
  for (const row of rows) {
    if (typeof row.courseCode !== "string" || !/^CIS\s*376(?:$|[\s:-]|\d{3}[A-Z]{2})/i.test(row.courseCode.trim())) continue;
    if (!quizQueueWeek(row.title)) continue;
    const url = canonicalQueueAttempt(row.url);
    if (!url) throw new Error("A matching CIS376 quiz is missing a direct, verifiable Strayer SpeedGrader attempt link.");
    urls.push(url);
  }
  return [...new Set(urls)];
}

function nextQueueAttempt(previous, rows) {
  const urls = eligibleQueueUrls(rows);
  if (!Array.isArray(previous)) return null;
  const seen = new Set(previous);
  return urls.find(url => !seen.has(url)) || null;
}

// Executed in the exact FAC document. Extract only data from an identifiable queue table.
function readFacQueue(expected) {
  if (location.href !== expected) return {ok:false, error:"The FAC queue changed or requires sign-in."};
  const text = el => (el?.innerText || el?.textContent || "").replace(/\s+/g, " ").trim();
  const visible = el => !!el?.getClientRects().length;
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
    rows.push({courseCode:text(courseNodes[0]),title:itemLinks.length===1?text(itemLinks[0]):text(cells[title]),url:links.length===1?links[0]:null});
  }
  if (course < 0) {
    const pagers = [...document.querySelectorAll('label:has(select option[name="pagination"])')].filter(visible);
    const complete = pager => {
      const selected = pager.querySelector("select")?.selectedOptions?.[0];
      const total = /^of\s+([\d,]+)$/i.exec(text(pager.querySelector("b")));
      const range = /^(\d[\d,]*)\s*[-\u2013]\s*(\d[\d,]*)$/.exec(text(selected));
      const count = value => Number(value.replace(/,/g, ""));
      return total && count(total[1]) === rows.length &&
        (rows.length === 0 || range && count(range[1]) === 1 && count(range[2]) === rows.length);
    };
    if (!pagers.length || !pagers.every(complete)) return {ok:false,error:"The FAC queue must show every result on one page before observing new submissions."};
  }
  if (!rows.length && course >= 0 && !/\b(?:no (?:results|records|submissions|items)|nothing to grade|0 (?:results|records|items))\b/i.test(text(table))) return {ok:false,error:"Waiting for the FAC queue to finish loading."};
  return {ok:true,value:rows};
}

async function exactFacQueueTab(id, windowId) {
  const tab = await chrome.tabs.get(id);
  if (tab.windowId !== windowId || tab.url !== facQueueUrl || tab.pendingUrl && tab.pendingUrl !== facQueueUrl)
    throw new Error("The selected tab left the FAC Needs Grading queue.");
  return tab;
}

async function dedicatedFacTabs(ownerId) {
  if (typeof ownerId !== "string" || !ownerId.trim()) return [];
  await loadDedicatedWindows();
  const matches = [];
  const tabs = await listRead(() => chrome.tabs.query({url:facQueueUrl}), []);
  for (const tab of tabs) {
    if (tab.url !== facQueueUrl || tab.pendingUrl && tab.pendingUrl !== facQueueUrl) continue;
    const records = [...dedicatedWindows.values()].filter(record => record.ownerId === ownerId && record.windowId === tab.windowId &&
      record.institutionOrigin === canvasOrigin && record.bindingToken === workerBindingToken);
    if (records.length !== 1) continue;
    const record = records[0];
    const committed = await listRead(async () => dedicatedCommitted(record, await dedicatedProbe(record)), false);
    if (committed) matches.push({tab,item:{id:tab.id,key:facQueueUrl,title:"Strayer FAC Needs Grading"}});
  }
  return matches;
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

async function currentQueueRows(worker) {
  const previous = await queueTop(worker.tabId, facQueueUrl);
  if (!previous) throw new Error("The signed-in FAC Needs Grading document is unavailable.");
  // Refresh the queue only, never a grading tab containing a draft.
  if (worker.queueBaseline) await chrome.tabs.reload(worker.tabId);
  const until = Date.now() + 25000;
  let reason = "The FAC queue did not return after refresh.";
  do {
    if (pendingControl(worker)) return null;
    await verifyFacQueueWindow(worker);
    const frame = await queueTop(worker.tabId, facQueueUrl);
    if (frame && (!worker.queueBaseline || frame.documentId !== previous.documentId)) {
      try { return await execute(worker.tabId, readFacQueue, [facQueueUrl], frame); }
      catch (error) { reason = error.message; }
    }
    await new Promise(resolve => setTimeout(resolve, 400));
  } while (Date.now() < until);
  throw new Error(reason);
}

async function discoverQueueAttempt(worker) {
  if (worker.queueCandidate && worker.activeTabId) {
    const tab = await boundTab(worker.activeTabId, worker.activeKey);
    if (tab.windowId !== worker.windowId || canonicalQueueAttempt(tab.url) !== worker.queueCandidate) throw new Error("The pending queue attempt changed.");
    return [tab];
  }
  if (worker.queueCandidate) throw new Error("Opening the pending attempt was interrupted. Review the dedicated window.");
  const rows = await currentQueueRows(worker);
  if (!rows || pendingControl(worker)) return [];
  const candidate = nextQueueAttempt(worker.queueBaseline, rows);
  if (!candidate) {
    worker.queueBaseline = [...new Set([...(worker.queueBaseline || []), ...eligibleQueueUrls(rows)])];
    return [];
  }
  if (!await workerAuthorization(worker)) throw new Error("The queue instance assignment could not be verified.");
  await workerScope(worker);
  if (pendingControl(worker)) return [];
  worker.queueCandidate = candidate;
  const weeks = new Set(rows.filter(row => canonicalQueueAttempt(row.url) === candidate).map(row => quizQueueWeek(row.title)));
  if (weeks.size !== 1 || ![...weeks][0]) throw new Error("The FAC assignment week is ambiguous.");
  worker.queueWeek = [...weeks][0];
  worker.approvedScope = approvedWatchScope(candidate);
  await saveWorkers();
  if (!await workerAuthorization(worker)) throw new Error("The account or instance assignment changed before opening the new attempt.");
  await workerScope(worker);
  if (pendingControl(worker)) return [];
  const created = await chrome.tabs.create({windowId:worker.windowId,url:candidate,active:true});
  if (created.windowId !== worker.windowId || !Number.isInteger(created.id)) throw new Error("The new attempt failed to open in the assigned window.");
  worker.activeTabId = created.id;
  worker.activeKey = attemptKey(candidate);
  await saveWorkers();
  const until = Date.now() + 25000;
  do {
    if (pendingControl(worker)) return [];
    const tab = await chrome.tabs.get(created.id);
    if (tab.windowId !== worker.windowId || tab.pendingUrl && canonicalQueueAttempt(tab.pendingUrl) !== candidate) throw new Error("The opened attempt moved or redirected.");
    if (tab.status === "complete") {
      if (canonicalQueueAttempt(tab.url) !== candidate) throw new Error("The opened attempt does not match its approved queue link.");
      return [tab];
    }
    await new Promise(resolve => setTimeout(resolve,400));
  } while (Date.now() < until);
  throw new Error("The new attempt did not finish opening.");
}

async function readyQueueReport(worker, tab) {
  const until = Date.now() + 25000;
  let reason;
  do {
    if (pendingControl(worker)) return null;
    await workerScope(worker);
    try { return await readReport(tab, "CIS376", worker.queueWeek); }
    catch (error) { reason = error; }
    await new Promise(resolve => setTimeout(resolve,400));
  } while (Date.now() < until);
  throw reason;
}
