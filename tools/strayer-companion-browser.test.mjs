import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const extension=path.resolve(process.env.EXTENSION||'');
assert.ok(process.env.EXTENSION&&existsSync(path.join(extension,'assignment-assessment.js')),'EXTENSION must be the unpacked reviewed package including assignment assessment');
const version=JSON.parse(readFileSync(path.join(extension,'manifest.json'),'utf8')).version;
assert.equal(version,process.env.COMPANION_EXPECTED_VERSION||'1.6.1','Verify the intended reviewed companion build');
const screenshot=readFileSync(new URL('./fixtures/strayer-lab-page.jpg',import.meta.url)).toString('base64');
const appOrigin='https://teaching-assistant-pi.vercel.app',canvasOrigin='https://canvas.strayer.edu',fac='https://fac.strayer.edu/grading/needs-grading';
const subsetScenario=process.env.COMPANION_BROWSER_SCENARIO==='sections';
const sections=subsetScenario?['CIS110-030-1268','CIS110-033-1268']:['CIS376-001-1268','CIS376-002-1268'];
const rows=subsetScenario?[
  {id:1000,section:sections[0],title:'Week 9 - uCertify Lab - Attempt 2',nativeTitle:'Week 9 - uCertify Lab',revision:'2'},
  {id:1001,section:sections[1],title:'Week 9 - Submit Extra Credit Quiz Results'},
  {id:1002,section:sections[0],title:'Week 9 - Written Assignment'},
  {id:1003,section:sections[1],title:'Final Project'},
  {id:1100,section:'CIS110-029-1268',title:'Week 9 - Out of scope lab'},
  {id:1101,section:'CIS376-001-1268',title:'Week 9 - Existing course lab'},
]:[{id:1000,title:'Week 9 - uCertify Lab'},{id:1001,title:'Week 9 - Submit Extra Credit Quiz Results'},{id:1002,title:'Week 9 - Written Assignment'}];
const attempt=id=>{const row=rows.find(row=>row.id===id);return `${canvasOrigin}/courses/12/gradebook/speed_grader?assignment_id=34&${row?.revision?'facAttempt='+row.revision+'&':''}student_id=${id}`;};
const quizReport=`REPORT CARD\n\nExample Learner\n\n${subsetScenario?'CIS110':'CIS376'}: Example\nASSESSMENT Assessment TOPIC Week 9 - Extra Credit Quiz ASSESSMENT DATE 01 DEC 2026 TIME TAKEN 03 m Score Your Grade Correct Incorrect Unattempted 100% A 5 0 0 # LESSONS ITEMS CORRECT ACCURACY`;
function facSelectedHtml(){return `<!doctype html><style>label{display:block}[hidden]{display:none!important}</style><main></main><script>
const rows=${JSON.stringify(rows)},wanted=${JSON.stringify(sections)},canvasOrigin=${JSON.stringify(canvasOrigin)},attempt=${attempt.toString()};
const inventory=['CIS110-029-1268',...wanted,'CIS110-034-1268','CIS376-001-1268','CIS376-002-1268'];
const state={open:false,selected:new Set([wanted[0],'CIS376-001-1268']),changes:0};window.__fixture=state;
function render(){const shown=state.selected.size?rows.filter(row=>state.selected.has(row.section)):rows;
const groups=['CIS110','CIS376'].map(code=>{const own=inventory.filter(x=>x.startsWith(code+'-'));return '<label class="course-group"><div><input type="checkbox" name="course" value="'+code+'">'+code+'</div><div>'+own.length+' sections</div></label>'+own.map(x=>'<label class="course-section"><div><input type="checkbox" value="'+x+'">'+x+'</div><div>4</div></label>').join('')}).join('');
const chips=['CIS110','CIS376'].flatMap(code=>{const own=inventory.filter(x=>x.startsWith(code+'-')),selected=own.filter(x=>state.selected.has(x));return selected.length===own.length?[code]:selected;});
document.querySelector('main').innerHTML='<div class="course-filter"><button class="action-menu--toggle'+(state.open?' active':'')+'">Courses</button><div '+(state.open?'':'hidden')+'>'+groups+'</div></div><div class="list--tags active-filter-list">'+chips.map(chip=>'<button>'+chip+'</button>').join('')+'</div><table><thead><tr>'+['','Name','Grade','Item','Prev','Submitted','Group','Tags',''].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+shown.map(row=>'<tr><td></td><td class="td-user td-learner"><button class="toggle-user">Example Learner <span class="fwn">'+row.section+'</span></button></td><td></td><td><a href="'+attempt(row.id)+'">'+row.title+'</a></td><td></td><td>Dec 7 at 1:00 PM</td><td></td><td></td><td></td></tr>').join('')+'</tbody></table><div class="tableSortable--pagination-wrapper"><span>'+shown.length+' results</span></div>';
for(const input of document.querySelectorAll('.course-filter input')){const own=input.name==='course'?inventory.filter(x=>x.startsWith(input.value+'-')):[input.value];input.checked=own.every(x=>state.selected.has(x));input.indeterminate=false;}}
document.addEventListener('click',e=>{if(e.target.matches('.course-filter .action-menu--toggle')){state.open=!state.open;render();}});
document.addEventListener('change',e=>{if(!e.target.matches('.course-filter input'))return;const input=e.target,own=input.name==='course'?inventory.filter(x=>x.startsWith(input.value+'-')):[input.value];for(const x of own)input.checked?state.selected.add(x):state.selected.delete(x);state.changes++;render();});render();</script>`;}
function facHtml(){if(subsetScenario)return facSelectedHtml();return `<!doctype html><style>label{display:block}[hidden]{display:none!important}</style><main></main><script>
const wanted=${JSON.stringify(sections)},rows=${JSON.stringify(rows)},attempt=${attempt.toString()},canvasOrigin=${JSON.stringify(canvasOrigin)};
const state={open:false,selected:new Set(),changes:0};window.__fixture=state;
function render(){const inventory=['CIS110-001-1268',...wanted],correct=wanted.every(x=>state.selected.has(x))&&state.selected.size===wanted.length;
document.querySelector('main').innerHTML='<div class="course-filter"><button class="action-menu--toggle'+(state.open?' active':'')+'">Courses</button><div '+(state.open?'':'hidden')+'>'+['CIS110','CIS376'].map(code=>{const own=inventory.filter(x=>x.startsWith(code+'-'));return '<label class="course-group"><div><input type="checkbox" name="course" value="'+code+'">'+code+'</div><div>'+own.length+' sections</div></label>'+own.map(x=>'<label class="course-section"><div><input type="checkbox" value="'+x+'">'+x+'</div><div>3</div></label>').join('')}).join('')+'</div></div><ul class="list--tags active-filter-list">'+['CIS110','CIS376'].filter(code=>inventory.some(x=>x.startsWith(code+'-')&&state.selected.has(x))).map(code=>'<li><button>'+code+'</button></li>').join('')+'</ul><table><thead><tr>'+['','Name','Grade','Item','Prev','Submitted','Group','Tags',''].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map((row,i)=>'<tr><td></td><td class="td-user td-learner"><button class="toggle-user">Example Learner <span class="fwn">'+(correct?wanted[i%wanted.length]:'CIS110-001-1268')+'</span></button></td><td></td><td><a href="'+attempt(row.id)+'">'+row.title+'</a></td><td></td><td>Dec 7 at 1:00 PM</td><td></td><td></td><td></td></tr>').join('')+'</tbody></table><div class="tableSortable--pagination-wrapper"><span>3 results</span></div>';
for(const input of document.querySelectorAll('.course-filter input')){const own=input.name==='course'?inventory.filter(x=>x.startsWith(input.value+'-')):[input.value];input.checked=own.every(x=>state.selected.has(x));input.indeterminate=own.some(x=>state.selected.has(x))&&!input.checked;}}
document.addEventListener('click',e=>{if(e.target.matches('.course-filter .action-menu--toggle')){state.open=!state.open;render();}});
document.addEventListener('change',e=>{if(!e.target.matches('.course-filter input'))return;const input=e.target,own=input.name==='course'?['CIS110-001-1268',...wanted].filter(x=>x.startsWith(input.value+'-')):[input.value];for(const x of own)input.checked?state.selected.add(x):state.selected.delete(x);state.changes++;render();});render();</script>`;}
function attemptHtml(id){const row=rows.find(row=>row.id===id),quiz=id===1001;
const criteria=quiz?['Number of correct quiz answers.']:['Completes required lab tasks','Documents and explains results'];
return `<!doctype html><style>iframe{width:600px;height:400px}button span{display:block}td{padding:8px}</style>
<nav><h2>Student navigation</h2><button>Previous student</button><button><span>EL</span><span>Example Learner</span></button><button>Next student</button></nav>
<a href="${canvasOrigin}/courses/12/assignments/34">${row.nativeTitle||row.title}</a><select id="submission_to_view"><option value="${row.revision||'2'}">Attempt ${row.revision||'2'}</option></select>
<iframe id="submission-preview-iframe" src="${canvasOrigin}/preview/redirect/${id}"></iframe><iframe title="Rich Text Area" srcdoc="<body contenteditable='true'></body>"></iframe>
<label for="final">Grade out of 30</label><input id="final" disabled><table><tbody>${criteria.map((title,i)=>`<tr><td>${title}</td><td><button type="submit" data-criterion="${i}" data-points="${quiz?7:i?20:10}">${quiz?'Exemplary 5 correct. 7 to >4 pts':`Exemplary ${i?20:10} to >${i?10:5} pts`}</button></td>${quiz?'':`<td><button type="submit" data-criterion="${i}" data-points="${i?10:5}">Developing ${i?10:5} to >0 pts</button></td>`}<td><label for="score-${i}">Criterion Score</label><input id="score-${i}"></td></tr><tr><td colspan="4"><textarea aria-label="Criterion comment"></textarea></td></tr>`).join('')}</tbody></table>
<button id="fa-generate-feedback">Generate Feedback</button><button id="post">Submit</button><script>
window.__fixture={ratings:0,generations:0,posts:0};document.addEventListener('click',e=>{const button=e.target.closest('button');if(!button)return;if(button.matches('[data-criterion]')){window.__fixture.ratings++;document.querySelector('#score-'+button.dataset.criterion).value=button.dataset.points;button.setAttribute('aria-pressed','true');button.insertAdjacentHTML('beforeend','<span>Selected</span>');}if(button.id==='fa-generate-feedback'){window.__fixture.generations++;document.querySelector('iframe[title^="Rich Text Area"]').contentDocument.body.innerText='Verified native assignment feedback draft';}if(button.id==='post'){window.__fixture.posts++;fetch('/forbidden-post',{method:'POST'});}});</script>`;}
function reportHtml(id){return `<!doctype html><style>canvas{display:block;width:640px;height:900px}.textLayer{white-space:pre-wrap}</style><span id="numPages">of 1</span><div class="Pages"><div class="Page-container"><div class="Page PageComponent" data-pagenumber="0"><div class="Page-canvas-container"><canvas class="pageContainer" width="640" height="900"></canvas></div>${id===1001?`<div class="textLayer">${quizReport}</div>`:''}</div></div></div><img hidden src="data:image/jpeg;base64,${screenshot}" onload="document.querySelector('canvas').getContext('2d').drawImage(this,0,0)">`;}

