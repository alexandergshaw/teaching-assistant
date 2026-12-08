import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import JSZip from 'jszip';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { parseRecordingRecipe } from '../src/lib/recording-workflow.ts';
import { createFacDom, facUrl, facRows, targetSections } from './strayer-companion-filter.test.mjs';
const extensionDirectory=process.env.COMPANION_EXTENSION_ROOT?pathToFileURL(resolve(process.env.COMPANION_EXTENSION_ROOT)+'/'):new URL('./strayer-companion/',import.meta.url);
const source = readFileSync(new URL('worker.js', extensionDirectory), 'utf8');
const url = 'https://canvas.strayer.edu/courses/12/gradebook/speed_grader?assignment_id=34&student_id=56';
const preview = 'https://canvadocs.instructure.com/sessions/abc';
const reportText = 'REPORT CARD\n\nJane Doe\n\nCIS376: Example\nASSESSMENT Assessment TOPIC Week 9 - Extra Credit Quiz ASSESSMENT DATE 01 DEC 2026 TIME TAKEN 03 m Score Your Grade Correct Incorrect Unattempted 100% A 5 0 0 # LESSONS ITEMS CORRECT ACCURACY';
function element(value = '', attrs = {}) {
  return { innerText: value, textContent: value, children: [], disabled: false, value: '', tagName: 'BUTTON', ...attrs,
    getClientRects() { return this.hidden ? [] : [{}]; }, getAttribute(name) { return this[name] ?? null; },
    hasAttribute(name) { return this[name] !== undefined; },
    querySelectorAll(selector) { return this.queries?.[selector] || []; }, closest(selector) { return this.closestMap?.[selector] || null; },
    click() { this.clicks = (this.clicks || 0) + 1; this.onclick?.(); } };
}
function fixture(initialStorage = {}) {
  let external, bind, alarmListener, clock = 0, uuid = 0;
  const alarms = new Map();
  const storage = initialStorage;
  const deferred = [];
  const body = element('', { isContentEditable: true });
  const rating = element('Exemplary 5 correct. 7 to >4 pts');
  const selected = element('Selected');
  const row = element('Number of correct quiz answers.', { queries: { button: [rating] } });
  const input = element('', { labels: [element('Criterion Score')], closestMap: { tr: row } });
  const finalGrade = element('', {labels:[element('Grade out of 5')],disabled:true});
  rating.onclick = () => { rating.queries = { span: [selected] }; input.value = '7'; };
  const trigger = element('Generate Feedback', { onclick() { body.innerText = 'A fresh feedback draft for Jane.'; } });
  const middle = element('JD\nJane Doe', {queries:{span:[element('JD'),element('Jane Doe')]}});
  const nav = element('', { queries: { h2: [element('Student navigation')], button: [element('Previous student'), middle, element('Next student')] } });
  const heading = nav.queries.h2[0];
  heading.closestMap = { nav };
  const outerNav = element('', {queries:{h2:[heading], button:[element('Settings'), ...nav.queries.button]}});
  const navs = [outerNav, nav];
  const assignment = element('Week 9 - Submit Extra Credit Quiz Results', { href: 'https://canvas.strayer.edu/courses/12/assignments/34' });
  const reportSelf = {};
  const topWindow = {frames: [reportSelf]};
  const frame = element('', { src: 'https://canvas.strayer.edu/preview/redirect', contentWindow: reportSelf });
  const exact = element('Course details');
  const disclosure = element('Course details', { 'aria-expanded': 'false', 'aria-controls': 'details' });
  disclosure.onclick = () => { disclosure['aria-expanded'] = 'true'; };
  const top = {
    querySelectorAll(selector) { return ({ 'iframe#submission-preview-iframe': [frame], 'iframe[title^="Rich Text Area"]': [element('', {contentDocument: {body}})], input: [input,finalGrade], nav: navs, 'a[href]': [assignment], 'body *': [exact], 'button[aria-expanded][aria-controls],summary': [disclosure], '[role="tab"][aria-controls]': [] })[selector] || []; },
    querySelector(selector) { return selector === 'button#fa-generate-feedback' ? trigger : null; },
    getElementById() { return element(); },
  };
  const reportDoc = { querySelectorAll() { return [element(reportText)]; } };
  const tabs = new Map([[1, { id: 1, windowId: 101, url, title: 'SpeedGrader' }], [2, { id: 2, windowId: 102, url: 'https://example.org/course', title: 'Generic course' }]]);
  let frames = [{ frameId: 10, parentFrameId: 0, url: preview, documentId: 'report-doc', frameType: 'sub_frame', documentLifecycle: 'active' }];
  let injectionMode;
  const context = vm.createContext({ URL, URLSearchParams, console, Set, AbortController, importScripts:(...files)=>files.forEach(file=>vm.runInContext(readFileSync(new URL(file,extensionDirectory),'utf8'),context)), fetch:async request=>({ok:true,json:async()=>{const instanceId=new URL(request).searchParams.get('instanceId');const worker=storage.workerInstances?.find(worker=>worker.instanceId===instanceId);return worker ? {ownerId:worker.ownerId,windowId:worker.windowId,institutionId:worker.institutionId,institutionOrigin:worker.institutionOrigin,bindingToken:worker.bindingToken} : null;}}), navigator:{onLine:true}, crypto: { randomUUID: () => `test-key-${++uuid}` },
    getComputedStyle: () => ({ visibility: 'visible' }), Date: {now: () => clock,parse:Date.parse}, clearTimeout,
    setTimeout(fn, delay) { if (delay >= 1000) return setTimeout(fn, delay); clock += 250; for (const callback of deferred.splice(0)) callback(); fn(); },
    chrome: { action: {onClicked: {addListener(fn) {bind = fn;}}, async setBadgeText() {}},
      storage: {session: {async get(key) {return {[key]:structuredClone(storage[key])};}, async set(value) {Object.assign(storage,structuredClone(value));}, async remove(key) {delete storage[key];}}},
      alarms:{async create(name,options){alarms.set(name,options);},async clear(name){return alarms.delete(name);},onAlarm:{addListener(fn){alarmListener=fn;}}},
      tabs: {async query() {return [tabs.get(1)];}, async get(id) {if (!tabs.has(id)) throw Error('No tab with id: '+id+'.'); return tabs.get(id);}, async update() {}},
      webNavigation: {async getAllFrames({tabId}) {return [{frameId:0,parentFrameId:-1,url:tabs.get(tabId).url,documentId:`top-doc-${tabId}`,frameType:'outermost_frame',documentLifecycle:'active'}, ...frames];}},
      scripting: {async executeScript({target, func, args}) {
        if (injectionMode === 'null') return [{frameId:0,documentId:target.documentIds[0],result:null}];
        if (injectionMode === 'wrong-document') return [{frameId:0,documentId:'replacement-document',result:{ok:true,value:'unexpected'}}];
        const isReport = target.documentIds[0] === 'report-doc';
        const locationUrl=isReport ? preview : tabs.get(target.tabId).url;
        context.location = {href:locationUrl,origin:new URL(locationUrl).origin};
        context.document = isReport ? reportDoc : top;
        context.window = isReport ? reportSelf : topWindow;
        context.self = isReport ? reportSelf : topWindow;
        context.parent = topWindow;
        const injected=vm.runInContext(`(${func.toString()})`,context);
        return [{frameId: isReport ? 10 : 0, documentId: target.documentIds[0], result: await injected(...args)}];
      }}, runtime: {onMessageExternal: {addListener(fn) {external = fn;}}} },
  });
  vm.runInContext(source + '\nglobalThis.api = { handle, attemptKey, parseReport, pageAction, parseReplayRecipe, testClock:()=>Date.now(), enableDeliveryForTest(){workerCapabilities.canvasAssessmentCommentDelivery=true;} };', context);
  context.TextEncoder=TextEncoder;context.crypto.subtle=webcrypto.subtle;
  const replay = steps => context.api.handle({action: 'replay', id: 1, key: context.api.attemptKey(url), recipe: {title: 'Quiz draft', steps: steps.map(kind => ({kind, target: 'Course details', timeSec: 0}))}});
  return {api: context.api, chrome: context.chrome, replay, bind, external, tabs, body, rating, selected, nav, navs, input, finalGrade, trigger, middle, assignment, disclosure, exact, reportDoc, frame,alarms,fireAlarm(name){alarmListener({name});},setFetch(fn){context.fetch=fn;},setOnline(value){context.navigator.onLine=value;},
    top,runFac(func, args, document) {context.location={href:facUrl,origin:new URL(facUrl).origin};context.document=document;return func(...args);},
    setFrames(value) {frames = value;}, setInjection(value) {injectionMode = value;}, defer(fn) {deferred.push(fn);}, topWindow, reportSelf, storage };
}
let passed = 0;
async function check(name, run) {
  if(process.env.COMPANION_CHECK && !name.includes(process.env.COMPANION_CHECK)) return;
  await run(); passed++; console.log('PASS ' + name);
}
await check('parse actual multiline report and correct count', () => {const f = fixture(); assert.equal(f.api.parseReport(reportText).correct, 5); assert.equal(f.api.parseReport(reportText).name, 'Jane Doe');});
await check('reject duplicate report identity', () => assert.throws(() => fixture().api.parseReport(reportText + '\n' + reportText), /uniquely/));
await check('happy path selects numeric points distinct from count and creates stable draft', async () => {const f = fixture(); const result = await f.replay(['rubricFromReport', 'generateFeedback']); assert.match(result.status, /Fresh stable/); assert.equal(f.input.value, '7'); assert.equal(f.rating.clicks, 1); assert.equal(f.trigger.clicks, 1);});
await check('native hidden navigation labels and merged avatar text identify the exact learner', async () => {
  const f=fixture();
  f.nav.queries.h2[0].innerText='';
  f.nav.queries.h2[0].hidden=true;
  f.nav.queries.button[0].innerText='';
  f.nav.queries.button[2].innerText='';
  f.middle.innerText=f.middle.textContent='JDJane Doe';
  f.middle.queries.span[0].hidden=true;
  f.input.labels[0].innerText='';
  f.input.labels[0].hidden=true;
  f.selected.innerText='';
  f.selected.hidden=true;
  const listed=await f.api.handle({action:'list'});
  assert.match(listed.tabs[0].title,/Jane Doe/);
  assert.match((await f.replay(['rubricFromReport','generateFeedback'])).status,/Fresh stable/);
});
await check('explicit direction labels and whole learner label without avatar are supported', async () => {
  const f=fixture();
  for (const [index,label] of [[0,'Previous student'],[2,'Next student']]) {
    Object.assign(f.nav.queries.button[index],{innerText:'',textContent:'','aria-label':label});
  }
  Object.assign(f.middle,{innerText:'',textContent:'Jane Doe',queries:{span:[]}});
  f.rating.onclick=()=>{f.rating['aria-pressed']='true';f.input.value='7';};
  assert.match((await f.replay(['rubricFromReport'])).status,/verified/);
});
await check('learner identity normalizes compatibility characters case and whitespace', async () => {
  const f=fixture();
  Object.assign(f.middle,{innerText:'JDＪＡＮＥ\u00a0  DOE',textContent:'JDＪＡＮＥ\u00a0  DOE',queries:{span:[element('JD'),element('ＪＡＮＥ\u00a0  DOE')]}});
  assert.match((await f.replay(['rubricFromReport'])).status,/verified/);
});
await check('conflicting learner leaves and stale hidden names refuse all mutations', async () => {
  for (const directText of [false,true]) {
    const f=fixture();
    const stale=element('Jane Doe',{hidden:true});
    Object.assign(f.middle,{innerText:'OPOther Person',textContent:'Jane DoeOPOther Person',queries:{span:directText ? [stale] : [stale,element('OP'),element('Other Person')]}});
    await assert.rejects(f.replay(['rubricFromReport','generateFeedback']),/conflicting learner/);
    assert.equal(f.rating.clicks,undefined);
    assert.equal(f.trigger.clicks,undefined);
  }
});
await check('decorative and tooltip initials must belong to the exact learner', async () => {
  const f=fixture();
  Object.assign(f.middle,{innerText:'JDJane Doe',textContent:'JDJDJane Doe',queries:{span:[element('JD'),element('JD',{hidden:true}),element('Jane Doe')]}});
  assert.match((await f.replay(['rubricFromReport'])).status,/verified/);
  f.middle.textContent='ABJane Doe';
  f.middle.queries.span=[element('AB'),element('Jane Doe')];
  await assert.rejects(f.replay(['rubricFromReport']),/conflicting learner/);
});
await check('missing navigation and wrong direction names have specific safe diagnostics', async () => {
  for (const missingNav of [true,false]) {
    const f=fixture();
    if(missingNav) f.nav.queries.h2=[];
    else f.nav.queries.button[0].textContent='Previous student Other';
    await assert.rejects(f.replay(['rubricFromReport']),missingNav ? /navigation region/ : /direction controls/);
    assert.equal(f.rating.clicks,undefined);
  }
});
await check('a second learner landmark with its own heading blocks replay before mutation', async () => {
  const f = fixture();
  const otherNav = element();
  otherNav.queries = {h2:[element('Student navigation', {closestMap:{nav:otherNav}})]};
  f.navs.push(otherNav);
  await assert.rejects(f.replay(['rubricFromReport', 'generateFeedback']), /navigation region/);
  assert.equal(f.rating.clicks, undefined);
  assert.equal(f.trigger.clicks, undefined);
});
await check('split PDF names use the complete printed name field and DOM span fallback', async () => {
  const f=fixture();
  const split=reportText.replace('Jane Doe','Jane\nDoe');
  f.reportDoc.querySelectorAll=()=>[element('unusable rendered PDF lines',{textContent:reportText,queries:{span:split.split('\n').map(value=>element(value))}})];
  assert.equal(f.api.parseReport(split).name,'Jane Doe');
  assert.match((await f.replay(['rubricFromReport'])).status,/verified/);
  assert.throws(()=>f.api.parseReport({text:reportText,domText:reportText.replace('Jane Doe','Other Person')}),/uniquely/);
});
await check('existing draft preserved before rubric mutation', async () => {const f = fixture(); f.body.innerText = 'Existing draft'; await assert.rejects(f.replay(['rubricFromReport']), /already has a draft/); assert.equal(f.rating.clicks, undefined);});
await check('mismatching rubric score preserved', async () => {const f = fixture(); f.input.value = '3'; await assert.rejects(f.replay(['rubricFromReport']), /disagrees/); assert.equal(f.input.value, '3'); assert.equal(f.rating.clicks, undefined);});
await check('wrong student blocks mutation', async () => {const f = fixture(); f.middle.innerText = f.middle.textContent = 'OP Other Person'; f.middle.queries={span:[element('OP'),element('Other Person')]}; await assert.rejects(f.replay(['rubricFromReport']), /student/); assert.equal(f.rating.clicks, undefined);});
await check('wrong assignment week blocks mutation', async () => {const f = fixture(); f.assignment.innerText = 'Week 8 - Submit Extra Credit Quiz Results'; await assert.rejects(f.replay(['rubricFromReport']), /week/);});
await check('nested frame cannot substitute for direct child', async () => {const f = fixture(); f.setFrames([{frameId:10,parentFrameId:2,url:preview}]); await assert.rejects(f.replay(['rubricFromReport']), /direct report frame/);});
await check('ambiguous direct frame stops replay', async () => {const f = fixture(); f.setFrames([{frameId:10,parentFrameId:0,url:preview},{frameId:11,parentFrameId:0,url:preview}]); await assert.rejects(f.replay(['rubricFromReport']), /unique direct/);});
await check('generation is terminal', async () => {const f = fixture(); await assert.rejects(f.replay(['generateFeedback','verify']), /final step/); assert.equal(f.trigger.clicks, undefined);});
await check('manual halts remaining mutations', async () => {const f = fixture(); const result = await f.replay(['manual','rubricFromReport']); assert.match(result.status,/Manual review/); assert.equal(f.rating.clicks,undefined);});
await check('verify requires exact text', async () => {const f = fixture(); f.exact.innerText = 'Course details changed'; await assert.rejects(f.replay(['verify']), /exact visible text/);});
await check('toolbar binding lists generic tab and replays disclosure', async () => {const f = fixture(); await f.bind(f.tabs.get(2)); const listed = await f.api.handle({action:'list'}); assert.equal(listed.tabs.length,2); const generic = listed.tabs.find(tab=>tab.id===2); const result = await f.api.handle({action:'replay',...generic,recipe:{title:'Details',steps:[{kind:'expand',target:'Course details',timeSec:0}]}}); assert.match(result.status,/Opened/); assert.equal(f.disclosure.clicks,1);});
await check('generic navigation invalidates binding', async () => {const f = fixture(); await f.bind(f.tabs.get(2)); const generic = (await f.api.handle({action:'list'})).tabs.find(tab=>tab.id===2); f.tabs.get(2).url = 'https://example.org/other'; await assert.rejects(f.api.handle({action:'replay',...generic,recipe:{title:'Details',steps:[{kind:'verify',target:'Course details',timeSec:0}]}}), /changed/);});
await check('list starts all enrichments before hung reads settle and returns bounded fallbacks', async () => {
  const f = fixture();
  const tabs = Array.from({length:7}, (_,index) => ({id:index+1,url:url.replace('student_id=56',`student_id=${index+56}`),title:`SpeedGrader ${index+1}`}));
  tabs[3].discarded = true;
  tabs[4].frozen = true;
  f.chrome.tabs.query = async () => tabs;
  const frameStarts = [], labelStarts = [];
  let finishLateLabel;
  f.chrome.webNavigation.getAllFrames = async ({tabId}) => {
    frameStarts.push(tabId);
    if (tabId === 1) return new Promise(() => {});
    return [{frameId:0,url:tabs[tabId-1].url,frameType:'outermost_frame',documentLifecycle:'active',documentId:`top-${tabId}`}];
  };
  f.chrome.scripting.executeScript = async ({target}) => {
    const tabId = target.tabId;
    labelStarts.push(tabId);
    if (tabId === 2) return new Promise(resolve => {finishLateLabel=resolve;});
    if (tabId === 6) throw Error('Tab closed during injection');
    return [{frameId:0,documentId:`top-${tabId}`,result:{ok:true,value:tabId === 7 ? '' : 'Week 9 - Jane Doe'}}];
  };
  const start = performance.now();
  const pending = f.api.handle({action:'list'});
  // Only flush microtasks: a sequential loop stuck on tab 1 cannot start tab 3.
  for (let index=0;index<30;index++) await Promise.resolve();
  assert.ok(frameStarts.includes(3), 'normal tab must start before the first hung frame read times out');
  assert.ok(labelStarts.includes(3), 'normal label must start while other frame and label reads hang');
  assert.ok(!frameStarts.includes(4) && !frameStarts.includes(5), 'suspended tabs should keep their title without injection');
  let guard;
  try {
    const result = await Promise.race([pending,new Promise((_,reject)=>{guard=setTimeout(()=>reject(Error('List exceeded the total enrichment bound')),2500);})]);
    assert.ok(performance.now()-start < 2500);
    assert.equal(result.tabs.length,7);
    for (const [index,tab] of result.tabs.entries()) {
      assert.equal(tab.id,tabs[index].id);
      assert.equal(tab.key,f.api.attemptKey(tabs[index].url));
      assert.equal(tab.title,index === 2 ? 'Week 9 - Jane Doe' : `${tabs[index].title} (tab ${tab.id})`);
    }
    finishLateLabel([{frameId:0,documentId:'top-2',result:{ok:true,value:'Late label'}}]);
    for (let index=0;index<10;index++) await Promise.resolve();
    assert.equal(result.tabs[1].title,'SpeedGrader 2 (tab 2)', 'late reads must not mutate a returned fallback');
  } finally { clearTimeout(guard); }
});
await check('list bounds a hung bound-tab read without losing discovered attempts', async () => {
  const f = fixture();
  await f.bind(f.tabs.get(2));
  f.chrome.tabs.get = async () => new Promise(() => {});
  let guard;
  try {
    const result=await Promise.race([f.api.handle({action:'list'}),new Promise((_,reject)=>{guard=setTimeout(()=>reject(Error('Bound tab blocked discovery')),2500);})]);
    assert.equal(result.tabs.length,1);
    assert.equal(result.tabs[0].id,1);
    assert.equal(result.tabs[0].key,f.api.attemptKey(url));
  } finally { clearTimeout(guard); }
});
await check('list preserves attempts when session storage hangs', async () => {
  const f=fixture();
  f.chrome.storage.session.get=async()=>new Promise(()=>{});
  let guard;
  try {
    const result=await Promise.race([f.api.handle({action:'list'}),new Promise((_,reject)=>{guard=setTimeout(()=>reject(Error('Storage blocked discovery')),2500);})]);
    assert.equal(result.tabs.length,1);
    assert.equal(result.tabs[0].key,f.api.attemptKey(url));
  } finally { clearTimeout(guard); }
});
await check('list reports bounded query failure instead of claiming an empty inventory', async () => {
  const f=fixture();
  f.chrome.tabs.query=async()=>new Promise(()=>{});
  let guard;
  try {
    await assert.rejects(Promise.race([f.api.handle({action:'list'}),new Promise((_,reject)=>{guard=setTimeout(()=>reject(Error('Query remained pending')),2500);})]),/Open tabs could not be read/);
  } finally { clearTimeout(guard); }
});
await check('external caller origin and frame gated', () => {const f=fixture(); assert.equal(f.external({}, {origin:'https://evil.example',frameId:0},()=>{}), false); assert.equal(f.external({}, {origin:'https://teaching-assistant-pi.vercel.app',frameId:3},()=>{}), false);});
await check('form disclosure cannot commit through replay', async () => {const f = fixture(); f.disclosure.closestMap = {form: element()}; await assert.rejects(f.replay(['expand']), /manual review/); assert.equal(f.disclosure.clicks, undefined);});
await check('arbitrary ARIA control label is refused', async () => {const f = fixture(); f.disclosure.innerText = 'Finalize'; await assert.rejects(f.api.handle({action:'replay',id:1,key:f.api.attemptKey(url),recipe:{title:'Unexpected',steps:[{kind:'expand',target:'Finalize',timeSec:0}]}}), /manual review/); assert.equal(f.disclosure.clicks, undefined);});
await check('generation without a rubric selection is blocked', async () => {const f = fixture(); await assert.rejects(f.replay(['generateFeedback']), /final step after a report-backed rubric/); assert.equal(f.trigger.clicks, undefined);});
await check('report is reread between rubric and generation', async () => {const f = fixture(); const original = f.rating.onclick; f.rating.onclick = () => {original(); f.reportDoc.querySelectorAll = () => [element(reportText.replace('100% A 5', '100% A 4'))];}; await assert.rejects(f.replay(['rubricFromReport','generateFeedback']), /report changed/); assert.equal(f.trigger.clicks, undefined);});
await check('fresh stable text is required after trigger', async () => {const f = fixture(); f.trigger.onclick = () => {}; await assert.rejects(f.replay(['rubricFromReport','generateFeedback']), /fresh stable draft could not be verified/); assert.equal(f.trigger.clicks, 1);});
await check('Canvas redirect SRC is tied to the direct canvadocs document', async () => {const f=fixture(); assert.match(f.frame.src,/canvas.strayer/); const result=await f.replay(['rubricFromReport']); assert.match(result.status,/verified/);});
await check('same-origin direct document in wrong iframe is refused', async () => {const f=fixture(); f.frame.contentWindow={}; await assert.rejects(f.replay(['rubricFromReport']),/preview window/); assert.equal(f.rating.clicks,undefined);});
await check('canvadocs document must own the visible window index', async () => {const f=fixture(); f.topWindow.frames.push(f.reportSelf); const different={}; f.frame.contentWindow=different; f.topWindow.frames[0]=different; await assert.rejects(f.replay(['rubricFromReport']),/does not belong/);});
await check('null Chrome injection result fails closed', async () => {const f=fixture(); f.setInjection('null'); await assert.rejects(f.replay(['rubricFromReport']),/frame could not be verified/); assert.equal(f.rating.clicks,undefined);});
await check('replacement document injection result fails closed', async () => {const f=fixture(); f.setInjection('wrong-document'); await assert.rejects(f.replay(['rubricFromReport']),/frame could not be verified/); assert.equal(f.rating.clicks,undefined);});
await check('additional PDF text pages do not invalidate evidence fingerprint', async () => {const f=fixture(); const original=f.rating.onclick; f.rating.onclick=()=>{original();f.reportDoc.querySelectorAll=()=>[element(reportText+'\nAdditional unrelated lesson details on page two')];}; const result=await f.replay(['rubricFromReport','generateFeedback']); assert.match(result.status,/Fresh stable/);});
await check('asynchronous rubric reflection is polled', async () => {const f=fixture(); const original=f.rating.onclick; f.rating.onclick=()=>f.defer(original); const result=await f.replay(['rubricFromReport']); assert.match(result.status,/verified/); assert.equal(f.rating.clicks,1);});
await check('panel state must actually change', async () => {const f=fixture(); f.disclosure.onclick=()=>{}; await assert.rejects(f.replay(['expand']),/did not reflect/); assert.equal(f.disclosure.clicks,1);});
await check('form attribute prevents external-form submission', async () => {const f=fixture(); f.disclosure.form='outside-form'; await assert.rejects(f.replay(['expand']),/manual review/); assert.equal(f.disclosure.clicks,undefined);});
await check('embedded editor content is preserved', async () => {const f=fixture(); f.body.queries={'img,video,audio,iframe,object,embed,svg,canvas,table,hr,input,[data-mce-object],[data-mce-p-object]':[element()]}; await assert.rejects(f.replay(['rubricFromReport']),/embedded content/); assert.equal(f.rating.clicks,undefined);});
await check('manual continuation resumes after the completed step exactly once', async () => {const f=fixture(); const message={action:'replay',id:1,key:f.api.attemptKey(url),recipe:{title:'Manual review',steps:['expand','manual','verify'].map(kind=>({kind,target:'Course details',timeSec:0}))}}; const first=await f.api.handle(message); assert.ok(first.resumeToken); assert.equal(f.disclosure.clicks,1); const resumed=await f.api.handle({...message,resumeToken:first.resumeToken}); assert.match(resumed.status,/Verified exact/); assert.equal(f.disclosure.clicks,1); await assert.rejects(f.api.handle({...message,resumeToken:first.resumeToken}),/continuation/);});
await check('uncertain generation blocks duplicate clicks until instructor resolution', async () => {const f=fixture(); f.trigger.onclick=()=>{}; await assert.rejects(f.replay(['rubricFromReport','generateFeedback']),error=>error.uncertain===true); await assert.rejects(f.replay(['rubricFromReport','generateFeedback']),error=>error.uncertain===true); assert.equal(f.trigger.clicks,1); await f.api.handle({action:'resolveGeneration',id:1,key:f.api.attemptKey(url)}); f.trigger.onclick=()=>{f.body.innerText='Instructor-approved retry draft';}; await f.replay(['rubricFromReport','generateFeedback']); assert.equal(f.trigger.clicks,2);});
await check('long recordings replay through the parser timestamp limit', async () => {const f=fixture(); const recipe={title:'Long recording review',steps:[{kind:'verify',target:'Course details',timeSec:7200},{kind:'expand',target:'Course details',timeSec:86400}]}; const parsed=parseRecordingRecipe(recipe); const result=await f.api.handle({action:'replay',id:1,key:f.api.attemptKey(url),recipe:parsed}); assert.match(result.status,/Opened and verified/); assert.equal(f.disclosure.clicks,1);});
await check('companion and application parsers enforce identical boundaries', () => {
  const f=fixture(); const base={title:'Review',steps:[{kind:'verify',target:'Course details',timeSec:0}]};
  const cases=[base,{...base,title:'x'.repeat(120)},{...base,title:'x'.repeat(121)}, {...base,steps:Array.from({length:40},(_,index)=>({...base.steps[0],timeSec:index}))},{...base,steps:Array.from({length:41},()=>base.steps[0])},{...base,steps:[{...base.steps[0],target:'x'.repeat(800)}]},{...base,steps:[{...base.steps[0],target:'x'.repeat(801)}]},{...base,steps:[{...base.steps[0],timeSec:86400}]},{...base,steps:[{...base.steps[0],timeSec:86401}]},{...base,steps:[{...base.steps[0],timeSec:10},{...base.steps[0],timeSec:9}]},{...base,extra:true},{...base,steps:[{...base.steps[0],selector:'#unsafe'}]},{...base,title:'Open https://example.org'},{...base,title:'Use account ID'},{...base,title:'Submit results'},{...base,title:'Review\nnow'},{...base,steps:[{kind:'generateFeedback',target:'Draft',timeSec:0}]},{title:'  Review  ',steps:[{...base.steps[0],target:'  Course details  '}]}];
  for(const value of cases){let app,companion,appError,companionError;try{app=parseRecordingRecipe(value);}catch(error){appError=error.message;}try{companion=f.api.parseReplayRecipe(value);}catch(error){companionError=error.message;}assert.equal(companionError,appError);if(!appError)assert.equal(JSON.stringify(companion),JSON.stringify(app));}
});
async function workerRequest(f, tabId=1, instanceId='instance-one', kinds=['rubricFromReport']) {
  const browser=await f.api.handle({action:'workerWindows',ownerId:'account-a'});
  const tab=browser.windows.flatMap(window=>window.tabs).find(tab=>tab.id===tabId);
  return {action:'workerStart',ownerId:'account-a',instanceId,institutionId:'institution-a',institutionOrigin:tab.origin,bindingToken:browser.bindingToken,workflowId:'workflow-a',workflowVersion:1,windowId:f.tabs.get(tabId).windowId,tabId,key:tab.key,recipe:{title:'Reviewed workflow',steps:kinds.map(kind=>({kind,target:'Course details',timeSec:0}))}};
}
async function settledWorker(f,instanceId='instance-one') {
  for(let index=0;index<500;index++) {
    const result=await f.api.handle({action:'workerStatus',ownerId:'account-a',instanceId});
    if(result.workers[0] && !['running','pausing','stopping'].includes(result.workers[0].state)) return result.workers[0];
  }
  throw Error('Worker failed to reconcile');
}
await check('window instance executes an explicit supported attempt once and refuses automatic repeat',async()=>{
  const f=fixture();const request=await workerRequest(f);
  assert.equal((await f.api.handle(request)).worker.state,'running');
  assert.equal((await settledWorker(f)).state,'completed');
  assert.equal(f.rating.clicks,1);
  await assert.rejects(f.api.handle({...request,instanceId:'repeat'}),/already completed/);
  assert.equal((await f.api.handle({action:'workerStatus',ownerId:'account-b'})).workers.length,0);
});
await check('window instance fails closed on institution origin session or moved-tab mismatch',async()=>{
  for(const mismatch of ['origin','session','move','closed']) {
    const f=fixture();let request=await workerRequest(f);
    if(mismatch==='origin')request.institutionOrigin='https://other.example.edu';
    if(mismatch==='session')request.bindingToken='another-browser-session';
    if(mismatch==='move')f.tabs.get(1).windowId=999;
    if(mismatch==='closed')f.tabs.delete(1);
    if(mismatch==='session')await assert.rejects(f.api.handle(request),/Refresh Chrome/);
    else assert.equal((await f.api.handle(request)).worker.state,'blocked');
    assert.equal(f.rating.clicks,undefined);
  }
});
await check('generic bound window instances pause resume and stop at safe action boundaries',async()=>{
  const f=fixture();await f.bind(f.tabs.get(2));
  const request=await workerRequest(f,2,'instance-one',['expand','verify']);
  const execute=f.chrome.scripting.executeScript;let release,started;
  const firstAction=new Promise(resolve=>{started=resolve;});
  f.chrome.scripting.executeScript=async args=>{
    if(args.args[1]==='expand'){started();await new Promise(resolve=>{release=resolve;});}
    return execute(args);
  };
  await f.api.handle(request);await firstAction;
  assert.equal((await f.api.handle({action:'workerPause',ownerId:'account-a',instanceId:'instance-one'})).worker.state,'pausing');
  await assert.rejects(f.api.handle({...request,instanceId:'collision'}),/already assigned/);
  release();
  assert.equal((await settledWorker(f)).state,'paused');
  assert.equal(f.disclosure.clicks,1);
  await f.api.handle(request);
  assert.equal((await settledWorker(f)).state,'completed');
  assert.equal(f.disclosure.clicks,1);
  assert.equal((await f.api.handle({action:'workerStop',ownerId:'account-a',instanceId:'instance-one'})).worker.state,'stopped');
  await assert.rejects(f.api.handle({...request,instanceId:'repeat-completed'}),/already completed/);
});
await check('stopping an in-flight action prevents later steps without claiming cancellation before it settles',async()=>{
  const f=fixture();await f.bind(f.tabs.get(2));
  const request=await workerRequest(f,2,'instance-one',['expand','verify']);
  const execute=f.chrome.scripting.executeScript;let release,started;let verifies=0;
  const actionStarted=new Promise(resolve=>{started=resolve;});
  f.chrome.scripting.executeScript=async args=>{
    if(args.args[1]==='expand'){started();await new Promise(resolve=>{release=resolve;});}
    if(args.args[1]==='verify')verifies++;
    return execute(args);
  };
  await f.api.handle(request);await actionStarted;
  assert.equal((await f.api.handle({action:'workerStop',ownerId:'account-a',instanceId:'instance-one'})).worker.state,'stopping');
  release();assert.equal((await settledWorker(f)).state,'stopped');assert.equal(verifies,0);
});
await check('moved assigned tab is blocked before any mutation after a pending frame read',async()=>{
  const f=fixture();await f.bind(f.tabs.get(2));
  const request=await workerRequest(f,2,'instance-one',['expand']);
  const getFrames=f.chrome.webNavigation.getAllFrames;let release,started;
  const frameStarted=new Promise(resolve=>{started=resolve;});
  f.chrome.webNavigation.getAllFrames=async args=>{started();await new Promise(resolve=>{release=resolve;});return getFrames(args);};
  await f.api.handle(request);await frameStarted;f.tabs.get(2).windowId=999;release();
  assert.equal((await settledWorker(f)).state,'blocked');assert.equal(f.disclosure.clicks,undefined);
});
await check('companion restart reconciles active saved state as blocked without replay',async()=>{
  const f=fixture({workerBindingToken:'retained-session',workerInstances:[{ownerId:'account-a',instanceId:'stale',state:'running',windowId:101,tabId:1,key:'old-attempt',recipe:{}}]});
  const result=await f.api.handle({action:'workerStatus',ownerId:'account-a'});
  assert.equal(result.workers[0].state,'blocked');assert.equal(result.workers[0].reason,'session-restart');
  assert.equal(result.workers[0].recipe,undefined);assert.equal(f.rating.clicks,undefined);
});
async function drainWorker(f) {
  for(let index=0;index<300;index++) await Promise.resolve();
  return (await f.api.handle({action:'workerStatus',ownerId:'account-a'})).workers[0];
}
await check('two toolbar-bound generic windows retain independent bindings and execute concurrently',async()=>{
  const f=fixture();f.tabs.set(3,{id:3,windowId:103,url:'https://other.example.org/course',title:'Second LMS'});
  await f.bind(f.tabs.get(2));await f.bind(f.tabs.get(3));
  const first=await workerRequest(f,2,'generic-one',['verify']);
  const second=await workerRequest(f,3,'generic-two',['verify']);
  const execute=f.chrome.scripting.executeScript;const releases=[];
  f.chrome.scripting.executeScript=async args=>{if(args.args[1]==='verify')await new Promise(resolve=>releases.push(resolve));return execute(args);};
  await f.api.handle(first);await drainWorker(f);await f.api.handle(second);await drainWorker(f);
  assert.equal(releases.length,2);
  assert.equal((await f.api.handle({action:'workerStatus',ownerId:'account-a'})).workers.filter(worker=>worker.state==='running').length,2);
  releases.forEach(release=>release());await drainWorker(f);
  assert.equal((await settledWorker(f,'generic-one')).state,'completed');assert.equal((await settledWorker(f,'generic-two')).state,'completed');
});
await check('watch alarm waits on occupied attempts then prepares a newly eligible open attempt once',async()=>{
  const f=fixture();const request={...await workerRequest(f),mode:'watch'};f.body.innerText='Existing feedback';
  await f.api.handle(request);assert.equal((await drainWorker(f)).state,'idle');assert.equal(f.rating.clicks,undefined);
  assert.ok(f.alarms.has('ta-worker:instance-one'));
  f.body.innerText='';f.fireAlarm('ta-worker:instance-one');await drainWorker(f);
  assert.equal(f.rating.clicks,1);assert.equal((await drainWorker(f)).state,'idle');
  f.input.value='';f.rating.queries={};f.fireAlarm('ta-worker:instance-one');await drainWorker(f);
  assert.equal(f.rating.clicks,1,'same report revision must never be replayed');
  await f.api.handle({action:'workerPause',ownerId:'account-a',instanceId:'instance-one'});
  assert.equal(f.alarms.size,0);f.fireAlarm('ta-worker:instance-one');assert.equal((await drainWorker(f)).state,'paused');
  await f.api.handle({action:'workerStop',ownerId:'account-a',instanceId:'instance-one'});assert.equal((await drainWorker(f)).state,'stopped');
});
await check('watch ignores other windows courses assignments and unsupported tabs',async()=>{
  const f=fixture();const request={...await workerRequest(f),mode:'watch'};
  f.chrome.tabs.query=async()=>[
    {...f.tabs.get(1),id:3,windowId:999},
    {...f.tabs.get(1),id:4,url:url.replace('/courses/12/','/courses/99/')},
    {...f.tabs.get(1),id:5,url:url.replace('assignment_id=34','assignment_id=99')},
    f.tabs.get(2),
  ];
  await f.api.handle(request);assert.equal((await drainWorker(f)).state,'idle');assert.equal(f.rating.clicks,undefined);
});
await check('watch owner probe never sends student data and pauses on signed-out changed-owner or network failure',async()=>{
  for(const outcome of ['signed-out','other-owner','network']){
    const f=fixture();const request={...await workerRequest(f),mode:'watch'};let calls=0;
    f.setFetch(async (url,options)=>{calls++;const probe=new URL(url);assert.equal(probe.origin+probe.pathname,'https://teaching-assistant-pi.vercel.app/api/recorded-grading-workflows');assert.equal(probe.searchParams.get('probe'),'owner');assert.equal(probe.searchParams.get('workflowId'),'workflow-a');assert.equal(probe.searchParams.get('instanceId'),'instance-one');assert.equal([...probe.searchParams].length,3);assert.equal(options.credentials,'include');assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');if(outcome==='network')throw Error('Offline');return {ok:outcome!=='signed-out',json:async()=>({ownerId:'account-b'})};});
    await f.api.handle(request);const result=await drainWorker(f);assert.equal(result.state,'paused');assert.equal(result.reason,'reauthentication-required');assert.equal(calls,outcome==='network'?2:1);assert.equal(f.rating.clicks,undefined);assert.equal(f.alarms.size,0);
  }
});
await check('watch fails closed on missing final grade evidence and offline LMS',async()=>{
  for(const reason of ['grade-label','offline']){
    const f=fixture();const request={...await workerRequest(f),mode:'watch'};
    if(reason==='grade-label')f.finalGrade.labels=[];else f.setOnline(false);
    await f.api.handle(request);assert.equal((await drainWorker(f)).state,'blocked');assert.equal(f.rating.clicks,undefined);assert.equal(f.alarms.size,0);
  }
});
await check('assignment removal or another device rebind pauses idle observation before dispatch',async()=>{
  for(const mismatch of ['windowId','institutionId','institutionOrigin','bindingToken','removed']) {
    const f=fixture();const request={...await workerRequest(f),mode:'watch'};f.body.innerText='Previously occupied';
    await f.api.handle(request);await drainWorker(f);f.body.innerText='';
    const authorization={ownerId:request.ownerId,windowId:request.windowId,institutionId:request.institutionId,institutionOrigin:request.institutionOrigin,bindingToken:request.bindingToken};
    if(mismatch!=='removed')authorization[mismatch]=mismatch==='windowId' ? 999 : 'different';
    f.setFetch(async()=>({ok:mismatch!=='removed',json:async()=>authorization}));
    f.fireAlarm('ta-worker:instance-one');assert.equal((await drainWorker(f)).state,'paused');assert.equal(f.rating.clicks,undefined);assert.equal(f.alarms.size,0);
  }
});
await check('single Run checks persisted assignment authorization before any mutation',async()=>{
  const f=fixture();const request=await workerRequest(f);
  f.setFetch(async()=>({ok:false}));
  assert.equal((await f.api.handle(request)).worker.state,'paused');assert.equal(f.rating.clicks,undefined);
});
await check('idle watcher survives MV3 suspension while in-flight restart blocks and auth teardown clears alarms',async()=>{
  const f=fixture();const request={...await workerRequest(f),mode:'watch'};f.body.innerText='Preserved existing draft';
  await f.api.handle(request);await drainWorker(f);
  const restarted=fixture(structuredClone(f.storage));restarted.body.innerText='Preserved existing draft';
  assert.equal((await restarted.api.handle({action:'workerStatus',ownerId:'account-a'})).workers[0].state,'idle');
  assert.ok(restarted.alarms.has('ta-worker:instance-one'));restarted.fireAlarm('ta-worker:instance-one');assert.equal((await drainWorker(restarted)).state,'idle');
  const ambiguous=structuredClone(f.storage);ambiguous.workerInstances[0].state='watching';ambiguous.workerInstances[0].inFlight=true;
  const blocked=fixture(ambiguous);assert.equal((await blocked.api.handle({action:'workerStatus',ownerId:'account-a'})).workers[0].state,'blocked');assert.equal(blocked.alarms.size,0);
  await restarted.api.handle({action:'workerStopOwner',ownerId:'account-a'});assert.equal(restarted.alarms.size,0);assert.equal((await drainWorker(restarted)).state,'stopped');
});
await check('stop during final watch-start tab read cannot rearm observation or become completed',async()=>{
  const f=fixture();const request={...await workerRequest(f),mode:'watch'};let authCalls=0,release,entered;
  const authorization={ownerId:request.ownerId,windowId:request.windowId,institutionId:request.institutionId,institutionOrigin:request.institutionOrigin,bindingToken:request.bindingToken};
  f.setFetch(async()=>{authCalls++;return {ok:true,json:async()=>authorization};});
  const get=f.chrome.tabs.get;
  const waiting=new Promise(resolve=>{entered=resolve;});
  f.chrome.tabs.get=async id=>{if(authCalls===1){entered();await new Promise(resolve=>{release=resolve;});}return get(id);};
  const start=f.api.handle(request);await waiting;
  assert.equal((await f.api.handle({action:'workerStop',ownerId:'account-a',instanceId:'instance-one'})).worker.state,'stopping');
  release();assert.equal((await start).worker.state,'stopped');
  assert.equal((await drainWorker(f)).state,'stopped');assert.equal(f.alarms.size,0);assert.equal(f.rating.clicks,undefined);assert.notEqual((await drainWorker(f)).completedAttempt,true);
});
await check('pause and stop during the last pre-dispatch scope read prevent the action itself',async()=>{
  for(const action of ['workerPause','workerStop']) {
    const f=fixture();await f.bind(f.tabs.get(2));const request=await workerRequest(f,2,'instance-one',['expand']);let authCalls=0,release,entered,gated=false;
    const authorization={ownerId:request.ownerId,windowId:request.windowId,institutionId:request.institutionId,institutionOrigin:request.institutionOrigin,bindingToken:request.bindingToken};
    f.setFetch(async()=>{authCalls++;return {ok:true,json:async()=>authorization};});
    const get=f.chrome.tabs.get;const waiting=new Promise(resolve=>{entered=resolve;});
    f.chrome.tabs.get=async id=>{if(authCalls===2&&!gated){gated=true;entered();await new Promise(resolve=>{release=resolve;});}return get(id);};
    await f.api.handle(request);await waiting;
    await f.api.handle({action,ownerId:'account-a',instanceId:'instance-one'});release();
    const result=await settledWorker(f);assert.equal(result.state,action==='workerPause'?'paused':'stopped');assert.equal(f.disclosure.clicks,undefined);assert.notEqual(result.completedAttempt,true);
    if(action==='workerPause'){await f.api.handle(request);assert.equal((await settledWorker(f)).state,'completed');assert.equal(f.disclosure.clicks,1);}
  }
});
await check('queue refuses a generic LMS or a stale Chrome binding before starting any work', async () => {
  const f = fixture();
  await f.bind(f.tabs.get(2));
  const recipe = ['rubricFromReport', 'generateFeedback'];
  const generic = await workerRequest(f, 2, 'instance-a', recipe);
  const strayer = await workerRequest(f, 1, 'instance-a', recipe);
  await assert.rejects(f.api.handle({ ...generic, mode: 'queue' }));
  await assert.rejects(f.api.handle({ ...strayer, mode: 'queue', bindingToken: 'stale-token' }));
  assert.equal(f.rating.clicks, undefined);
  assert.equal(f.trigger.clicks, undefined);
  assert.equal(f.alarms.size, 0);
});
async function queueFixture(saved) {
  const record = {ownerId:'account-a',workflowId:'workflow-a',instanceId:'instance-a',institutionId:'institution-a',institutionOrigin:'https://canvas.strayer.edu',dedicatedWindowSession:'window-session-a',windowId:101,tabId:1,url:'https://canvas.strayer.edu/',bindingToken:'chrome-session-a'};
  const f = fixture(saved || { workerBindingToken: record.bindingToken, dedicatedWorkflowWindows:[record] });
  // This fixture's dedicated bookmark is a dashboard, not the unrelated
  // single-replay attempt used to construct the underlying mock context.
  Object.assign(f.tabs.get(1),{url:record.url,title:'Canvas dashboard'});
  const queueUrl = 'https://fac.strayer.edu/grading/needs-grading';
  f.tabs.set(3, { id:3, windowId:101, url:queueUrl, title:'Needs Grading' });
  f.tabs.set(5, { id:5, windowId:404, url:queueUrl, title:'Unrelated window' });
  const query = f.chrome.tabs.query;
  f.chrome.tabs.query = async options => options?.url === queueUrl ? [f.tabs.get(3),f.tabs.get(5)] : query(options);
  f.setFetch(async () => ({ok:true,json:async()=>({...record})}));
  const list = await f.api.handle({action:'workerWindows', ownerId:'account-a'});
  assert.deepEqual(Array.from(list.windows.flatMap(w=>w.tabs).filter(t=>t.key===queueUrl),t=>t.id),[3]);
  const other = await f.api.handle({action:'workerWindows', ownerId:'account-b'});
  assert.equal(other.windows.flatMap(w=>w.tabs).some(t=>t.key===queueUrl),false);
  const request = { ...await workerRequest(f, 3, 'instance-a', ['rubricFromReport', 'generateFeedback']), institutionOrigin: 'https://canvas.strayer.edu', dedicatedWindowSession: 'window-session-a' };
  return { f, request: { ...request, mode: 'queue' } };
}
await check('revoked account pauses queue monitoring before opening an attempt or mutating the rubric', async () => {
  const { f, request } = await queueFixture();
  let opened = 0;
  f.chrome.tabs.create = async () => { opened++; throw Error('Unexpected attempt window'); };
  f.setFetch(async () => ({ ok: false }));
  const result = await f.api.handle({ ...request, mode: 'queue' });
  assert.equal(result.worker.state, 'paused');
  assert.equal(opened, 0);
  assert.equal(f.rating.clicks, undefined);
  assert.equal(f.trigger.clicks, undefined);
  assert.equal(f.alarms.size, 0);
  assert.equal((await f.api.handle({ action: 'workerStatus', ownerId: 'account-a', instanceId: 'instance-b' })).workers.length, 0);
});
await check('one new eligible queue attempt opens in A, fills the rubric, generates once and leaves B idle', async () => {
  const {f, request} = await queueFixture();
  const existing = {url, courseCode:'CIS376', title:'Week 9 - Submit Extra Credit Quiz Results'};
  const queueRows = [existing, ...Array.from({length:111},(_,i)=>({...existing,url:url.replace('student_id=56','student_id='+(800+i)),courseCode:'CIS110'}))];
  const historic = {...existing,url:url.replace('student_id=56','student_id=79')};
  let scope = 'pager';
  let filters = '[]';
  const opened = [];
  const pagesSelected = [];
  let activePage = 1;
  let paginated = false;
  let revision = 0;
  const getFrames = f.chrome.webNavigation.getAllFrames;
  f.chrome.webNavigation.getAllFrames = async arg => {
    const frames = await getFrames(arg);
    if(arg.tabId === 3) frames[0].documentId += '-' + revision;
    return frames;
  };
  const exec = f.chrome.scripting.executeScript;
  f.chrome.scripting.executeScript = async arg => {
    if (arg.func.name === 'reconcileFacCourseFilter') return [{frameId:0,documentId:arg.target.documentIds[0],result:{ok:true,value:{ready:true,sections:targetSections}}}];
    if (arg.func.name === 'selectFacQueuePage') {
      activePage = arg.args[1];
      assert.ok(activePage === 1 || activePage === 2);
      pagesSelected.push(activePage);
      return [{frameId:0,documentId:arg.target.documentIds[0],result:{ok:true,value:true}}];
    }
    if(arg.func.name !== 'readFacQueue') return exec(arg);
    const value = {scope, filters, courseSections:targetSections, rows:structuredClone(queueRows)};
    if (paginated) {
      value.pagination = {total:queueRows.length, page:activePage, ranges:[[1,200],[201,queueRows.length]]};
      value.rows = activePage === 1 ? value.rows.slice(0, 200) : value.rows.slice(200);
    }
    return [{frameId:0,documentId:arg.target.documentIds[0],result:{ok:true,value}}];
  };
  f.chrome.tabs.reload = async id => { assert.equal(id,3); revision++; activePage = 1; };
  f.chrome.tabs.create = async options => {
    assert.equal(options.windowId,101);
    opened.push(options.url);
    const tab = {id:4,windowId:101,url:options.url,status:'complete',title:'SpeedGrader'};
    f.tabs.set(tab.id,tab);
    return tab;
  };
  await f.api.handle(request);
  await drainWorker(f);
  assert.ok(revision>=1,'the baseline must come from a cold reload');
  assert.equal(opened.length,0,'first snapshot must leave the entire existing queue alone');
  scope='results';
  queueRows.push(historic, ...Array.from({length:80},(_,i)=>({...existing,url:url.replace('student_id=56','student_id='+(1100+i)),courseCode:'CIS261'})));
  assert.equal(queueRows.length,193);
  f.fireAlarm('ta-worker:instance-a');
  await drainWorker(f);
  assert.deepEqual(opened,[],'going from 112 filtered rows to 193 full results must rebaseline instead of opening the old CIS376 attempt');
  queueRows.push({url:url.replace('student_id=56','student_id=77'),courseCode:'CIS110',title:queueRows[0].title});
  f.fireAlarm('ta-worker:instance-a');
  await drainWorker(f);
  assert.equal(opened.length,0,'a new submission from another course must never open');
  filters=JSON.stringify([['course','All courses']]);
  queueRows.push({...existing,url:url.replace('student_id=56','student_id=81')});
  f.fireAlarm('ta-worker:instance-a');
  await drainWorker(f);
  assert.deepEqual(opened,[],'changing a filter without changing presentation must rebaseline');
  scope = 'pager';
  paginated = true;
  while (queueRows.length < 241) {
    queueRows.push({...existing,courseCode:'CIS261',url:url.replace('student_id=56','student_id='+(2000+queueRows.length))});
  }
  queueRows.push({...existing,url:url.replace('student_id=56','student_id=78')});
  f.fireAlarm('ta-worker:instance-a');
  for (let n=0;n<12;n++) await drainWorker(f);
  assert.ok(pagesSelected.includes(2),'must include the previously invisible last page when taking the baseline');
  assert.deepEqual(opened,[],'the historical eligible attempt on page two is part of the baseline');
  const fresh=url.replace('student_id=56','student_id=57');
  queueRows.push({url:fresh,courseCode:'CIS376',title:queueRows[0].title});
  f.fireAlarm('ta-worker:instance-a');
  for(let n=0;n<12;n++) await drainWorker(f);
  const {[0]:result}= (await f.api.handle({action:'workerStatus',ownerId:'account-a',instanceId:'instance-a'})).workers;
  assert.equal(result.state,'completed',result.status);
  assert.deepEqual(opened,[fresh]);
  assert.equal(f.rating.clicks,1);
  assert.equal(f.trigger.clicks,1);
  assert.equal(f.body.innerText,'A fresh feedback draft for Jane.');
  assert.equal(f.finalGrade.value,'');
  assert.equal(f.alarms.size,0);
  assert.equal((await f.api.handle({action:'workerStatus',ownerId:'account-a',instanceId:'instance-b'})).workers.length,0);
});
async function nativeQueueFixture(saved,options={}) {
  const {f, request}=await queueFixture(saved);
  const dom=createFacDom(options);
  const opened=[];
  const history=[];
  let revision=0;
  const getFrames=f.chrome.webNavigation.getAllFrames;
  f.chrome.webNavigation.getAllFrames=async arg=>{
    const frames=await getFrames(arg);
    if(arg.tabId===3) frames[0].documentId+='-native-'+revision;
    return frames;
  };
  const exec=f.chrome.scripting.executeScript;
  const native={f,request,dom,opened,history,beforeRead:null,beforeReconcile:null,afterReload:null};
  f.chrome.scripting.executeScript=async arg=>{
    if(!['readFacQueue','reconcileFacCourseFilter'].includes(arg.func.name)) return exec(arg);
    if(arg.func.name==='readFacQueue') {
      assert.deepEqual(Array.from(arg.args[1]),options.expectedSections || options.sections || targetSections,'production must supply the verified dynamic section scope');
      await native.beforeRead?.();
    } else await native.beforeReconcile?.();
    return [{frameId:0,documentId:arg.target.documentIds[0],result:await f.runFac(arg.func,arg.args,dom.document)}];
  };
  f.chrome.tabs.reload=async id=>{
    assert.equal(id,3,'only the FAC queue is refreshed');
    revision++;
    dom.reset();
    history.push(dom.state.events.length);
    await native.afterReload?.();
  };
  f.chrome.tabs.create=async options=>{
    assert.equal(options.windowId,101);
    opened.push(options.url);
    const tab={id:4,windowId:101,url:options.url,status:'complete',title:'SpeedGrader'};
    f.tabs.set(4,tab);
    return tab;
  };
  return native;
}
async function finishQueue(f,instanceId='instance-a',{instructorCloses=false}={}) {
  for(let n=0;n<5000;n++) {
    if(n%10===0)await new Promise(resolve=>setImmediate(resolve));
    const observed=await drainWorker(f);
    const result=observed?.instanceId===instanceId?observed:(await f.api.handle({action:'workerStatus',ownerId:'account-a',instanceId})).workers[0];
    if(result && !['running','watching','stopping','pausing'].includes(result.state)) {
      if(instructorCloses && result.reason==='waiting-assignment-closure') {
        const worker=f.storage.workerInstances.find(worker=>worker.instanceId===instanceId);
        const heldIds=new Set([...(worker?.queueItems||[]).filter(item=>['drafted','skipped','needsReview','submitted'].includes(item.state)).map(item=>item.tabId),
          ...(worker?.assignmentTabs||[]).filter(ref=>!ref.closed).map(ref=>ref.id)].filter(id=>Number.isInteger(id)&&f.tabs.has(id)&&id!==worker.tabId));
        const held=[...heldIds];
        if(held.length) {
          // Explicit opt-in test instructor action. The worker itself must
          // preserve every draft/review/adopted tab until this point.
          for(const id of held){f.tabs.delete(id);const page=f.fixturePages?.get(id);if(page)page.fixtureInstructorClosed=true;}
          f.fireAlarm('ta-worker:'+instanceId);await new Promise(resolve=>setImmediate(resolve));continue;
        }
      }
      return result;
    }
  }
  assert.fail('FAC worker did not reach a bounded observation result: '+JSON.stringify(f.storage.workerInstances?.map(worker=>({state:worker.state,reason:worker.reason,items:worker.queueItems?.map(item=>item.state)}))));
}
const baselineOf=f=>structuredClone(f.storage.workerInstances.find(worker=>worker.instanceId==='instance-a').queueBaseline);
await check('real FAC native clicks reapply all six sections on every cold refresh, preserve 49 historical rows and open exactly one new attempt',async()=>{
  const {f,request,dom,opened,history}=await nativeQueueFixture();
  await f.api.handle(request);
  assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'idle');
  assert.equal(baselineOf(f).length,49);
  assert.deepEqual(opened,[]);
  for(let i=0;i<2;i++) {
    f.fireAlarm('ta-worker:instance-a');
    assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'idle');
    assert.deepEqual([...dom.state.selected].sort(),targetSections);
    assert.deepEqual(opened,[],'old historical attempts must remain baseline-only');
    assert.ok(dom.state.events.length>history.at(-1),'cold reload clears filters and must produce fresh native selection clicks');
  }
  dom.state.rows.push({url:url.replace('student_id=56','student_id=57'),courseCode:targetSections[5],title:'Week 9 - Submit Extra Credit Quiz Results'});
  f.fireAlarm('ta-worker:instance-a');
  const result=await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(result.state,'completed',result.status);
  assert.deepEqual(opened,[url.replace('student_id=56','student_id=57')]);
  assert.equal(f.rating.clicks,1);
  assert.equal(f.trigger.clicks,1);
  assert.equal(f.finalGrade.value,'');
  assert.equal(f.alarms.size,0);
});
for(const [name,mutate] of [
  ['temporary FAC loading',dom=>{dom.state.loading=true;}],
  ['missing picker',dom=>{dom.state.omitPicker=true;}],
  ['duplicate picker',dom=>{dom.state.duplicatePicker=true;}],
  ['mixed queue',dom=>{dom.state.rows.push({...facRows(1)[0],courseCode:'CIS110-001-1268'});}],
  ['unknown section',dom=>{dom.state.rows.push({...facRows(1)[0],courseCode:'CIS376-999-1268'});}],
  ['ambiguous row',dom=>{dom.state.rows.push({...facRows(1)[0],courseCode:'CIS376-001-1268 CIS110-001-1268'});}],
  ['unfamiliar course UI',dom=>{dom.state.countOverride=7;}]
]) await check(`native worker refuses ${name}, retains baseline and keeps watching without grading`,async()=>{
  const {f,request,dom,opened}=await nativeQueueFixture();
  await f.api.handle(request);assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'idle');
  const previous=baselineOf(f);
  mutate(dom);dom.render();
  f.fireAlarm('ta-worker:instance-a');
  const result=await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(result.state,'idle',result.status);
  assert.equal(result.reason,'retrying-fac-observation');
  assert.deepEqual(baselineOf(f),previous,'a failed observation must not replace the verified baseline');
  assert.deepEqual(opened,[]);
  assert.equal(f.rating.clicks,undefined);
  assert.equal(f.trigger.clicks,undefined);
  assert.ok(f.alarms.has('ta-worker:instance-a'));
  if(name==='temporary FAC loading') {
    dom.state.loading=false;dom.render();f.fireAlarm('ta-worker:instance-a');
    assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'idle');
    assert.deepEqual(opened,[],'recovering from timeout must not rediscover historical attempts as new');
  }
});
for(const action of ['workerPause','workerStop']) await check(`native FAC observation honors ${action} during loading and does not rearm`,async()=>{
  const native=await nativeQueueFixture();const {f,request,dom,opened}=native;
  await f.api.handle(request);await finishQueue(f, undefined, {instructorCloses:true});
  const previous=baselineOf(f);dom.state.loading=true;
  let controlled=false;
  native.beforeRead=async()=>{
    if(!controlled) {controlled=true;await f.api.handle({action,ownerId:'account-a',instanceId:'instance-a'});}
  };
  f.fireAlarm('ta-worker:instance-a');
  assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,action==='workerPause'?'paused':'stopped');
  assert.deepEqual(opened,[]);assert.deepEqual(baselineOf(f),previous);assert.equal(f.alarms.size,0);
});
await check('native FAC retry still honors signout before any new attempt dispatch',async()=>{
  const {f,request,dom,opened}=await nativeQueueFixture();
  await f.api.handle(request);await finishQueue(f, undefined, {instructorCloses:true});
  dom.state.loading=true;f.fireAlarm('ta-worker:instance-a');await finishQueue(f, undefined, {instructorCloses:true});
  f.setFetch(async()=>({ok:false}));f.fireAlarm('ta-worker:instance-a');
  assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'paused');assert.deepEqual(opened,[]);assert.equal(f.alarms.size,0);
});
for(const action of ['workerPause','workerStop']) await check(`native FAC ${action} during final predispatch read prevents a grading tab`,async()=>{
  const native=await nativeQueueFixture();const {f,request,dom,opened}=native;
  await f.api.handle(request);await finishQueue(f, undefined, {instructorCloses:true});
  dom.state.rows.push({url:url.replace('student_id=56','student_id=57'),courseCode:targetSections[5],title:'Week 9 - Submit Extra Credit Quiz Results'});
  native.beforeRead=async()=>{
    if(f.storage.workerInstances[0].queueCandidate) await f.api.handle({action,ownerId:'account-a',instanceId:'instance-a'});
  };
  f.fireAlarm('ta-worker:instance-a');
  assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,action==='workerPause'?'paused':'stopped');
  assert.deepEqual(opened,[],'control requests arriving during final FAC read must prevent tab creation');
  assert.equal(f.rating.clicks,undefined);assert.equal(f.trigger.clicks,undefined);assert.equal(f.alarms.size,0);
});
await check('historical queue attempts remain remembered across other-filter changes and later reappearance',async()=>{
  const {f,request,dom,opened}=await nativeQueueFixture();
  await f.api.handle(request);await finishQueue(f, undefined, {instructorCloses:true});
  const previous=baselineOf(f);
  const historic=dom.state.rows.shift();dom.state.search='older items hidden';
  f.fireAlarm('ta-worker:instance-a');assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'idle');
  assert.deepEqual(baselineOf(f),previous,'changing filter signature must preserve cumulative seen attempt history');
  dom.state.rows.push(historic);
  f.fireAlarm('ta-worker:instance-a');assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'idle');
  assert.deepEqual(opened,[],'a previously observed historical attempt must never become a fresh candidate');
});
await check('a failed settled reread cannot reuse an earlier readable FAC snapshot as the baseline',async()=>{
  const native=await nativeQueueFixture();const {f,request,dom,opened}=native;
  let reads=0;
  native.beforeRead=()=>{if(++reads===2){dom.state.loading=true;dom.render();}};
  await f.api.handle(request);
  const result=await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(result.state,'idle');assert.equal(result.reason,'retrying-fac-observation');
  assert.equal(baselineOf(f),undefined,'one good read followed by failed stabilization is not a complete observation');
  assert.deepEqual(opened,[]);assert.ok(f.alarms.has('ta-worker:instance-a'));
  native.beforeRead=null;dom.state.loading=false;
  f.fireAlarm('ta-worker:instance-a');assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'idle');
  assert.equal(baselineOf(f).length,49);assert.deepEqual(opened,[]);
});
await check('a failed final predispatch FAC read clears candidate and retries without losing the baseline',async()=>{
  const native=await nativeQueueFixture();const {f,request,dom,opened}=native;
  await f.api.handle(request);await finishQueue(f, undefined, {instructorCloses:true});
  const previous=baselineOf(f);
  dom.state.rows.push({url:url.replace('student_id=56','student_id=57'),courseCode:targetSections[5],title:'Week 9 - Submit Extra Credit Quiz Results'});
  native.beforeRead=()=>{
    if(f.storage.workerInstances[0].queueCandidate){dom.state.loading=true;dom.render();}
  };
  f.fireAlarm('ta-worker:instance-a');
  const result=await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(result.state,'idle',result.status);assert.equal(result.reason,'retrying-fac-observation');
  assert.equal(f.storage.workerInstances[0].queueCandidate,undefined);
  assert.deepEqual(baselineOf(f),previous);assert.deepEqual(opened,[]);assert.ok(f.alarms.has('ta-worker:instance-a'));
  native.beforeRead=null;dom.state.loading=false;
  f.fireAlarm('ta-worker:instance-a');assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'completed');
  assert.deepEqual(opened,[url.replace('student_id=56','student_id=57')]);
  assert.equal(f.rating.clicks,1);assert.equal(f.trigger.clicks,1);
});
// Separate real page-action fixtures preserve each attempt's editor and rubric.
// Reusing one editor would falsely report every later item as an existing draft.
async function backlogFixture({saved, rows=facRows(3), configure=()=>{}, previousPages,sections,facOptions={}}={}) {
  const native=await nativeQueueFixture(saved,{...facOptions,sections});
  const {f,dom,opened}=native;
  native.request.queuePolicy='existing-and-new';
  dom.state.rows=rows;dom.render();
  const pages=previousPages || new Map();
  const query=f.chrome.tabs.query;
  f.chrome.tabs.query=async options=>options?.url ? query(options) : [...f.tabs.values()].filter(tab=>options?.windowId===undefined||tab.windowId===options.windowId);
  const inject=f.chrome.scripting.executeScript;
  f.chrome.scripting.executeScript=async arg=>{
    const page=pages.get(arg.target.tabId);
    return page ? page.chrome.scripting.executeScript(arg) : inject(arg);
  };
  for(const [id,page] of pages) if(!page.fixtureInstructorClosed) f.tabs.set(id,page.tabs.get(id));
  f.chrome.tabs.create=async options=>{
    assert.equal(options.windowId,101,'A must only open attempts in its assigned window');
    const id=10+pages.size;
    const tab={id,windowId:101,url:options.url,status:'complete',title:'SpeedGrader'};
    const page=fixture();page.tabs.set(id,tab);configure(page,options.url);
    pages.set(id,page);f.tabs.set(id,tab);opened.push(options.url);
    return tab;
  };
  f.chrome.tabs.remove=async()=>assert.fail('draft tabs must remain open');
  f.fixturePages=pages;
  return Object.assign(native,{pages});
}
const counts=result=>JSON.parse(JSON.stringify(result.queueCounts));
const clickCount=(pages,control)=>[...pages.values()].reduce((sum,page)=>sum+(page[control].clicks||0),0);
await check('backlog opt-in drains existing eligible attempts across all sections then watches new arrivals without touching B',async()=>{
  const rows=facRows(6);
  rows.push({...facRows(1)[0],url:url.replace('student_id=56','student_id=9999'),title:'Week 9 - Discussion'});
  const {f,request,dom,pages,opened}=await backlogFixture({rows});
  const capabilities=(await f.api.handle({action:'workerWindows',ownerId:'account-a'})).capabilities;
  assert.equal(capabilities.queueBacklog,true);
  await f.api.handle(request);
  const first=await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(first.state,'idle',first.status);
  assert.deepEqual(counts(first),{pending:0,drafted:6,skipped:0,needsReview:0},JSON.stringify(f.storage.workerInstances[0].queueItems));
  assert.deepEqual(opened,rows.slice(0,6).map(row=>row.url));
  assert.deepEqual([...dom.state.selected].sort(),targetSections);
  assert.equal(clickCount(pages,'rating'),6);assert.equal(clickCount(pages,'trigger'),6);
  assert.equal(f.tabs.get(2).windowId,102);
  assert.equal((await f.api.handle({action:'workerStatus',ownerId:'account-a',instanceId:'instance-b'})).workers.length,0);
  assert.equal(first.queueItems,undefined,'attempt identities are private worker state');
  assert.ok(f.alarms.has('ta-worker:instance-a'),'drained backlog must keep watching');
  dom.state.rows.push({...facRows(1)[0],url:url.replace('student_id=56','student_id=7777')});
  for(let i=0;i<4;i++) f.fireAlarm('ta-worker:instance-a');
  const later=await finishQueue(f, undefined, {instructorCloses:true});
  assert.deepEqual(counts(later),{pending:0,drafted:7,skipped:0,needsReview:0});
  assert.equal(opened.length,7);assert.equal(clickCount(pages,'trigger'),7);
  for(const page of pages.values()) {assert.ok(page.body.innerText);assert.equal(page.finalGrade.value,'');}
  f.fireAlarm('ta-worker:instance-a');await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(opened.length,7,'stable rows must not repeat after drain');
});
await check('backlog skips existing grade and draft, isolates unreadable reports and uncertain generation, and continues remaining work',async()=>{
  const rows=facRows(5);
  const {f,request,pages,opened}=await backlogFixture({rows,configure(page,attempt){
    const index=rows.findIndex(row=>row.url===attempt);
    if(index===0) page.finalGrade.value='7';
    if(index===1) page.body.innerText='Instructor draft to preserve';
    if(index===2) page.reportDoc.querySelectorAll=()=>[element('Unverifiable report')];
    if(index===3) page.trigger.onclick=()=>{};
  }});
  await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(result.state,'idle',result.status);
  assert.deepEqual(counts(result),{pending:0,drafted:1,skipped:2,needsReview:2});
  assert.equal(opened.length,5);assert.equal(clickCount(pages,'rating'),2);assert.equal(clickCount(pages,'trigger'),2);
  assert.equal([...pages.values()][1].body.innerText,'Instructor draft to preserve');
  f.fireAlarm('ta-worker:instance-a');await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(clickCount(pages,'rating'),2);assert.equal(clickCount(pages,'trigger'),2,'uncertain generation is never retried');
});
await check('backlog discovers a trusted new arrival while earlier drafts remain pending',async()=>{
  const rows=facRows(3),fresh={...facRows(1)[0],url:url.replace('student_id=56','student_id=8888')};
  const native=await backlogFixture({rows});const {f,request,dom,opened,pages}=native;
  const create=f.chrome.tabs.create;
  f.chrome.tabs.create=async options=>{const result=await create(options);if(opened.length===1){dom.state.rows.push(fresh);dom.render();}return result;};
  await f.api.handle(request);let result=await finishQueue(f, undefined, {instructorCloses:true});
  f.fireAlarm('ta-worker:instance-a');result=await finishQueue(f, undefined, {instructorCloses:true});
  assert.deepEqual(counts(result),{pending:0,drafted:4,skipped:0,needsReview:0});
  assert.equal(new Set(opened).size,4);assert.equal(clickCount(pages,'trigger'),4);
});
await check('backlog pauses on authorization failure and resumes remaining work without redrafting prior attempts',async()=>{
  const native=await backlogFixture();const {f,request,pages,opened}=native;
  const create=f.chrome.tabs.create;
  f.chrome.tabs.create=async options=>{if(opened.length===1) f.setFetch(async()=>({ok:false}));return create(options);};
  await f.api.handle(request);const paused=await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(paused.state,'paused');assert.equal(clickCount(pages,'trigger'),1);
  f.setFetch(async()=>({ok:true,json:async()=>({...f.storage.dedicatedWorkflowWindows[0]})}));
  f.chrome.tabs.create=create;
  for(const [id,page] of pages)if(!page.fixtureInstructorClosed){f.tabs.delete(id);page.fixtureInstructorClosed=true;}
  await f.api.handle(request);const resumed=await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(resumed.state,'idle',resumed.status);
  assert.equal(clickCount(pages,'trigger'),2);assert.equal(resumed.queueCounts.needsReview,1);assert.equal(new Set(opened).size,3);
});
await check('backlog worker recreation preserves completed drafts and accepts only genuinely unseen arrivals',async()=>{
  const original=await backlogFixture();await original.f.api.handle(original.request);await finishQueue(original.f, undefined, {instructorCloses:true});
  const saved=structuredClone(original.f.storage);
  const restored=await backlogFixture({saved,previousPages:original.pages});
  restored.f.fireAlarm('ta-worker:instance-a');let result=await finishQueue(restored.f, undefined, {instructorCloses:true});
  assert.equal(result.state,'idle',result.status);assert.equal(restored.opened.length,0);
  restored.dom.state.rows.push({...facRows(1)[0],url:url.replace('student_id=56','student_id=9998')});
  restored.f.fireAlarm('ta-worker:instance-a');result=await finishQueue(restored.f, undefined, {instructorCloses:true});
  assert.equal(result.state,'idle');assert.equal(clickCount(restored.pages,'trigger'),4);assert.equal(restored.opened.length,1);
});
await check('backlog pause after rubric resumes its one unfinished draft before remaining items',async()=>{
  const {f,request,pages,opened}=await backlogFixture();
  const inject=f.chrome.scripting.executeScript;let paused=false;
  f.chrome.scripting.executeScript=async arg=>{
    const result=await inject(arg);
    if(!paused && arg.args?.[1]==='rubricFromReport') {paused=true;await f.api.handle({action:'workerPause',ownerId:'account-a',instanceId:'instance-a'});}
    return result;
  };
  await f.api.handle(request);assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'paused');
  assert.equal(clickCount(pages,'rating'),1);assert.equal(clickCount(pages,'trigger'),0);
  await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
  assert.deepEqual(counts(result),{pending:0,drafted:3,skipped:0,needsReview:0});
  assert.equal(opened.length,3);assert.equal(clickCount(pages,'rating'),3);assert.equal(clickCount(pages,'trigger'),3);
});
await check('backlog temporary disappearance and duplicate rows never lose or duplicate eligible work',async()=>{
  const rows=facRows(3),missing=rows[1];
  const {f,request,pages,opened,dom}=await backlogFixture({rows});
  const create=f.chrome.tabs.create;
  f.chrome.tabs.create=async options=>{const tab=await create(options);if(opened.length===1){dom.state.rows=rows.filter(row=>row!==missing);dom.render();}return tab;};
  await f.api.handle(request);await finishQueue(f, undefined, {instructorCloses:true});assert.equal(clickCount(pages,'trigger'),2);
  dom.state.rows.push(missing,missing);dom.render();f.fireAlarm('ta-worker:instance-a');
  const result=await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(result.state,'idle');assert.equal(clickCount(pages,'trigger'),3);assert.equal(new Set(opened).size,3);
});
await check('backlog repeated explicit start and simultaneous alarm callbacks cannot dispatch twice',async()=>{
  const {f,request,pages,opened}=await backlogFixture();
  const results=await Promise.allSettled([f.api.handle(request),f.api.handle(request)]);
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  for(let i=0;i<8;i++) f.fireAlarm('ta-worker:instance-a');
  await finishQueue(f, undefined, {instructorCloses:true});assert.equal(opened.length,3);assert.equal(clickCount(pages,'trigger'),3);
  await assert.rejects(f.api.handle(request));
});
await check('backlog recreation after reserved dispatch preserves uncertain attempt and continues other rows',async()=>{
  const original=await backlogFixture();const {f,request,pages}=original;
  const inject=f.chrome.scripting.executeScript;let paused=false;
  f.chrome.scripting.executeScript=async arg=>{const value=await inject(arg);if(!paused&&arg.args?.[1]==='rubricFromReport'){paused=true;await f.api.handle({action:'workerPause',ownerId:'account-a',instanceId:'instance-a'});}return value;};
  await f.api.handle(request);await finishQueue(f, undefined, {instructorCloses:true});assert.equal(clickCount(pages,'rating'),1);assert.equal(clickCount(pages,'trigger'),0);
  const saved=structuredClone(f.storage);saved.workerInstances[0].state='watching';saved.workerInstances[0].inFlight=true;
  // Model termination after the persisted reservation, before a settled replay result.
  delete saved.workerInstances[0].resumeToken;
  const restored=await backlogFixture({saved,previousPages:pages});restored.f.fireAlarm('ta-worker:instance-a');
  const result=await finishQueue(restored.f, undefined, {instructorCloses:true});
  assert.deepEqual(counts(result),{pending:0,drafted:2,skipped:0,needsReview:1});
  assert.equal(clickCount(pages,'rating'),3);assert.equal(clickCount(pages,'trigger'),2);
  assert.equal(pages.get(10).trigger.clicks,undefined,'uncertain reservation must not generate after recreation');
});
await check('backlog concurrent separately authorized instances reserve the same attempt at most once',async()=>{
  const record={ownerId:'account-a',workflowId:'workflow-a',instanceId:'instance-a',institutionId:'institution-a',institutionOrigin:'https://canvas.strayer.edu',dedicatedWindowSession:'window-session-a',windowId:101,tabId:1,url:'https://canvas.strayer.edu/',bindingToken:'chrome-session-a'};
  const other={...record,instanceId:'instance-b',windowId:404,tabId:5,dedicatedWindowSession:'window-session-b'};
  const native=await backlogFixture({rows:facRows(1),saved:{workerBindingToken:record.bindingToken,dedicatedWorkflowWindows:[record,other]}});
  const {f,request,pages}=native;let revision=0;
  f.setFetch(async raw=>({ok:true,json:async()=>new URL(raw).searchParams.get('instanceId')==='instance-b'?other:record}));
  const frames=f.chrome.webNavigation.getAllFrames;
  f.chrome.webNavigation.getAllFrames=async arg=>{const result=await frames(arg);if(arg.tabId===5)result[0].documentId+='-dual-'+revision;return result;};
  const reload=f.chrome.tabs.reload;f.chrome.tabs.reload=async id=>{if(id===5)revision++;await reload(3);};
  const create=f.chrome.tabs.create;f.chrome.tabs.create=async options=>{const tab=await create({...options,windowId:101});tab.windowId=options.windowId;return tab;};
  const requestB={...request,instanceId:'instance-b',windowId:404,tabId:5,dedicatedWindowSession:'window-session-b'};
  const starts=await Promise.allSettled([f.api.handle(request),f.api.handle(requestB)]);
  assert.equal(starts.filter(result=>result.status==='fulfilled').length,2,'distinct assigned windows may observe the shared FAC source independently');
  for(let i=0;i<500;i++){
    const state=await f.api.handle({action:'workerStatus',ownerId:'account-a'});
    if(state.workers.length===2&&state.workers.every(worker=>worker.state==='idle'))break;
    if(i===499)assert.fail('Concurrent backlog workers did not settle');
  }
  const status=await f.api.handle({action:'workerStatus',ownerId:'account-a'});
  assert.equal(status.workers.reduce((sum,worker)=>sum+worker.queueCounts.drafted,0),1);
  assert.equal(clickCount(pages,'rating'),1);assert.equal(clickCount(pages,'trigger'),1);
});
await check('backlog new attempts wait for provisional pending URLs before strict scope and grading',async()=>{
  for(const blank of [undefined,'about:blank']) {
    const {f,request,pages,opened}=await backlogFixture();
    const create=f.chrome.tabs.create,get=f.chrome.tabs.get,inject=f.chrome.scripting.executeScript;
    const pending=new Map();
    f.chrome.tabs.create=async options=>{
      const tab=await create(options);pending.set(tab.id,{url:options.url,reads:0});
      tab.url=blank;tab.pendingUrl=options.url;tab.status='loading';return {...tab};
    };
    f.chrome.tabs.get=async id=>{
      const tab=await get(id),target=pending.get(id);
      if(target&&++target.reads===3){tab.url=target.url;delete tab.pendingUrl;tab.status='complete';}
      return tab;
    };
    f.chrome.scripting.executeScript=async arg=>{
      const tab=f.tabs.get(arg.target.tabId);
      if(pending.has(tab?.id))assert.equal(tab.pendingUrl,undefined,'attempt DOM must never be injected before committed URL');
      return inject(arg);
    };
    await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
    assert.deepEqual(counts(result),{pending:0,drafted:3,skipped:0,needsReview:0},JSON.stringify(f.storage.workerInstances[0].queueItems));
    assert.equal(opened.length,3);assert.equal(clickCount(pages,'rating'),3);assert.equal(clickCount(pages,'trigger'),3);
  }
});
await check('backlog preserves wrong-window redirected or unrelated pending new attempts before all mutations',async()=>{
  for(const failure of ['window','committed-other','pending-other']) {
    const {f,request,pages}=await backlogFixture();const create=f.chrome.tabs.create;
    f.chrome.tabs.create=async options=>{
      const tab=await create(options);tab.status='loading';tab.pendingUrl=options.url;
      if(failure==='window')tab.windowId=404;
      if(failure==='committed-other')tab.url='https://canvas.strayer.edu/courses/12/gradebook/speed_grader?assignment_id=34&student_id=999999';
      if(failure==='pending-other'){tab.url='about:blank';tab.pendingUrl='https://example.org/unrelated';}
      return {...tab};
    };
    await f.api.handle(request);const result=await finishQueue(f);
    assert.deepEqual(counts(result),{pending:2,drafted:0,skipped:0,needsReview:1},JSON.stringify(f.storage.workerInstances[0].queueItems));
    assert.equal(result.reason,'waiting-assignment-closure');assert.equal(pages.size,1,'The held first attempt prevents all later openings');
    assert.equal(clickCount(pages,'rating'),0);assert.equal(clickCount(pages,'trigger'),0);
  }
});
await check('queue preparation requires authenticated assignment and only opens exact FAC on explicit request',async()=>{
  const {f,request}=await queueFixture();let opens=0;
  f.chrome.windows={get:async id=>({id,type:'normal'})};
  f.chrome.tabs.query=async options=>[...f.tabs.values()].filter(tab=>options?.windowId===undefined || tab.windowId===options.windowId);
  f.chrome.tabs.create=async options=>{opens++;const tab={id:20,windowId:options.windowId,url:options.url,status:'complete'};f.tabs.set(20,tab);return tab;};
  const prepare={...request,action:'workerPrepareQueue'};
  assert.equal((await f.api.handle(prepare)).queueTab.id,3);assert.equal(opens,0);
  await assert.rejects(f.api.handle({...prepare,ownerId:'account-b'}));
  await assert.rejects(f.api.handle({...prepare,bindingToken:'stale'}));
  f.tabs.delete(3);
  await f.api.handle({action:'workerWindows',ownerId:'account-a'});
  await f.api.handle({action:'workerStatus',ownerId:'account-a'});
  assert.equal(opens,0,'passive lists and status cannot create queue tabs');
  const results=await Promise.allSettled([f.api.handle(prepare),f.api.handle(prepare)]);
  assert.equal(results.filter(value=>value.status==='fulfilled').length,1);assert.equal(opens,1);
  assert.equal((await f.api.handle(prepare)).queueTab.id,20);assert.equal(opens,1);
  assert.equal(f.tabs.get(20).url,facUrl);assert.equal(f.storage.workerInstances,undefined);
  assert.equal(f.rating.clicks,undefined);assert.equal(f.trigger.clicks,undefined);
});
await check('queue preparation waits for cold committed FAC URL and reuses pending exact tabs before immediate worker start',async()=>{
  for(const existing of [false,true]) {
    const {f,request}=await queueFixture();let opens=0,reads=0;
    f.chrome.windows={get:async id=>({id,type:'normal'})};
    f.chrome.tabs.query=async options=>[...f.tabs.values()].filter(tab=>options?.windowId===undefined || tab.windowId===options.windowId);
    f.tabs.delete(3);
    const pending={id:20,windowId:101,url:'about:blank',pendingUrl:facUrl,status:'loading'};
    if(existing)f.tabs.set(20,pending);
    f.chrome.tabs.create=async options=>{opens++;assert.equal(options.url,facUrl);f.tabs.set(20,pending);return {...pending};};
    const get=f.chrome.tabs.get;
    f.chrome.tabs.get=async id=>{
      if(id===20&&++reads===3){pending.url=facUrl;delete pending.pendingUrl;pending.status='loading';}
      return get(id);
    };
    const prepared=await f.api.handle({...request,action:'workerPrepareQueue'});
    assert.equal(prepared.queueTab.id,20);assert.equal(opens,existing?0:1);assert.ok(reads>=4);
    assert.equal(f.tabs.get(20).url,facUrl);assert.equal(f.tabs.get(20).pendingUrl,undefined);
    const started=await f.api.handle({...request,tabId:20});
    assert.notEqual(started.worker.reason,'scope-unavailable',started.worker.status);
    await f.api.handle({action:'workerStop',ownerId:'account-a',instanceId:'instance-a'});
    assert.equal(f.rating.clicks,undefined);assert.equal(f.trigger.clicks,undefined);
  }
});
await check('queue preparation times out pending navigation without reopening then reconciles its committed tab safely',async()=>{
  const {f,request}=await queueFixture();let opens=0;
  f.chrome.windows={get:async id=>({id,type:'normal'})};
  f.chrome.tabs.query=async options=>[...f.tabs.values()].filter(tab=>options?.windowId===undefined || tab.windowId===options.windowId);
  f.tabs.delete(3);
  const pending={id:20,windowId:101,pendingUrl:facUrl,status:'loading'};
  f.chrome.tabs.create=async()=>{opens++;f.tabs.set(20,pending);return {...pending};};
  const prepare={...request,action:'workerPrepareQueue'};
  await assert.rejects(f.api.handle(prepare),/not committed|timed out/);
  assert.equal(opens,1);assert.equal(f.storage.dedicatedWorkflowWindows[0].queueTabOpening,true);
  pending.url=facUrl;delete pending.pendingUrl;
  assert.equal((await f.api.handle(prepare)).queueTab.id,20);assert.equal(opens,1);
  assert.equal(f.storage.dedicatedWorkflowWindows[0].queueTabOpening,undefined);
});
await check('queue preparation preserves redirected moved or ambiguous pending tabs without returning a target',async()=>{
  for(const failure of ['redirect','pending-other','moved','ambiguous']) {
    const {f,request}=await queueFixture();let opens=0,reads=0;
    f.chrome.windows={get:async id=>({id,type:'normal'})};
    f.chrome.tabs.query=async options=>[...f.tabs.values()].filter(tab=>options?.windowId===undefined || tab.windowId===options.windowId);
    const target=f.tabs.get(3);target.pendingUrl=facUrl;target.status='loading';
    if(failure==='ambiguous')f.tabs.set(20,{id:20,windowId:101,pendingUrl:facUrl,status:'loading'});
    const get=f.chrome.tabs.get;
    f.chrome.tabs.get=async id=>{
      if(id===3&&++reads===1){
        if(failure==='redirect'){target.url='https://fac.strayer.edu/login';delete target.pendingUrl;}
        if(failure==='pending-other')target.pendingUrl='https://fac.strayer.edu/login';
        if(failure==='moved')target.windowId=404;
      }
      return get(id);
    };
    f.chrome.tabs.create=async()=>{opens++;throw Error('Must preserve existing browsing');};
    await assert.rejects(f.api.handle({...request,action:'workerPrepareQueue'}),/redirect|unrelated|moved|ambiguous/);
    assert.equal(opens,0);assert.equal(f.rating.clicks,undefined);assert.equal(f.trigger.clicks,undefined);
  }
});
const queueConfig=(changes={})=>({source:'strayer-needs-grading',courseCode:'ACC100',sections:'all',assignment:'weekly-extra-credit-quiz',weeks:[9],policy:'existing-and-new',...changes});
async function configuredBacklog(options={}) {
  const sections=['ACC100-002-1268','ACC100-004-1268'];
  const rows=facRows(3,sections);rows[1].title='Week 10 - Submit Extra Credit Quiz Results';
  const native=await backlogFixture({sections,rows,...options,configure(page,attempt){
    page.reportDoc.querySelectorAll=()=>[element(reportText.replace('CIS376:','ACC100:'))];
    options.configure?.(page,attempt);
  }});
  native.request.recipe.queue=queueConfig();
  native.authorize=(changes={})=>native.f.setFetch(async()=>({ok:true,json:async()=>({...native.f.storage.dedicatedWorkflowWindows[0],workflowVersion:1,queueConfig:queueConfig(),...changes})}));
  native.authorize();return native;
}
await check('configured backlog uses nondefault course and selected weeks in real native picker and report actions',async()=>{
  const {f,request,dom,pages,opened}=await configuredBacklog();
  await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
  assert.deepEqual(counts(result),{pending:0,drafted:2,skipped:0,needsReview:0},JSON.stringify(f.storage.workerInstances[0].queueItems));
  assert.deepEqual([...dom.state.selected].sort(),['ACC100-002-1268','ACC100-004-1268']);
  assert.deepEqual(opened,dom.state.rows.filter(row=>row.title.includes('Week 9')).map(row=>row.url));
  assert.equal(clickCount(pages,'rating'),2);assert.equal(clickCount(pages,'trigger'),2);
  assert.match(result.status,/ACC100/);
});
await check('configured backlog rejects a report from a different course while continuing verified reports',async()=>{
  const {f,request,pages}=await configuredBacklog({configure(page,attempt){if(attempt.endsWith('1000'))page.reportDoc.querySelectorAll=()=>[element(reportText)];}});
  await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
  assert.deepEqual(counts(result),{pending:0,drafted:1,skipped:0,needsReview:1});assert.equal(clickCount(pages,'trigger'),1);
});
await check('configured backlog refuses stale saved version or course configuration before dispatch and prevents resume widening',async()=>{
  for(const changes of [{workflowVersion:2},{queueConfig:queueConfig({courseCode:'CIS376'})},{queueConfig:queueConfig({weeks:[]})},{queueConfig:null}]){
    const native=await configuredBacklog();const {f,request,pages,opened}=native;native.authorize(changes);
    await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});assert.equal(result.state,'paused');assert.equal(opened.length,0);assert.equal(clickCount(pages,'trigger'),0);
    await assert.rejects(f.api.handle({...request,recipe:{...request.recipe,queue:queueConfig({weeks:[]})}}));
    native.authorize();await f.api.handle(request);assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).queueCounts.drafted,2);
  }
});
await check('configured queue recipe parsers agree on normalization and reject broad or malformed configuration',()=>{
  const companion=fixture().api.parseReplayRecipe;
  const base={title:'Configured queue',steps:['rubricFromReport','generateFeedback'].map(kind=>({kind,target:'Reviewed course quiz',timeSec:0})),queue:queueConfig()};
  for(const queue of [queueConfig(),queueConfig({courseCode:' acc100 ',weeks:[12,2,9]}),queueConfig({policy:'one-new',weeks:[]}),queueConfig({courseCode:'CIS110',sections:['033','030']})]){
    assert.deepEqual(JSON.parse(JSON.stringify(companion({...base,queue}))),parseRecordingRecipe({...base,queue}));
  }
  for(const sections of [[],['030','030'],['30'],[30],['000'],['1000'],[' 030'],['030',null],new Array(2),Object.assign(new Array(2),{0:'030'})]){
    const queue=queueConfig({sections});assert.throws(()=>companion({...base,queue}));assert.throws(()=>parseRecordingRecipe({...base,queue}));
  }
  for(const queue of [queueConfig({weeks:[9,9]}),queueConfig({weeks:[0]}),queueConfig({weeks:[100]}),queueConfig({weeks:['9']}),queueConfig({weeks:Array(100).fill(9)}),queueConfig({sections:'any'}),queueConfig({source:'canvas'}),queueConfig({assignment:'anything'}),queueConfig({courseCode:'CIS376|ACC100'}),queueConfig({unknown:true}),queueConfig({policy:'everything'})]){
    assert.throws(()=>companion({...base,queue}));assert.throws(()=>parseRecordingRecipe({...base,queue}));
  }
});
await check('configured queue resumes after recreation from alphabetized Chrome storage with exact policy and one generation per attempt',async()=>{
  const sorted=value=>Array.isArray(value)?value.map(sorted):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,sorted(value[key])])):value;
  const original=await configuredBacklog();const {f,request,pages}=original;
  const session=f.chrome.storage.session,get=session.get,set=session.set;
  session.get=async key=>sorted(await get(key));session.set=async value=>set(sorted(value));
  const inject=f.chrome.scripting.executeScript;let paused=false;
  f.chrome.scripting.executeScript=async arg=>{const result=await inject({...arg,args:sorted(arg.args)});if(!paused&&arg.args?.[1]==='rubricFromReport'){paused=true;await f.api.handle({action:'workerPause',ownerId:'account-a',instanceId:'instance-a'});}return sorted(result);};
  await f.api.handle(request);assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'paused');assert.equal(clickCount(pages,'trigger'),0);assert.equal(clickCount(pages,'rating'),1);
  const restored=await configuredBacklog({saved:sorted(structuredClone(f.storage)),previousPages:pages});
  await restored.f.api.handle(restored.request);const result=await finishQueue(restored.f, undefined, {instructorCloses:true});
  assert.deepEqual(counts(result),{pending:0,drafted:2,skipped:0,needsReview:0});assert.equal(clickCount(pages,'rating'),2);assert.equal(clickCount(pages,'trigger'),2);
});
await check('backlog transient observation failure preserves its opened tab until instructor closure and retains that item for review',async()=>{
  const native=await backlogFixture();const {f,request,pages,opened,dom}=native;
  native.beforeRead=()=>{if(opened.length===1){dom.state.loading=true;dom.render();}};
  await f.api.handle(request);const first=await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(first.state,'idle');assert.equal(first.reason,'retrying-fac-observation');assert.equal(opened.length,1);assert.equal(clickCount(pages,'trigger'),0);
  native.beforeRead=null;dom.state.loading=false;dom.render();f.fireAlarm('ta-worker:instance-a');
  const result=await finishQueue(f, undefined, {instructorCloses:true});assert.equal(result.queueCounts.drafted,2);assert.equal(result.queueCounts.needsReview,1);assert.equal(opened.length,3);assert.equal(clickCount(pages,'rating'),2);
});
await check('backlog preserves matching attempt already open in another window without opening or editing it',async()=>{
  const native=await backlogFixture({rows:facRows(1)});const {f,request,pages,opened}=native;
  const existing={id:30,windowId:102,url:facRows(1)[0].url,status:'complete'};f.tabs.set(30,existing);
  const query=f.chrome.tabs.query;
  f.chrome.tabs.query=async options=>options?.url?.includes('speed_grader') ? [existing] : query(options);
  await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
  assert.equal(result.queueCounts.needsReview,1);assert.equal(opened.length,0);assert.equal(clickCount(pages,'trigger'),0);assert.deepEqual(f.tabs.get(30),existing);
});
await (await import('./strayer-companion-assessment.test.mjs')).default({check,backlogFixture,facRows,queueConfig,finishQueue,counts});
await (await import('./strayer-companion-sections.test.mjs')).default({check,backlogFixture,facRows,queueConfig,finishQueue,counts,element,reportText});
await (await import('./strayer-companion-delivery-engine.test.mjs')).default({check,backlogFixture,facRows,queueConfig,finishQueue,counts});
await check('downloaded companion package exactly matches the reviewed extension source',async()=>{
  const zip=await JSZip.loadAsync(readFileSync(new URL('../public/strayer-companion.zip',import.meta.url)));
  const expected=readdirSync(new URL('./strayer-companion/',import.meta.url)).sort();
  assert.deepEqual(Object.keys(zip.files).sort(),expected);
  for(const name of expected) {
    const path=`tools/strayer-companion/${name}`;
    const working=readFileSync(new URL(`./strayer-companion/${name}`,import.meta.url));
    const packaged=await zip.file(name).async('nodebuffer');
    assert.deepEqual(packaged,working);
    assert.ok(!working.includes(13),`${name} must use canonical LF bytes on every platform`);
    // Apply the same clean filter used when Git writes this source to its index.
    // Comparing hashes avoids staging files while proving normalization is inert.
    const indexed=execFileSync('git',['hash-object',`--path=${path}`,'--stdin'],{input:working}).toString().trim();
    const shipped=execFileSync('git',['hash-object','--no-filters','--stdin'],{input:packaged}).toString().trim();
    assert.equal(shipped,indexed,`${name} ZIP must equal Git-normalized source`);
  }
  const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
  const bridge = await fixture().api.handle({ action: 'workerWindows' });
  assert.equal(manifest.version, process.env.COMPANION_EXPECTED_VERSION || '1.6.1');
  assert.equal(bridge.version, manifest.version);
  assert.equal(bridge.capabilities.queueDiscovery, true);
  assert.deepEqual(manifest.host_permissions.slice().sort(), [
    'https://canvas.strayer.edu/*', 'https://canvadocs.instructure.com/*',
    'https://fac.strayer.edu/*', 'https://teaching-assistant-pi.vercel.app/*'
  ].sort());
});
await (await import('./strayer-companion-runtime.test.mjs')).default({check,backlogFixture,facRows,finishQueue,counts,clickCount});
await (await import('./strayer-companion-queue-recovery.test.mjs')).default({check,backlogFixture,facRows,finishQueue,clickCount});
await (await import('./strayer-companion-fac-signin.test.mjs')).default({check,backlogFixture,facRows,finishQueue,clickCount});
await (await import('./strayer-companion-runtime-independent.test.mjs')).default({check,backlogFixture,facRows,finishQueue,counts,clickCount});
await import('./strayer-companion-windows.test.mjs');
await import('./strayer-companion-learner-identity.test.mjs');
await import('./strayer-companion-queue.test.mjs');
console.log(`${passed} executable companion regression checks passed.`);
