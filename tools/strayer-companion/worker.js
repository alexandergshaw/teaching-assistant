const appOrigin = "https://teaching-assistant-pi.vercel.app";
const canvasOrigin = "https://canvas.strayer.edu";
const reportOrigin = "https://canvadocs.instructure.com";
const running = new Set();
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
  const url = new URL(raw);
  if (url.origin !== canvasOrigin || !/^\/courses\/\d+\/gradebook\/speed_grader\/?$/.test(url.pathname)) return null;
  const ids = ["assignment_id", "student_id", "anonymous_id", "facAttempt"].map(key => url.searchParams.get(key) || "");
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
  const guard = () => { if (location.href !== expectedUrl) fail("The selected page or attempt changed. Refresh the list."); };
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

function parseReport(raw) {
  const sources = typeof raw === "string" ? [raw] : [raw?.text, raw?.domText].filter(value => typeof value === "string");
  const parsed = [];
  for (const source of sources) {
    const text = source.normalize("NFKC").replace(/[\s\u200B]+/g, " ").trim();
    const cards = [...text.matchAll(/\bREPORT CARD\b/g)];
    // The name occupies the complete field between the report header and printed
    // course code. Do not guess from one PDF span or one rendered line.
    const names = [...text.matchAll(/\bREPORT CARD\s+(.+?)\s+(?:[A-Z]{2,}\s*\d{2,}[A-Z]?\s*:)/g)];
    const weeks = [...text.matchAll(/TOPIC\s+Week\s+(\d+)\s*-\s*Extra Credit Quiz\s+ASSESSMENT DATE/gi)];
    const counts = [...text.matchAll(/Score\s+Your Grade\s+Correct\s+Incorrect\s+Unattempted\s+\d+(?:\.\d+)?%\s+[A-F][+-]?\s+(\d+)\s+(\d+)\s+(\d+)\s+#?\s*LESSONS/gi)];
    if ([cards, names, weeks, counts].some(matches => matches.length > 1)) throw new Error("The report name, week and correct count are not uniquely readable. Continue manually.");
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
    throw error;
  }
  if (result.result.value === undefined || result.result.value === null) throw new Error("The injected action returned no verified result.");
  return result.result.value;
}
async function boundTab(id, key) {
  const tab = await chrome.tabs.get(id);
  const binding = (await chrome.storage.session.get("binding")).binding;
  if (!tab.url || !(attemptKey(tab.url) === key || (binding?.id === id && binding.key === key && binding.url === tab.url))) throw new Error("The selected page or attempt changed. Refresh the list.");
  return tab;
}
async function readReport(tab) {
  const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id });
  const top = frames.filter(frame => frame.frameId === 0 && frame.url === tab.url && frame.frameType === "outermost_frame" && frame.documentLifecycle === "active" && frame.documentId);
  if (top.length !== 1) throw new Error("The attempt document could not be verified.");
  const preview = await execute(tab.id, pageAction, [tab.url, "preview"], top[0]);
  if (!preview || !Number.isInteger(preview.frameIndex) || preview.frameIndex < 0 || ![canvasOrigin, reportOrigin].includes(new URL(preview.src).origin)) throw new Error("The report preview origin or frame is unsupported.");
  const candidates = frames.filter(frame => frame.parentFrameId === 0 && new URL(frame.url).origin === reportOrigin && frame.frameType === "sub_frame" && frame.documentLifecycle === "active" && frame.documentId);
  if (candidates.length !== 1) throw new Error("No unique direct report frame matches the preview.");
  const frame = candidates[0];
  const raw = await execute(tab.id, pageAction, [frame.url, "report", "", {frameIndex: preview.frameIndex}], frame);
  return { ...parseReport(raw), preview, frame, top: top[0] };
}
function reportFingerprint(report) {
  return JSON.stringify([report.name.toLowerCase(), report.week, report.correct, report.preview, report.frame.documentId, report.top.documentId]);
}
async function confirmReport(tab, report) {
  const current = await readReport(tab);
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
  const recipe = object(value, ["title", "steps"]);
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
  return {title, steps};
}
async function handle(message) {
  if (message?.action === "list") {
    const [tabs, stored] = await Promise.all([
      listRead(() => chrome.tabs.query({ url: canvasOrigin + "/courses/*/gradebook/speed_grader*" }), null),
      listRead(() => chrome.storage.session.get("binding"), {}),
    ]);
    if (!Array.isArray(tabs)) throw new Error("Open tabs could not be read. Refresh the list.");
    const binding = stored?.binding;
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
    if (binding && !listed.some(tab => tab.id === binding.id)) {
      const tab = await listRead(() => boundTab(binding.id, binding.key), null);
      if (tab) listed.push({ id: tab.id, key: binding.key, title: `${tab.title || "Bound page"} (tab ${tab.id})` });
    }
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
  running.add(message.id);
  try {
    const initial = await boundTab(message.id, message.key);
    const pendingKey = `pending:${message.id}`;
    const recipeJson = JSON.stringify(message.recipe);
    let startIndex = 0;
    let reportIdentity;
    if (message.resumeToken !== undefined) {
      const pending = (await chrome.storage.session.get(pendingKey))[pendingKey];
      if (!pending || pending.token !== message.resumeToken || pending.recipe !== recipeJson || pending.url !== initial.url || pending.key !== message.key || pending.id !== message.id || !Number.isInteger(pending.nextIndex) || pending.nextIndex < 1 || pending.nextIndex > recipe.steps.length || Date.now() - pending.createdAt > 3600000) throw new Error("The replay continuation is missing, expired or no longer matches this page and recipe.");
      startIndex = pending.nextIndex;
      reportIdentity = pending.reportIdentity;
      if (reportIdentity && (!attemptKey(initial.url) || reportFingerprint(await readReport(initial)) !== reportIdentity)) throw new Error("The displayed report changed during manual review. Replay stopped.");
    }
    await chrome.storage.session.remove(pendingKey);
    await chrome.tabs.update(initial.id, { active: true });
    let status = "Replay completed. Nothing was posted.";
    for (let index = startIndex; index < recipe.steps.length; index++) {
      const step = recipe.steps[index];
      const tab = await boundTab(message.id, message.key);
      if (tab.url !== initial.url) throw new Error("The page changed. Replay stopped.");
      if (step.kind === "manual") {
        const token = crypto.randomUUID();
        await chrome.storage.session.set({ [pendingKey]: { token, id: message.id, key: message.key, url: tab.url, recipe: recipeJson, nextIndex: index + 1, reportIdentity: reportIdentity || null, createdAt: Date.now() } });
        return { status: `Manual review required: ${step.target}. Replay stopped. Complete this step, then resume.`, resumeToken: token };
      }
      let report;
      if (attemptKey(tab.url)) {
        report = await readReport(tab);
        if (reportIdentity && reportFingerprint(report) !== reportIdentity) throw new Error("The displayed report changed. Replay stopped.");
        reportIdentity = reportFingerprint(report);
        await boundTab(message.id, message.key);
      } else if (["rubricFromReport", "generateFeedback"].includes(step.kind)) throw new Error("This action requires a Strayer SpeedGrader attempt.");
      let top;
      if (report) { await confirmReport(tab, report); top = report.top; }
      else {
        const tops = (await chrome.webNavigation.getAllFrames({tabId: tab.id})).filter(frame => frame.frameId === 0 && frame.url === tab.url && frame.frameType === "outermost_frame" && frame.documentLifecycle === "active" && frame.documentId);
        if (tops.length !== 1) throw new Error("The bound page document could not be verified.");
        top = tops[0];
      }
      const generationKey = `generation:${message.id}:${message.key}`;
      if (step.kind === "generateFeedback") {
        if ((await chrome.storage.session.get(generationKey))[generationKey]) { const error = new Error("Feedback generation was already dispatched for this attempt. Review it manually before another generation."); error.uncertain = true; throw error; }
        await chrome.storage.session.set({[generationKey]: {url: tab.url, createdAt: Date.now()}});
      }
      try { status = await execute(tab.id, pageAction, [tab.url, step.kind, step.target, report], top); }
      catch (error) {
        if (step.kind === "generateFeedback" && error.dispatched === false) await chrome.storage.session.remove(generationKey);
        else if (step.kind === "generateFeedback") error.uncertain = true;
        throw error;
      }
      if (step.kind === "generateFeedback") await chrome.storage.session.set({[generationKey]: {url:tab.url,createdAt:Date.now(),verified:true}});
      if (typeof status !== "string" || !status) throw new Error("The replay action returned no verified status.");
    }
    return { status };
  } finally { running.delete(message.id); }
}
chrome.action.onClicked.addListener(async tab => {
  try {
    if (!tab.id || !tab.url || new URL(tab.url).protocol !== "https:") return;
    await chrome.storage.session.set({ binding: { id: tab.id, url: tab.url, key: `bound:${crypto.randomUUID()}` } });
    await chrome.action.setBadgeText({ tabId: tab.id, text: "ON" });
  } catch { /* Restricted browser pages cannot be bound. */ }
});
chrome.runtime.onMessageExternal.addListener((message, sender, respond) => {
  if (sender.origin !== appOrigin || sender.frameId !== 0) return false;
  handle(message).then(respond, error => respond({ error: error.message, ...(error.uncertain ? {uncertain:true} : {}) }));
  return true;
});
