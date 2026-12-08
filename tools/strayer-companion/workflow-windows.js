// Dedicated bookmark windows are separate from grading and never start a runner.
const dedicatedWindows = new Map();
const dedicatedJobs = new Set();
const dedicatedPreviewJobs = new Map();
const dedicatedPreparationWaiters = new Set();
let dedicatedLoaded;
let lastDedicatedCapture = -Infinity;
const dedicatedKey = value => JSON.stringify([value.ownerId, value.workflowId, value.instanceId]);
const dedicatedSnapshot = value => ({ ...value });
async function saveDedicatedWindows() {
  await chrome.storage.session.set({ dedicatedWorkflowWindows: [...dedicatedWindows.values()] });
}
async function loadDedicatedWindows() {
  await loadWorkers();
  if (!dedicatedLoaded) dedicatedLoaded = (async () => {
    const saved = (await chrome.storage.session.get("dedicatedWorkflowWindows")).dedicatedWorkflowWindows || [];
    for (const value of saved) dedicatedWindows.set(dedicatedKey(value), value);
  })();
  return dedicatedLoaded;
}
function dedicatedUrl(raw) {
  if (typeof raw !== "string" || raw.length > 4096 || /[\u0000-\u001f\u007f\\]/.test(raw)) throw new Error("Use a saved HTTP or HTTPS workflow URL.");
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.href !== raw) throw new Error("Use the current canonical saved workflow URL.");
  return url.href;
}
async function dedicatedProbe(message) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const query = new URLSearchParams({ probe: "workflowWindow", workflowId: message.workflowId, instanceId: message.instanceId });
    const response = await fetch(appOrigin + "/api/recorded-grading-workflows?" + query, { credentials: "include", cache: "no-store", redirect: "error", signal: controller.signal });
    const value = response.ok ? await response.json() : null;
    if (!value || value.ownerId !== message.ownerId || value.workflowId !== message.workflowId || value.instanceId !== message.instanceId || value.url !== message.url) throw new Error("Sign in to the original account and refresh this instance's current saved URL and assignment.");
    return value;
  } finally { clearTimeout(timeout); }
}
function dedicatedCommitted(record, probe) {
  return (probe.institutionRevision || 0) === (record.institutionRevision || 0) && probe.institutionId === record.institutionId && probe.institutionOrigin === record.institutionOrigin && probe.windowId === record.windowId && probe.dedicatedWindowSession === record.dedicatedWindowSession;
}
function dedicatedUnclaimed(record, probe) {
  return (probe.institutionRevision || 0) === (record.institutionRevision || 0) && probe.institutionId === record.institutionId && probe.institutionOrigin === record.institutionOrigin && record.provisional && probe.windowId === record.previousWindowId && (probe.dedicatedWindowSession || null) === record.previousDedicatedWindowSession && !probe.bindingToken;
}
async function dedicatedTab(record, active = false) {
  const tab = await chrome.tabs.get(record.tabId);
  const window = await chrome.windows.get(record.windowId);
  if (window.type !== "normal" || tab.windowId !== record.windowId) throw new Error("The dedicated tab moved or its normal window is no longer available.");
  if (tab.pendingUrl || tab.status === "loading") throw new Error("The intended page is navigating. Wait for it to finish before refreshing its thumbnail.");
  if (!tab.url) return { tab, metadataUnavailable: true };
  if (new URL(tab.url).origin !== new URL(record.url).origin) throw new Error("The dedicated tab left the approved origin. Its unrelated page will not be captured.");
  if (Number.isInteger(tab.splitViewId) && tab.splitViewId >= 0) throw new Error("Thumbnails are unavailable in Chrome split view. Return this page to a single tab first.");
  if (active) {
    const selected = await chrome.tabs.query({ windowId: record.windowId, active: true });
    if (selected.length !== 1 || selected[0].id !== record.tabId) throw new Error("Another tab is active in this window. Focus the intended workflow tab before refreshing its thumbnail.");
    const frames = await chrome.webNavigation.getAllFrames({ tabId: record.tabId });
    const tops = (frames || []).filter(frame => frame.frameId === 0 && frame.documentLifecycle === "active" && frame.documentId);
    if (tops.length !== 1) throw new Error("The current page document is not ready for a verified thumbnail.");
    return { tab, metadataUnavailable: false, documentId: tops[0].documentId };
  }
  return { tab, metadataUnavailable: false };
}
async function dedicatedWindowClosed(windowId) {
  try { await chrome.windows.get(windowId); return false; }
  catch (error) {
    if (error.message === `No window with id: ${windowId}.` || error.message === `No window with id: ${windowId}`) return true;
    throw error;
  }
}
function dedicatedPermission(record) {
  return { ...dedicatedSnapshot(record), state: "permission-required", consentRequired: true,
    status: "For the least access, click the companion toolbar in this workflow window, then refresh. Automatic thumbnails optionally require Chrome's all-sites permission; opening and focusing do not require it." };
}
async function dedicatedThumbnail(dataUrl) {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) throw new Error("Chrome returned no verified image.");
  const bytes = Uint8Array.from(atob(match[2]), character => character.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: match[1] }));
  try {
    if (!bitmap.width || !bitmap.height) throw new Error("The captured page has no dimensions.");
    const scale = Math.min(1, 360 / bitmap.width, 225 / bitmap.height);
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Thumbnail conversion is unavailable.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.65 });
    if (blob.type !== "image/webp" || blob.size > 200000) throw new Error("Thumbnail conversion could not be verified.");
    const output = new Uint8Array(await blob.arrayBuffer());
    let encoded = "";
    for (const byte of output) encoded += String.fromCharCode(byte);
    return "data:image/webp;base64," + btoa(encoded);
  } finally { bitmap.close(); }
}
async function dedicatedCapture(record, message) {
  if (record.provisional) return { ...dedicatedSnapshot(record), state: "opened", status: "Window opened. Save this row's dedicated window assignment before requesting a thumbnail." };
  const revision = record.revision || 0;
  const before = await dedicatedTab(record, true);
  if (!dedicatedCommitted(record, await dedicatedProbe(message))) throw new Error("The instance assignment changed before capture.");
  if (before.metadataUnavailable) return dedicatedPermission(record);
  if (Date.now() - lastDedicatedCapture < 700) return { ...dedicatedSnapshot(record), state: "ready", status: "Wait briefly before refreshing another thumbnail." };
  lastDedicatedCapture = Date.now();
  let raw;
  try { raw = await chrome.tabs.captureVisibleTab(record.windowId, { format: "jpeg", quality: 65 }); }
  catch { return dedicatedPermission(record); }
  const preview = await dedicatedThumbnail(raw);
  const probe = await dedicatedProbe(message);
  if (!dedicatedCommitted(record, probe)) throw new Error("This instance's dedicated window assignment changed. The thumbnail was discarded.");
  const after = await dedicatedTab(record, true);
  if (after.metadataUnavailable || after.tab.url !== before.tab.url || after.documentId !== before.documentId || record.revision !== revision) throw new Error("The visible page changed while capturing. The thumbnail was discarded.");
  return { ...dedicatedSnapshot(record), state: "ready", status: "Current thumbnail of the assigned workflow tab. Opening this window never runs grading.", preview };
}
async function workflowWindowAction(message) {
  await loadDedicatedWindows();
  if (typeof message.ownerId !== "string" || !message.ownerId.trim()) throw new Error("Sign in before opening workflow windows.");
  if (message.action === "workflowWindowStatus") {
    const windows = [];
    for (const record of dedicatedWindows.values()) {
      if (record.ownerId !== message.ownerId || (message.instanceIds && !message.instanceIds.includes(record.instanceId))) continue;
      let probe;
      try { probe = await dedicatedProbe({ ...record, url: record.url }); }
      catch { continue; }
      if (!dedicatedCommitted(record, probe) && !dedicatedUnclaimed(record, probe)) continue;
      let snapshot;
      try {
        const state = await dedicatedTab(record);
        snapshot = state.metadataUnavailable ? dedicatedPermission(record) : { ...dedicatedSnapshot(record), state: "ready", status: "Dedicated window available. No workflow is started by opening it." };
      } catch (error) {
        const closed = await dedicatedWindowClosed(record.windowId).catch(() => false);
        snapshot = { ...dedicatedSnapshot(record), state: closed ? "closed" : "blocked", status: error.message };
      }
      // Chrome inspection yields; do not disclose stored metadata if the owner
      // or institution changed before the status response is assembled.
      try { probe = await dedicatedProbe({ ...record, url: record.url }); }
      catch { continue; }
      if (dedicatedCommitted(record, probe) || dedicatedUnclaimed(record, probe)) windows.push(snapshot);
    }
    return { windows, bindingToken: workerBindingToken, version: "1.3.0" };
  }
  if (message.bindingToken !== workerBindingToken) throw new Error("The Chrome session changed. Refresh its windows before continuing.");
  if (typeof message.workflowId !== "string" || typeof message.instanceId !== "string" || !message.workflowId || !message.instanceId) throw new Error("Choose the saved workflow instance explicitly.");
  dedicatedUrl(message.url);
  const key = dedicatedKey(message);
  if (dedicatedPreparationWaiters.has(key)) throw new Error("This instance's queue is being prepared. Wait for Start to finish.");
  if (message.action === "workflowWindowOpen" && dedicatedPreviewJobs.has(key)) {
    let timer;
    try {
      await Promise.race([dedicatedPreviewJobs.get(key), new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("The current window preview is still updating. Retry after it finishes.")), 4000);
      })]);
    } finally { clearTimeout(timer); }
  }
  // An Open queued before Start must not overtake Start after the shared
  // preview finishes. It has created or claimed no window at this point.
  if (dedicatedPreparationWaiters.has(key)) throw new Error("This instance's queue is being prepared. Wait for Start to finish.");
  if (dedicatedJobs.has(key)) throw new Error("This instance's Chrome window is being updated. Wait and retry.");
  dedicatedJobs.add(key);
  let finishPreview;
  dedicatedPreviewJobs.set(key, new Promise(resolve => { finishPreview = resolve; }));
  try {
    const probe = await dedicatedProbe(message);
    let record = dedicatedWindows.get(key);
    if (record && record.bindingToken !== workerBindingToken && !(message.action === "workflowWindowOpen" &&
      !probe.bindingToken && dedicatedCommitted(record, probe) && await dedicatedWindowClosed(record.windowId))) {
      throw new Error("This dedicated window belongs to an earlier Chrome session. Create a new instance.");
    }
    if (message.action === "workflowWindowRelease") {
      if (!record?.provisional || !dedicatedUnclaimed(record, probe)) throw new Error("Only an unclaimed window created by this request can be released.");
      const target = await dedicatedTab(record);
      const window = await chrome.windows.get(record.windowId, { populate: true });
      if (target.metadataUnavailable || target.tab.url !== record.url || record.usedOrNavigated || window.tabs?.length !== 1 || window.tabs[0].id !== record.tabId) throw new Error("This window changed or contains other browsing. It will stay open.");
      await chrome.windows.remove(record.windowId);
      dedicatedWindows.delete(key);
      await saveDedicatedWindows();
      return { window: { ...record, state: "closed", status: "The unchanged unclaimed window was closed. No workflow ran." } };
    }
    const detached = record && !record.provisional && probe.windowId === null && !probe.dedicatedWindowSession && !probe.bindingToken;
    const institutionChanged = record && ((record.institutionRevision || 0) !== (probe.institutionRevision || 0) || record.institutionId !== probe.institutionId || record.institutionOrigin !== probe.institutionOrigin);
    if (message.action === "workflowWindowOpen" && (!record || detached || institutionChanged || record.url !== message.url || await dedicatedWindowClosed(record.windowId))) {
      let previousWindowClosed = false;
      if (probe.bindingToken) throw new Error("This instance already has a grading window binding. Preserve it and add a new instance for a dedicated window.");
      if (probe.windowId !== null) {
        // Browser/extension restarts can lose session storage. The authenticated
        // saved dedicated marker still identifies the previous assignment; only
        // Chrome's positive missing-window result permits its CAS replacement.
        if (!probe.dedicatedWindowSession || (record && (probe.windowId !== record.windowId || probe.dedicatedWindowSession !== record.dedicatedWindowSession))) throw new Error("This instance has a manually selected or foreign window. Preserve it and add a new instance.");
        previousWindowClosed = await dedicatedWindowClosed(probe.windowId);
        if (!previousWindowClosed) throw new Error("The previous dedicated window is still open. Close it before explicitly reopening a changed URL.");
      }
      const execution = workers.get(message.instanceId);
      if (execution && (liveWorkerStates.has(execution.state) || ["paused", "manual"].includes(execution.state))) throw new Error("Stop and reconcile this instance's execution before opening another window.");
      const created = await chrome.windows.create({ url: message.url, type: "normal", focused: true });
      const tab = created.tabs?.[0];
      if (!Number.isInteger(created.id) || !Number.isInteger(tab?.id) || created.type !== "normal") throw new Error("Chrome did not return the new normal window. No workflow was run.");
      record = { ownerId: message.ownerId, workflowId: message.workflowId, instanceId: message.instanceId, url: message.url,
        institutionId: probe.institutionId, institutionOrigin: probe.institutionOrigin, institutionRevision: probe.institutionRevision || 0,
        windowId: created.id, tabId: tab.id, bindingToken: workerBindingToken, dedicatedWindowSession: crypto.randomUUID(),
        provisional: true, previousWindowId: probe.windowId, previousDedicatedWindowSession: probe.dedicatedWindowSession || null, previousWindowClosed, revision: 0,
        state: "opened", status: "Normal Chrome window opened. Confirm its row assignment; no workflow was run." };
      dedicatedWindows.set(key, record);
      await saveDedicatedWindows();
      // Recheck owner/URL/old assignment after Chrome's asynchronous creation.
      const after = await dedicatedProbe(message);
      if (!dedicatedUnclaimed(record, after)) throw new Error("The account or assignment changed while opening. The unclaimed window stays open without capture or execution.");
      return { window: dedicatedSnapshot(record) };
    }
    if (!record || record.url !== message.url) throw new Error("Open this instance's current saved URL in a dedicated window first.");
    if (!dedicatedCommitted(record, probe) && !dedicatedUnclaimed(record, probe)) throw new Error("The instance's dedicated window assignment changed.");
    if (dedicatedCommitted(record, probe) && record.provisional) { record.provisional = false; await saveDedicatedWindows(); }
    if (message.action === "workflowWindowConsent") {
      await chrome.tabs.create({ url: chrome.runtime.getURL("preview-permission.html"), active: true });
      return { window: { ...dedicatedPermission(record), status: "Chrome consent page opened. Choose a toolbar click for one tab or explicitly grant optional automatic thumbnails, then return and refresh." } };
    }
    if (["workflowWindowOpen", "workflowWindowFocus"].includes(message.action)) {
      const target = await dedicatedTab(record);
      const current = await dedicatedProbe(message);
      if (!dedicatedCommitted(record, current) && !dedicatedUnclaimed(record, current)) throw new Error("The instance assignment changed before focus.");
      if (target.metadataUnavailable) return { window: dedicatedPermission(record) };
      await chrome.tabs.update(record.tabId, { active: true });
      await chrome.windows.update(record.windowId, { focused: true });
      await dedicatedProbe(message);
      return { window: await dedicatedCapture(record, message) };
    }
    if (message.action === "workflowWindowCapture") return { window: await dedicatedCapture(record, message) };
    throw new Error("Unsupported dedicated-window action.");
  } finally { dedicatedJobs.delete(key); dedicatedPreviewJobs.delete(key); finishPreview(); }
}
function invalidateDedicatedWindow(tabId, windowId) {
  for (const record of dedicatedWindows.values()) if (record.tabId === tabId || record.windowId === windowId) record.revision = (record.revision || 0) + 1;
}
chrome.tabs.onActivated?.addListener(info => {
  for (const record of dedicatedWindows.values()) if (record.windowId === info.windowId && record.tabId !== info.tabId) record.usedOrNavigated = true;
  invalidateDedicatedWindow(null, info.windowId);
});
chrome.tabs.onUpdated?.addListener((id, change) => {
  for (const record of dedicatedWindows.values()) if (record.tabId === id && change.url && change.url !== record.url) record.usedOrNavigated = true;
  if (Object.keys(change).length) invalidateDedicatedWindow(id);
});
chrome.tabs.onDetached?.addListener(id => invalidateDedicatedWindow(id));
chrome.tabs.onRemoved?.addListener(id => invalidateDedicatedWindow(id));
