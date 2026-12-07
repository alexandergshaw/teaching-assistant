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
      .filter(el => visible(el) && !el.closest("table,[role=table],[role=grid]") && !el.querySelector('option[name="pagination"]'));
    filters = JSON.stringify(controls.map(el => [
      el.getAttribute("name") || el.getAttribute("aria-label") || el.id || el.tagName,
      el.type === "checkbox" || el.type === "radio" ? [el.value, el.checked] : el.tagName === "SELECT"
        ? [...el.selectedOptions].map(option => option.value || text(option)) : el.value ?? text(el)
    ]));
  }
  if (!rows.length && !/\b(?:no (?:results|records|submissions|items)|nothing to grade|0 (?:results|records|items))\b/i.test(text(table))) return {ok:false,error:"Waiting for the FAC queue to finish loading."};
  return {ok:true,value:{scope,filters,rows,...(pagination && {pagination})}};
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
        JSON.stringify(view.pagination.ranges) !== plan || view.scope !== first.scope || view.filters !== first.filters)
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
    return {scope:first.scope,filters:first.filters,rows:pages.flat()};
  } finally {
    if (!restored) await selectPage(1);
  }
}

async function currentQueueRows(worker) {
  const previous = await queueTop(worker.tabId, facQueueUrl);
  if (!previous) throw new Error("The signed-in FAC Needs Grading document is unavailable.");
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
      let first;
      try { first = await execute(worker.tabId, readFacQueue, [facQueueUrl], frame); }
      catch (error) { reason = error.message; }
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
              const view = await execute(worker.tabId,readFacQueue,[facQueueUrl],frame);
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
  throw new Error(reason);
}

async function discoverQueueAttempt(worker) {
  if (worker.queueCandidate && worker.activeTabId) {
    const tab = await boundTab(worker.activeTabId, worker.activeKey);
    if (tab.windowId !== worker.windowId || canonicalQueueAttempt(tab.url) !== worker.queueCandidate) throw new Error("The pending queue attempt changed.");
    return [tab];
  }
  if (worker.queueCandidate) throw new Error("Opening the pending attempt was interrupted. Review the dedicated window.");
  const observation = await currentQueueRows(worker);
  if (!observation || pendingControl(worker)) return [];
  const { rows, scope, filters } = observation;
  // A different presentation or filter can reveal older submissions.
  const sameScope = worker.queueScope === scope && worker.queueFilters === filters;
  const candidate = sameScope ? nextQueueAttempt(worker.queueBaseline, rows) : null;
  if (!candidate) {
    worker.queueBaseline = [...new Set([...(worker.queueBaseline || []), ...eligibleQueueUrls(rows)])];
    worker.queueScope = scope;
    worker.queueFilters = filters;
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
