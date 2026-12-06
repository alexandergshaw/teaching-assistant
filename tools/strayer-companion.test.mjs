import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseRecordingRecipe } from '../src/lib/recording-workflow.ts';
const source = readFileSync(new URL('./strayer-companion/worker.js', import.meta.url), 'utf8');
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
function fixture() {
  let external, bind, clock = 0, uuid = 0;
  const storage = {};
  const deferred = [];
  const body = element('', { isContentEditable: true });
  const rating = element('Exemplary 5 correct. 7 to >4 pts');
  const selected = element('Selected');
  const row = element('Number of correct quiz answers.', { queries: { button: [rating] } });
  const input = element('', { labels: [element('Criterion Score')], closestMap: { tr: row } });
  rating.onclick = () => { rating.queries = { span: [selected] }; input.value = '7'; };
  const trigger = element('Generate Feedback', { onclick() { body.innerText = 'A fresh feedback draft for Jane.'; } });
  const middle = element('JD\nJane Doe');
  const nav = element('', { queries: { h2: [element('Student navigation')], button: [element('Previous student'), middle, element('Next student')] } });
  const assignment = element('Week 9 - Submit Extra Credit Quiz Results', { href: 'https://canvas.strayer.edu/courses/12/assignments/34' });
  const reportSelf = {};
  const topWindow = {frames: [reportSelf]};
  const frame = element('', { src: 'https://canvas.strayer.edu/preview/redirect', contentWindow: reportSelf });
  const exact = element('Course details');
  const disclosure = element('Course details', { 'aria-expanded': 'false', 'aria-controls': 'details' });
  disclosure.onclick = () => { disclosure['aria-expanded'] = 'true'; };
  const top = {
    querySelectorAll(selector) { return ({ 'iframe#submission-preview-iframe': [frame], 'iframe[title^="Rich Text Area"]': [element('', {contentDocument: {body}})], input: [input], nav: [nav], 'a[href]': [assignment], 'body *': [exact], 'button[aria-expanded][aria-controls],summary': [disclosure], '[role="tab"][aria-controls]': [] })[selector] || []; },
    querySelector(selector) { return selector === 'button#fa-generate-feedback' ? trigger : null; },
    getElementById() { return element(); },
  };
  const reportDoc = { querySelectorAll() { return [element(reportText)]; } };
  const tabs = new Map([[1, { id: 1, url, title: 'SpeedGrader' }], [2, { id: 2, url: 'https://example.org/course', title: 'Generic course' }]]);
  let frames = [{ frameId: 10, parentFrameId: 0, url: preview, documentId: 'report-doc', frameType: 'sub_frame', documentLifecycle: 'active' }];
  let injectionMode;
  const context = vm.createContext({ URL, console, Set, crypto: { randomUUID: () => `test-key-${++uuid}` },
    getComputedStyle: () => ({ visibility: 'visible' }), Date: {now: () => clock}, setTimeout(fn) { clock += 250; for (const callback of deferred.splice(0)) callback(); fn(); },
    chrome: { action: {onClicked: {addListener(fn) {bind = fn;}}, async setBadgeText() {}},
      storage: {session: {async get(key) {return {[key]:storage[key]};}, async set(value) {Object.assign(storage,value);}, async remove(key) {delete storage[key];}}},
      tabs: {async query() {return [tabs.get(1)];}, async get(id) {if (!tabs.has(id)) throw Error('Missing tab'); return tabs.get(id);}, async update() {}},
      webNavigation: {async getAllFrames({tabId}) {return [{frameId:0,parentFrameId:-1,url:tabs.get(tabId).url,documentId:`top-doc-${tabId}`,frameType:'outermost_frame',documentLifecycle:'active'}, ...frames];}},
      scripting: {async executeScript({target, func, args}) {
        if (injectionMode === 'null') return [{frameId:0,documentId:target.documentIds[0],result:null}];
        if (injectionMode === 'wrong-document') return [{frameId:0,documentId:'replacement-document',result:{ok:true,value:'unexpected'}}];
        const isReport = target.documentIds[0] === 'report-doc';
        context.location = {href: isReport ? preview : tabs.get(target.tabId).url};
        context.document = isReport ? reportDoc : top;
        context.window = isReport ? reportSelf : topWindow;
        context.self = isReport ? reportSelf : topWindow;
        context.parent = topWindow;
        return [{frameId: isReport ? 10 : 0, documentId: target.documentIds[0], result: await func(...args)}];
      }}, runtime: {onMessageExternal: {addListener(fn) {external = fn;}}} },
  });
  vm.runInContext(source + '\nglobalThis.api = { handle, attemptKey, parseReport, pageAction, parseReplayRecipe };', context);
  const replay = steps => context.api.handle({action: 'replay', id: 1, key: context.api.attemptKey(url), recipe: {title: 'Quiz draft', steps: steps.map(kind => ({kind, target: 'Course details', timeSec: 0}))}});
  return {api: context.api, replay, bind, external, tabs, body, rating, input, trigger, middle, assignment, disclosure, exact, reportDoc, frame,
    setFrames(value) {frames = value;}, setInjection(value) {injectionMode = value;}, defer(fn) {deferred.push(fn);}, topWindow, reportSelf, storage };
}
let passed = 0;
async function check(name, run) { await run(); passed++; console.log('PASS ' + name); }
await check('parse actual multiline report and correct count', () => {const f = fixture(); assert.equal(f.api.parseReport(reportText).correct, 5); assert.equal(f.api.parseReport(reportText).name, 'Jane Doe');});
await check('reject duplicate report identity', () => assert.throws(() => fixture().api.parseReport(reportText + '\n' + reportText), /uniquely/));
await check('happy path selects numeric points distinct from count and creates stable draft', async () => {const f = fixture(); const result = await f.replay(['rubricFromReport', 'generateFeedback']); assert.match(result.status, /Fresh stable/); assert.equal(f.input.value, '7'); assert.equal(f.rating.clicks, 1); assert.equal(f.trigger.clicks, 1);});
await check('existing draft preserved before rubric mutation', async () => {const f = fixture(); f.body.innerText = 'Existing draft'; await assert.rejects(f.replay(['rubricFromReport']), /already has a draft/); assert.equal(f.rating.clicks, undefined);});
await check('mismatching rubric score preserved', async () => {const f = fixture(); f.input.value = '3'; await assert.rejects(f.replay(['rubricFromReport']), /disagrees/); assert.equal(f.input.value, '3'); assert.equal(f.rating.clicks, undefined);});
await check('wrong student blocks mutation', async () => {const f = fixture(); f.middle.innerText = 'AB Other Person'; await assert.rejects(f.replay(['rubricFromReport']), /student/); assert.equal(f.rating.clicks, undefined);});
await check('wrong assignment week blocks mutation', async () => {const f = fixture(); f.assignment.innerText = 'Week 8 - Submit Extra Credit Quiz Results'; await assert.rejects(f.replay(['rubricFromReport']), /week/);});
await check('nested frame cannot substitute for direct child', async () => {const f = fixture(); f.setFrames([{frameId:10,parentFrameId:2,url:preview}]); await assert.rejects(f.replay(['rubricFromReport']), /direct report frame/);});
await check('ambiguous direct frame stops replay', async () => {const f = fixture(); f.setFrames([{frameId:10,parentFrameId:0,url:preview},{frameId:11,parentFrameId:0,url:preview}]); await assert.rejects(f.replay(['rubricFromReport']), /unique direct/);});
await check('generation is terminal', async () => {const f = fixture(); await assert.rejects(f.replay(['generateFeedback','verify']), /final step/); assert.equal(f.trigger.clicks, undefined);});
await check('manual halts remaining mutations', async () => {const f = fixture(); const result = await f.replay(['manual','rubricFromReport']); assert.match(result.status,/Manual review/); assert.equal(f.rating.clicks,undefined);});
await check('verify requires exact text', async () => {const f = fixture(); f.exact.innerText = 'Course details changed'; await assert.rejects(f.replay(['verify']), /exact visible text/);});
await check('toolbar binding lists generic tab and replays disclosure', async () => {const f = fixture(); await f.bind(f.tabs.get(2)); const listed = await f.api.handle({action:'list'}); assert.equal(listed.tabs.length,2); const generic = listed.tabs.find(tab=>tab.id===2); const result = await f.api.handle({action:'replay',...generic,recipe:{title:'Details',steps:[{kind:'expand',target:'Course details',timeSec:0}]}}); assert.match(result.status,/Opened/); assert.equal(f.disclosure.clicks,1);});
await check('generic navigation invalidates binding', async () => {const f = fixture(); await f.bind(f.tabs.get(2)); const generic = (await f.api.handle({action:'list'})).tabs.find(tab=>tab.id===2); f.tabs.get(2).url = 'https://example.org/other'; await assert.rejects(f.api.handle({action:'replay',...generic,recipe:{title:'Details',steps:[{kind:'verify',target:'Course details',timeSec:0}]}}), /changed/);});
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
console.log(`${passed} executable companion regression checks passed.`);
