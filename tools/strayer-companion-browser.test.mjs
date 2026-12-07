import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const extension=path.resolve(process.env.EXTENSION||'');
assert.ok(process.env.EXTENSION&&existsSync(path.join(extension,'assignment-assessment.js')),'EXTENSION must be the unpacked reviewed package including assignment assessment');
const version=JSON.parse(readFileSync(path.join(extension,'manifest.json'),'utf8')).version;
const screenshot=readFileSync(new URL('./fixtures/strayer-lab-page.jpg',import.meta.url)).toString('base64');
const appOrigin='https://teaching-assistant-pi.vercel.app',canvasOrigin='https://canvas.strayer.edu',fac='https://fac.strayer.edu/grading/needs-grading';
const sections=['CIS376-001-1268','CIS376-002-1268'];
const rows=[{id:1000,title:'Week 9 - uCertify Lab'},{id:1001,title:'Week 9 - Submit Extra Credit Quiz Results'},{id:1002,title:'Week 9 - Written Assignment'}];
const attempt=id=>`${canvasOrigin}/courses/12/gradebook/speed_grader?assignment_id=34&student_id=${id}`;
const quizReport='REPORT CARD\n\nExample Learner\n\nCIS376: Example\nASSESSMENT Assessment TOPIC Week 9 - Extra Credit Quiz ASSESSMENT DATE 01 DEC 2026 TIME TAKEN 03 m Score Your Grade Correct Incorrect Unattempted 100% A 5 0 0 # LESSONS ITEMS CORRECT ACCURACY';
function facHtml(){return `<!doctype html><style>label{display:block}[hidden]{display:none!important}</style><main></main><script>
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
<a href="${canvasOrigin}/courses/12/assignments/34">${row.title}</a><select id="submission_to_view"><option value="2">Attempt 2</option></select>
<iframe id="submission-preview-iframe" src="${canvasOrigin}/preview/redirect/${id}"></iframe><iframe title="Rich Text Area" srcdoc="<body contenteditable='true'></body>"></iframe>
<label for="final">Grade out of 30</label><input id="final" disabled><table><tbody>${criteria.map((title,i)=>`<tr><td>${title}</td><td><button type="submit" data-criterion="${i}" data-points="${quiz?7:i?20:10}">${quiz?'Exemplary 5 correct. 7 to >4 pts':`Exemplary ${i?20:10} to >${i?10:5} pts`}</button></td>${quiz?'':`<td><button type="submit" data-criterion="${i}" data-points="${i?10:5}">Developing ${i?10:5} to >0 pts</button></td>`}<td><label for="score-${i}">Criterion Score</label><input id="score-${i}"></td></tr><tr><td colspan="4"><textarea aria-label="Criterion comment"></textarea></td></tr>`).join('')}</tbody></table>
<button id="fa-generate-feedback">Generate Feedback</button><button id="post">Submit</button><script>
window.__fixture={ratings:0,generations:0,posts:0};document.addEventListener('click',e=>{const button=e.target.closest('button');if(!button)return;if(button.matches('[data-criterion]')){window.__fixture.ratings++;document.querySelector('#score-'+button.dataset.criterion).value=button.dataset.points;button.setAttribute('aria-pressed','true');button.insertAdjacentHTML('beforeend','<span>Selected</span>');}if(button.id==='fa-generate-feedback'){window.__fixture.generations++;document.querySelector('iframe[title^="Rich Text Area"]').contentDocument.body.innerText='Verified native assignment feedback draft';}if(button.id==='post'){window.__fixture.posts++;fetch('/forbidden-post',{method:'POST'});}});</script>`;}
function reportHtml(id){return `<!doctype html><style>canvas{display:block;width:640px;height:900px}.textLayer{white-space:pre-wrap}</style><span id="numPages">of 1</span><div class="Pages"><div class="Page-container"><div class="Page PageComponent" data-pagenumber="0"><div class="Page-canvas-container"><canvas class="pageContainer" width="640" height="900"></canvas></div>${id===1001?`<div class="textLayer">${quizReport}</div>`:''}</div></div></div><img hidden src="data:image/jpeg;base64,${screenshot}" onload="document.querySelector('canvas').getContext('2d').drawImage(this,0,0)">`;}