let context,worker,record,otherRecord;const denied=[],assessments=[],requests=[];
const navigationDelayMs=350;
const configuration={source:'strayer-needs-grading',courseCode:subsetScenario?'CIS110':'CIS376',sections:subsetScenario?['030','033']:'all',assignment:'all-assignments',weeks:[],policy:'existing-and-new'};
const certificateDirectory=mkdtempSync(path.join(tmpdir(),'companion-assessment-fixture-'));
const key=path.join(certificateDirectory,'key.pem'),cert=path.join(certificateDirectory,'cert.pem');
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=companion-fixture.test'],{stdio:'ignore'});
const server=createServer({key:readFileSync(key),cert:readFileSync(cert)},async(request,response)=>{
  const url=new URL(request.url,'https://'+request.headers.host);
  requests.push({method:request.method,origin:url.origin,path:url.pathname});
  const reply=(status,body,contentType='text/html',headers={})=>{response.writeHead(status,{'Content-Type':contentType,'Cache-Control':'no-store',...headers});response.end(body);};
  try{
    if(url.href===fac)return reply(200,facHtml());
    if(url.origin===canvasOrigin&&url.pathname==='/')return reply(200,'<h1>Synthetic Canvas dashboard</h1>');
    if(url.origin===canvasOrigin&&url.pathname.includes('/speed_grader')){await new Promise(resolve=>setTimeout(resolve,navigationDelayMs));return reply(200,attemptHtml(Number(url.searchParams.get('student_id'))));}
    if(url.origin===canvasOrigin&&url.pathname.startsWith('/preview/redirect/'))return reply(302,'','text/html',{location:'https://canvadocs.instructure.com/sessions/'+url.pathname.split('/').at(-1)});
    if(url.origin==='https://canvadocs.instructure.com'&&url.pathname.startsWith('/sessions/'))return reply(200,reportHtml(Number(url.pathname.split('/').at(-1))));
    if(url.origin===appOrigin&&url.pathname==='/')return reply(200,'<h1>Synthetic signed-in workflow app</h1>');
    if(url.origin===appOrigin&&url.pathname==='/api/recorded-grading-workflows'&&url.searchParams.has('probe')){const existing=url.searchParams.get('instanceId')==='existing-376',saved=existing?otherRecord:record;return reply(saved?200:401,JSON.stringify(saved?{...saved,workflowVersion:1,queueConfig:existing?{...configuration,courseCode:'CIS376',sections:'all'}:configuration}:{}),'application/json');}
    if(url.origin===appOrigin&&url.pathname==='/api/recorded-grading-workflows/assess'){
      assert.equal(request.method,'POST');assert.equal(request.headers['x-workflow-owner'],'account-a');
      const chunks=[];for await(const chunk of request)chunks.push(chunk);const payload=JSON.parse(Buffer.concat(chunks).toString());assessments.push(payload);
      assert.equal(payload.rubric.length,2);assert.equal(payload.submission.source,'canvadocs-pages');assert.equal(payload.submission.text,'');assert.equal(payload.submission.pages.length,1);
      if(subsetScenario){assert.deepEqual(payload.queueConfig.sections,['030','033']);assert.ok(sections.includes(payload.attempt.section));}
      return reply(200,JSON.stringify({assessment:{submissionFingerprint:payload.submission.fingerprint,ratings:payload.rubric.map((criterion,i)=>({criterionId:criterion.id,ratingId:'rating-'+i,evidence:'Page 1: The lab report shows eight completed tasks and two incomplete explanations.'}))}}),'application/json');
    }
    denied.push(url.origin+url.pathname);return reply(404,'Synthetic fixture denied this request.');
  }catch(error){denied.push({path:url.pathname,error:error.message});return reply(500,JSON.stringify({error:error.message}),'application/json');}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
const sanitizeUrl=raw=>{try{const url=new URL(raw);return url.origin+url.pathname;}catch{return raw||null;}};
async function diagnostics(){
  const items=worker?await worker.evaluate(async()=>((await chrome.storage.session.get('workerInstances')).workerInstances||[]).flatMap(worker=>(worker.queueItems||[]).map(item=>({state:item.state,reason:item.reason})))).catch(error=>({error:error.message})):[];
  const tabs=worker?await worker.evaluate(async()=>Promise.all((await chrome.tabs.query({})).map(async tab=>({id:tab.id,windowId:tab.windowId,url:tab.url,pendingUrl:tab.pendingUrl,status:tab.status,frames:(await chrome.webNavigation.getAllFrames({tabId:tab.id}).catch(()=>[])).map(frame=>({frameId:frame.frameId,documentId:frame.documentId,url:frame.url,lifecycle:frame.documentLifecycle}))})))).catch(error=>({error:error.message})):[];
  const states=[];for(const page of context?.pages()||[]){states.push({url:sanitizeUrl(page.url()),state:await page.evaluate(()=>({readyState:document.readyState,title:document.title,filterChanges:window.__fixture?.changes,selectedCourseCount:window.__fixture?.selected?.size,ratings:window.__fixture?.ratings,generations:window.__fixture?.generations,posts:window.__fixture?.posts,rubricScoreCount:document.querySelectorAll('input[id^="score-"]').length,previewCount:document.querySelectorAll('#submission-preview-iframe').length,canvasCount:document.querySelectorAll('canvas').length})).catch(error=>({error:error.message}))});}
  return {navigationDelayMs,facServed:requests.filter(request=>request.origin+request.path===fac).length,assessments:assessments.length,items,requests,denied,tabs:Array.isArray(tabs)?tabs.map(tab=>({...tab,url:sanitizeUrl(tab.url),pendingUrl:sanitizeUrl(tab.pendingUrl),frames:tab.frames.map(frame=>({...frame,url:sanitizeUrl(frame.url)}))})):tabs,states};
}
try{
  // TLS host mapping covers extension-created first navigations as well as
  // renderer fetches, which Playwright context.route does not always intercept.
  context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,ignoreHTTPSErrors:true,args:['--ignore-certificate-errors','--no-proxy-server','--disable-quic','--host-resolver-rules=MAP * 127.0.0.1:'+port,'--disable-background-networking','--disable-extensions-except='+extension,'--load-extension='+extension]});
  worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const extensionId=new URL(worker.url()).host;
  const app=await context.newPage();await app.goto(appOrigin+'/');
  const config=configuration;
  const created=await worker.evaluate(async({canvasOrigin,config,subsetScenario,fac,appOrigin})=>{
    const a=await chrome.windows.create({url:canvasOrigin+'/',type:'normal'}),b=await chrome.windows.create({url:canvasOrigin+'/',type:'normal'});
    const record={ownerId:'account-a',workflowId:'workflow-a',instanceId:'instance-a',institutionId:'institution-a',institutionOrigin:canvasOrigin,dedicatedWindowSession:'window-session-a',windowId:a.id,tabId:a.tabs[0].id,url:canvasOrigin+'/',bindingToken:'fixture-session'};
    let otherRecord,existing;
    if(subsetScenario){
      const c=await chrome.windows.create({url:fac,type:'normal'});
      otherRecord={...record,instanceId:'existing-376',workflowId:'workflow-376',dedicatedWindowSession:'window-session-376',windowId:c.id,tabId:c.tabs[0].id,url:fac};
      existing={...otherRecord,appOrigin,key:fac,state:'idle',mode:'queue',queuePolicy:'existing-and-new',workflowVersion:1,reason:'waiting-new-submission',status:'Existing CIS376 monitor remains active.',updatedAt:1,recipe:{title:'Existing queue',steps:['rubricFromReport','generateFeedback'].map(kind=>({kind,target:'Reviewed assignment',timeSec:0})),queue:{...config,courseCode:'CIS376',sections:'all'}},queueItems:[{url:canvasOrigin+'/courses/12/gradebook/speed_grader?assignment_id=34&student_id=3900',state:'drafted',reason:'Prior draft preserved.'}]};
    }
    await chrome.storage.session.set({workerBindingToken:record.bindingToken,dedicatedWorkflowWindows:[record,...(otherRecord?[otherRecord]:[])],workerInstances:existing?[existing]:[]});
    return {record,b:b.id,otherRecord};
  },{canvasOrigin,config,subsetScenario,fac,appOrigin});
  record=created.record;otherRecord=created.otherRecord;
  if(otherRecord)await worker.evaluate(async({id,fac})=>{for(let check=0;check<100;check++){const tab=await chrome.tabs.get(id);if(tab.url===fac&&tab.status==='complete'&&!tab.pendingUrl)return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('Synthetic existing FAC tab did not commit.');},{id:otherRecord.tabId,fac});
  const send=message=>app.evaluate(({extensionId,message})=>new Promise(resolve=>chrome.runtime.sendMessage(extensionId,message,resolve)),{extensionId,message});
  const before=await send({action:'workerWindows',ownerId:'account-a'});assert.equal(before.capabilities.generalAssignmentAssessment,true);
  if(subsetScenario){assert.equal(before.capabilities.selectedFacSections,true);await worker.evaluate(()=>chrome.alarms.create('ta-worker:existing-376',{delayInMinutes:60,periodInMinutes:60}));}
  const oldBefore=subsetScenario?(await send({action:'workerStatus',ownerId:'account-a',instanceId:'existing-376'})).workers[0]:null;
  const oldTabs=subsetScenario?await worker.evaluate(async id=>(await chrome.tabs.query({windowId:id})).map(tab=>({id:tab.id,url:tab.url})),otherRecord.windowId):null;
  const prepared=await send({...created.record,action:'workerPrepareQueue'});assert.ok(prepared.queueTab,prepared.error);
  await worker.evaluate(windowId=>{
    globalThis.__draftFixtureLive=new Set();globalThis.__draftFixturePeak=0;globalThis.__draftFixtureLifecycle=[];
    const opened=tab=>{if(tab.windowId!==windowId||![tab.url,tab.pendingUrl].some(url=>url?.includes('/speed_grader'))||globalThis.__draftFixtureLive.has(tab.id))return;
      globalThis.__draftFixtureLive.add(tab.id);globalThis.__draftFixturePeak=Math.max(globalThis.__draftFixturePeak,globalThis.__draftFixtureLive.size);globalThis.__draftFixtureLifecycle.push({action:'open',tabId:tab.id,at:Date.now()});};
    chrome.tabs.onCreated.addListener(opened);chrome.tabs.onUpdated.addListener((id,change,tab)=>opened(tab));
    chrome.tabs.onRemoved.addListener(tabId=>{if(globalThis.__draftFixtureLive.delete(tabId))globalThis.__draftFixtureLifecycle.push({action:'instructor-close',tabId,at:Date.now()});});
  },record.windowId);
  const recipe={title:'All assignment rubric workflow',queue:config,steps:['rubricFromReport','generateFeedback'].map(kind=>({kind,target:'Reviewed assignment rubric',timeSec:0}))};
  const started=await send({...created.record,action:'workerStart',mode:'queue',queuePolicy:'existing-and-new',tabId:prepared.queueTab.id,key:fac,workflowVersion:1,recipe});assert.ok(started.worker,started.error);
  const draftEvidence=[];
  async function drained(expected){let result;const deadline=Date.now()+180000;
    while(Date.now()<deadline){
      const reply=await send({action:'workerStatus',ownerId:'account-a',instanceId:'instance-a'});result=reply.workers?.[0];
      assert.ok((await worker.evaluate(()=>globalThis.__draftFixturePeak))<=1,'A worker opened overlapping draft tabs');
      if(result&&['blocked','paused','stopped'].includes(result.state))throw Error(JSON.stringify(result));
      const held=await worker.evaluate(async()=>{const w=workers.get('instance-a');if(w?.state!=='idle'||w.reason!=='waiting-assignment-closure'||w.inFlight||watchBusy.has(w.instanceId))return null;
        const tabs=await chrome.tabs.query({windowId:w.windowId});const drafts=w.queueItems?.filter(item=>item.state==='drafted'&&tabs.some(tab=>tab.id===item.tabId))||[];
        if(drafts.length>1)throw Error('More than one preserved draft is open for this worker');return drafts[0]?{tabId:drafts[0].tabId,url:drafts[0].url}:null;});
      if(held){
        const page=context.pages().find(page=>page.url()===held.url);assert.ok(page,'The preserved draft remains open until the instructor closes it');
        const state=await page.evaluate(()=>({...window.__fixture,grade:document.querySelector('#final').value,draft:document.querySelector('iframe[title^="Rich Text Area"]').contentDocument.body.innerText,scores:[...document.querySelectorAll('input[id^="score-"]')].map(input=>input.value)}));
        assert.equal(state.generations,1);assert.equal(state.posts,0);assert.equal(state.grade,'');assert.ok(state.draft);
        assert.deepEqual(state.scores,held.url.includes('student_id=1001')?['7']:['10','10']);
        const modelCount=assessments.length,openCount=(await worker.evaluate(async windowId=>(await chrome.tabs.query({windowId})).filter(tab=>tab.url?.includes('/speed_grader')).length,record.windowId));
        assert.equal(openCount,1,'One draft is visible for this worker');
        await worker.evaluate(async()=>watchTick(workers.get('instance-a')));await new Promise(resolve=>setTimeout(resolve,250));
        assert.deepEqual(await worker.evaluate(()=>{const w=workers.get('instance-a');return {state:w.state,reason:w.reason,busy:watchBusy.has(w.instanceId)};}),{state:'idle',reason:'waiting-assignment-closure',busy:false});
        assert.equal(assessments.length,modelCount,'A held draft blocks all later model assessments');
        assert.equal((await worker.evaluate(async windowId=>(await chrome.tabs.query({windowId})).filter(tab=>tab.url?.includes('/speed_grader')).length,record.windowId)),1);
        assert.ok(!draftEvidence.some(item=>item.url===held.url),'Drafts are never opened or generated twice');
        draftEvidence.push({...held,state});
        // Explicit synthetic instructor action; the extension must preserve it.
        await worker.evaluate(tabId=>chrome.tabs.remove(tabId),held.tabId);
        await worker.evaluate(async()=>watchTick(workers.get('instance-a')));
      }
      if(result?.state==='idle'&&result.queueCounts?.pending===0&&['pending','drafted','skipped','needsReview','submitted'].reduce((sum,state)=>sum+(result.queueCounts[state]??0),0)===expected&&draftEvidence.length===expected)break;
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    assert.deepEqual(result?.queueCounts,{pending:0,drafted:expected,skipped:0,needsReview:0},JSON.stringify(result));return result;
  }
  let result=await drained(subsetScenario?4:3);
  if(subsetScenario){
    assert.equal(assessments.length,3);
    rows.push({id:1004,section:sections[1],title:'Week 10 - New uCertify Lab'},{id:1102,section:'CIS110-034-1268',title:'Week 10 - Excluded uCertify Lab'});
    await worker.evaluate(id=>new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{chrome.tabs.onUpdated.removeListener(updated);reject(Error('Synthetic FAC reload did not commit.'));},10000);
      function updated(tabId,change){if(tabId===id&&change.status==='complete'){clearTimeout(timer);chrome.tabs.onUpdated.removeListener(updated);resolve();}}
      chrome.tabs.onUpdated.addListener(updated);chrome.tabs.reload(id).catch(reject);
    }),prepared.queueTab.id);
    // The persisted watcher consumes a fresh native FAC render after its seeded backlog drains.
    await worker.evaluate(async()=>watchTick(workers.get('instance-a')));
    result=await drained(5);
    assert.deepEqual((await send({action:'workerStatus',ownerId:'account-a',instanceId:'existing-376'})).workers[0],oldBefore);
    assert.deepEqual(await worker.evaluate(async id=>(await chrome.tabs.query({windowId:id})).map(tab=>({id:tab.id,url:tab.url})),otherRecord.windowId),oldTabs);
  }
  assert.equal(assessments.length,subsetScenario?4:2);
  const grading=context.pages().filter(page=>page.url().includes('/speed_grader'));assert.equal(grading.length,0,'Only the fixture instructor closes each verified preserved draft');
  assert.deepEqual(draftEvidence.map(item=>Number(new URL(item.url).searchParams.get('student_id'))).sort(),subsetScenario?[1000,1001,1002,1003,1004]:[1000,1001,1002]);
  const lifecycle=await worker.evaluate(()=>({peak:globalThis.__draftFixturePeak,events:globalThis.__draftFixtureLifecycle}));assert.equal(lifecycle.peak,1);
  assert.deepEqual(lifecycle.events.map(event=>event.action),Array(draftEvidence.length).fill(['open','instructor-close']).flat());
  const bTabs=await worker.evaluate(async windowId=>chrome.tabs.query({windowId}),created.b);assert.equal(bTabs.length,1);assert.equal(bTabs[0].url,canvasOrigin+'/');
  assert.equal(denied.filter(url=>typeof url==='string'&&url.includes('forbidden-post')).length,0);assert.equal((await send({action:'workerStatus',ownerId:'account-a',instanceId:'instance-b'})).workers.length,0);
  console.log(JSON.stringify({fixture:subsetScenario?'packaged selected-section Chromium flow':'packaged all-assignment Chromium flow',version,navigationDelayMs,counts:result.queueCounts,assessments:assessments.length,preservedDraftsVerified:draftEvidence.length,ownedAssignmentTabPeak:lifecycle.peak,tabLifecycle:lifecycle.events,newArrivals:subsetScenario?1:0,facServed:requests.filter(request=>request.origin+request.path===fac).length,postingActions:0,windowBUntouched:true,existing376Untouched:subsetScenario,realAccountsUsed:0},null,2));
}catch(error){console.error(JSON.stringify({failure:error.message,diagnostics:await diagnostics()},null,2));throw error;}
finally{await context?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));if(path.resolve(certificateDirectory).startsWith(path.resolve(tmpdir())+path.sep))rmSync(certificateDirectory,{recursive:true,force:true});}