let context;const denied=[],assessments=[];
try{
  context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:['--no-proxy-server','--disable-background-networking','--disable-extensions-except='+extension,'--load-extension='+extension]});
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.href===fac)return route.fulfill({status:200,contentType:'text/html',body:facHtml()});
    if(url.origin===canvasOrigin&&url.pathname==='/')return route.fulfill({status:200,contentType:'text/html',body:'<h1>Synthetic Canvas dashboard</h1>'});
    if(url.origin===canvasOrigin&&url.pathname.includes('/speed_grader'))return route.fulfill({status:200,contentType:'text/html',body:attemptHtml(Number(url.searchParams.get('student_id')))});
    if(url.origin===canvasOrigin&&url.pathname.startsWith('/preview/redirect/'))return route.fulfill({status:302,headers:{location:'https://canvadocs.instructure.com/sessions/'+url.pathname.split('/').at(-1)}});
    if(url.origin==='https://canvadocs.instructure.com'&&url.pathname.startsWith('/sessions/'))return route.fulfill({status:200,contentType:'text/html',body:reportHtml(Number(url.pathname.split('/').at(-1)))});
    if(url.origin===appOrigin&&url.pathname==='/')return route.fulfill({status:200,contentType:'text/html',body:'<h1>Synthetic signed-in workflow app</h1>'});
    if(url.origin===appOrigin&&url.pathname==='/api/recorded-grading-workflows/assess'){
      assert.equal(request.method(),'POST');assert.equal(request.headers()['x-workflow-owner'],'account-a');const payload=request.postDataJSON();assessments.push(payload);
      assert.equal(payload.rubric.length,2);assert.equal(payload.submission.source,'canvadocs-pages');assert.equal(payload.submission.text,'');assert.equal(payload.submission.pages.length,1);
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({assessment:{submissionFingerprint:payload.submission.fingerprint,ratings:payload.rubric.map((criterion,i)=>({criterionId:criterion.id,ratingId:'rating-'+i,evidence:'Page 1: The lab report shows eight completed tasks and two incomplete explanations.'}))}})});
    }
    denied.push(request.url());return route.abort('blockedbyclient');
  });
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const extensionId=new URL(worker.url()).host;
  const app=await context.newPage();await app.goto(appOrigin+'/');
  const config={source:'strayer-needs-grading',courseCode:'CIS376',sections:'all',assignment:'all-assignments',weeks:[],policy:'existing-and-new'};
  const created=await worker.evaluate(async({canvasOrigin,config})=>{
    const a=await chrome.windows.create({url:canvasOrigin+'/',type:'normal'}),b=await chrome.windows.create({url:canvasOrigin+'/',type:'normal'});
    const record={ownerId:'account-a',workflowId:'workflow-a',instanceId:'instance-a',institutionId:'institution-a',institutionOrigin:canvasOrigin,dedicatedWindowSession:'window-session-a',windowId:a.id,tabId:a.tabs[0].id,url:canvasOrigin+'/',bindingToken:'fixture-session'};
    await chrome.storage.session.set({workerBindingToken:record.bindingToken,dedicatedWorkflowWindows:[record]});
    const nativeFetch=globalThis.fetch;globalThis.fetch=async(input,options)=>{const url=new URL(typeof input==='string'?input:input.url);if(url.pathname==='/api/recorded-grading-workflows'&&url.searchParams.has('probe'))return new Response(JSON.stringify({...record,workflowVersion:1,queueConfig:config}),{status:200,headers:{'Content-Type':'application/json'}});return nativeFetch(input,options);};
    return {record,b:b.id};
  },{canvasOrigin,config});
  const send=message=>app.evaluate(({extensionId,message})=>new Promise(resolve=>chrome.runtime.sendMessage(extensionId,message,resolve)),{extensionId,message});
  const before=await send({action:'workerWindows',ownerId:'account-a'});assert.equal(before.capabilities.generalAssignmentAssessment,true);
  const prepared=await send({...created.record,action:'workerPrepareQueue'});assert.ok(prepared.queueTab,prepared.error);
  const recipe={title:'All assignment rubric workflow',queue:config,steps:['rubricFromReport','generateFeedback'].map(kind=>({kind,target:'Reviewed assignment rubric',timeSec:0}))};
  const started=await send({...created.record,action:'workerStart',mode:'queue',queuePolicy:'existing-and-new',tabId:prepared.queueTab.id,key:fac,workflowVersion:1,recipe});assert.ok(started.worker,started.error);
  let result;const deadline=Date.now()+180000;
  while(Date.now()<deadline){const reply=await send({action:'workerStatus',ownerId:'account-a',instanceId:'instance-a'});result=reply.workers?.[0];if(result?.state==='idle'&&result.queueCounts?.drafted===3)break;if(result&&['blocked','paused','stopped'].includes(result.state))throw Error(JSON.stringify(result));await new Promise(resolve=>setTimeout(resolve,250));}
  assert.deepEqual(result?.queueCounts,{pending:0,drafted:3,skipped:0,needsReview:0},JSON.stringify(result));assert.equal(assessments.length,2);
  const grading=context.pages().filter(page=>page.url().includes('/speed_grader'));assert.equal(grading.length,3);
  for(const page of grading){const state=await page.evaluate(()=>({...window.__fixture,grade:document.querySelector('#final').value,draft:document.querySelector('iframe[title^="Rich Text Area"]').contentDocument.body.innerText,scores:[...document.querySelectorAll('input[id^="score-"]')].map(input=>input.value)}));assert.equal(state.generations,1);assert.equal(state.posts,0);assert.equal(state.grade,'');assert.ok(state.draft);assert.deepEqual(state.scores,page.url().includes('student_id=1001')?['7']:['10','10']);}
  const bTabs=await worker.evaluate(async windowId=>chrome.tabs.query({windowId}),created.b);assert.equal(bTabs.length,1);assert.equal(bTabs[0].url,canvasOrigin+'/');
  assert.equal(denied.filter(url=>url.includes('forbidden-post')).length,0);assert.equal((await send({action:'workerStatus',ownerId:'account-a',instanceId:'instance-b'})).workers.length,0);
  console.log(JSON.stringify({fixture:'packaged all-assignment Chromium flow',version,counts:result.queueCounts,assessments:assessments.length,postingActions:0,windowBUntouched:true,realAccountsUsed:0},null,2));
}finally{await context?.close();}
