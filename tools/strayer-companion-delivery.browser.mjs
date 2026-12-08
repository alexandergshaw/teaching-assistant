// Synthetic loopback-only MV3 delivery. Shipped capability is verified; the
// disabled-runtime refusal is simulated only in the disposable worker VM.
// Run with --experimental-transform-types --experimental-loader ./src/tools/backlog/resolve-ts-hook.ts.
import assert from 'node:assert/strict';
import {readFileSync,existsSync,mkdtempSync,rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:https';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {advanceCanvasDelivery,parseCanvasDeliveryCommand} from '../src/lib/canvas-delivery-ledger.ts';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const extension=path.resolve(process.env.EXTENSION||'');
assert.ok(process.env.EXTENSION&&existsSync(path.join(extension,'canvas-delivery.js')),'EXTENSION must point to the reviewed unpacked extension with delivery helpers');
const version=JSON.parse(readFileSync(path.join(extension,'manifest.json'),'utf8')).version;
const appOrigin='https://teaching-assistant-pi.vercel.app',canvasOrigin='https://canvas.strayer.edu',fac='https://fac.strayer.edu/grading/needs-grading';
const ownerId='11111111-1111-4111-8111-111111111111',workflowId='22222222-2222-4222-8222-222222222222',instanceId='33333333-3333-4333-8333-333333333333';
const policy={kind:'canvas-assessment-and-comment',protocol:1,closeCompletedTabs:'automation-created-only'};
const configuration={source:'strayer-needs-grading',courseCode:'CIS376',sections:'all',assignment:'all-assignments',weeks:[],policy:'existing-and-new'};
const aliasFailure=process.env.COMPANION_DELIVERY_ALIAS_FAILURE||'';
const closeFailure=process.env.COMPANION_DELIVERY_CLOSE_FAILURE==='1';
assert.ok(['','api-alias-mismatch','duplicate-alias','changed-learner','learner-name-mismatch','report-attempt-mismatch'].includes(aliasFailure),'Unknown identity rejection scenario');
const sections=['CIS376-001-1268','CIS376-002-1268'];
const rows=[
  {id:1000,title:'Week 9 - uCertify Lab'},
  {id:1001,title:'Week 9 - Submit Extra Credit Quiz Results',quiz:true},
  {id:1002,title:'Week 9 - Previously Graded Lab',existing:true},
  {id:1003,title:'Week 9 - Uncertain Comment Lab',uncertain:true},
  {id:1004,title:'Week 9 - Written Assignment'},
  {id:1005,title:'Week 9 - Adopted Lab',adopted:true},
].map((row,i)=>({...row,assignmentId:34+i,section:sections[i%2]}));
const attempt=id=>`${canvasOrigin}/courses/12/gradebook/speed_grader?assignment_id=${rows.find(row=>row.id===id).assignmentId}&facAttempt=2&student_id=${id}`;
const aliasFor=id=>'aX9pQ'+id;
const mountedAttempt=id=>`${canvasOrigin}/courses/12/gradebook/speed_grader?student_id=${id===1000&&aliasFailure==='changed-learner'?1001:id}&anonymous_id=${aliasFor(id)}&facAttempt=2&assignment_id=${rows.find(row=>row.id===id).assignmentId}${id===1000&&aliasFailure==='duplicate-alias'?'&anonymous_id=differentAlias':''}`;
const rubricFor=row=>(row.quiz?['Number of correct quiz answers.']:['Completes required lab tasks','Documents and explains results']).map((description,i)=>({
  id:`criterion-native-${i}`,description,points:row.quiz?7:i?20:10,criterion_use_range:false,
  ratings:row.quiz?[{id:'rating-native-0-0',description:'Exemplary 5 correct.',points:7}]:[
    {id:`rating-native-${i}-0`,description:'Exemplary',points:i?20:10},{id:`rating-native-${i}-1`,description:'Developing',points:i?10:5}],
}));
const records=new Map(rows.map(row=>[row.id,{score:row.existing?18:null,rubricAssessment:null,comments:row.existing?[{id:7000,author_id:900,comment:'Existing instructor feedback',created_at:'2026-12-06T12:00:00Z'}]:[],assessmentWrites:0,commentWrites:0,ratings:0,generations:0}]));
const events=[],requests=[],denied=[],networkTrace=[],blockedForeign=[],modelCalls=[],ledger=new Map(),manualReleases=new Set();
const fixtureOrigins=new Set([appOrigin,canvasOrigin,'https://fac.strayer.edu','https://canvadocs.instructure.com']);
const isChromeNewTab=url=>/^chrome:\/\/(?:newtab|new-tab-page|new-tab-page-third-party)(?:\/|$)/.test(url||'');
function trustedChromeBackground(request){
  if(request.serviceWorker||request.navigation)return false;
  const traces=networkTrace.filter(trace=>trace.url===request.url);
  if(!traces.length)return false;
  return traces.every(trace=>{
    const sources=[trace.documentURL,...trace.stackURLs].filter(Boolean);
    return isChromeNewTab(trace.documentURL)&&isChromeNewTab(trace.targetURL)&&trace.type!=='Document'&&
      sources.every(url=>isChromeNewTab(url)||url.startsWith('chrome://resources/'))&&(!request.frameURL||isChromeNewTab(request.frameURL));
  });
}
const screenshot=readFileSync(new URL('./fixtures/strayer-lab-page.jpg',import.meta.url)).toString('base64');
const quizReport='REPORT CARD\n\nExample Learner\n\nCIS376: Example\nASSESSMENT Assessment TOPIC Week 9 - Extra Credit Quiz ASSESSMENT DATE 01 DEC 2026 TIME TAKEN 03 m Score Your Grade Correct Incorrect Unattempted 100% A 5 0 0 # LESSONS ITEMS CORRECT ACCURACY';
function facHtml(){
  const pending=rows.filter(row=>records.get(row.id).assessmentWrites===0);
  return `<!doctype html><style>label{display:block}[hidden]{display:none!important}</style><main></main><script>
const rows=${JSON.stringify(pending)},sections=${JSON.stringify(sections)},base=${JSON.stringify(canvasOrigin)};
let open=false;const selected=new Set();
function render(){const correct=sections.every(s=>selected.has(s))&&selected.size===sections.length;
document.querySelector('main').innerHTML='<div class="course-filter"><button class="action-menu--toggle'+(open?' active':'')+'">Courses</button><div '+(open?'':'hidden')+'>'+['CIS110','CIS376'].map(course=>{const own=course==='CIS110'?['CIS110-001-1268']:sections;return '<label class="course-group"><div><input type="checkbox" name="course" value="'+course+'">'+course+'</div><div>'+own.length+' sections</div></label>'+own.map(section=>'<label class="course-section"><div><input type="checkbox" value="'+section+'">'+section+'</div><div>6</div></label>').join('')}).join('')+'</div></div><ul class="list--tags active-filter-list">'+['CIS110','CIS376'].filter(course=>[...selected].some(s=>s.startsWith(course+'-'))).map(course=>'<li><button>'+course+'</button></li>').join('')+'</ul><table><thead><tr>'+['','Name','Grade','Item','Prev','Submitted','Group','Tags',''].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr><td></td><td class="td-user td-learner"><button class="toggle-user">Example Learner <span class="fwn">'+(correct?row.section:'CIS110-001-1268')+'</span></button></td><td></td><td><a href="'+base+'/courses/12/gradebook/speed_grader?assignment_id='+row.assignmentId+'&facAttempt=2&student_id='+row.id+'">'+row.title+'</a></td><td></td><td>Dec 7 at 1:00 PM</td><td></td><td></td><td></td></tr>').join('')+'</tbody></table><div class="tableSortable--pagination-wrapper"><span>'+rows.length+' results</span></div>';
for(const input of document.querySelectorAll('.course-filter input')){const own=input.name==='course'?(input.value==='CIS376'?sections:['CIS110-001-1268']):[input.value];input.checked=own.every(s=>selected.has(s));input.indeterminate=own.some(s=>selected.has(s))&&!input.checked;}}
document.addEventListener('click',e=>{if(e.target.matches('.action-menu--toggle')){open=!open;render();}});document.addEventListener('change',e=>{if(!e.target.matches('.course-filter input'))return;const input=e.target,own=input.name==='course'?(input.value==='CIS376'?sections:['CIS110-001-1268']):[input.value];for(const s of own)input.checked?selected.add(s):selected.delete(s);render();});render();</script>`;
}
function attemptHtml(row){
  const saved=records.get(row.id);
  return `<!doctype html><style>iframe{width:600px;height:400px}button span{display:block}td{padding:8px}</style>
<nav><h2>Student navigation</h2><button>Previous student</button><button>${row.id===1000?'<span aria-hidden="true">EL</span>…':'<span>EL</span><span>Example Learner</span>'}</button><button>Next student</button></nav>
<a href="${canvasOrigin}/courses/12/assignments/${row.assignmentId}">${row.title}</a>${row.id===1000?'':'<select id="submission_to_view"><option value="2">Attempt 2</option></select>'}
${row.id===1000?'<section>'+[90,91,92,93,94,95].map(file=>`<span><a href="${canvasOrigin}/courses/12/assignments/${row.assignmentId}/submissions/${row.id}/originality_report/attachment_${file}?attempt=${aliasFailure==='report-attempt-mismatch'?1:2}"><span aria-hidden="true">Report</span></a></span>`).join('')+'</section>':''}
<iframe id="submission-preview-iframe" src="${canvasOrigin}/preview/redirect/${row.id}"></iframe><iframe title="Rich Text Area" srcdoc="<body contenteditable='true'></body>"></iframe>
<label for="final">Grade out of ${row.quiz?7:30}</label><input id="final" disabled value="${saved.score??''}"><table><tbody>${rubricFor(row).map((criterion,i)=>`<tr><td>${criterion.description}</td>${criterion.ratings.map((rating,j)=>`<td><button type="submit" data-criterion="${i}" data-rating="${j}" data-points="${rating.points}">${row.quiz?'Exemplary 5 correct. 7 to &gt;4 pts':`${rating.description} ${rating.points} to &gt;${j?0:i?10:5} pts`}</button></td>`).join('')}<td><label for="score-${i}">Criterion Score</label><input id="score-${i}"></td></tr><tr><td colspan="4"><textarea aria-label="Criterion comment"></textarea></td></tr>`).join('')}</tbody></table>
<button type="button" id="fa-generate-feedback">Generate Feedback</button><button type="button" id="assessment-submit">Submit Assessment</button><button type="button" id="comment-submit">Submit Comment</button><div id="comments">${row.existing?'<div class="comment" data-submission-attempt="2">Existing instructor feedback<button aria-label="Delete comment: Existing instructor feedback">Delete</button></div>':''}</div>
<script>const id=${row.id};window.__fixture={ratings:0,generations:0,assessmentClicks:0,commentClicks:0};
window.addEventListener('load',()=>history.replaceState({},'',${JSON.stringify(mountedAttempt(row.id))}));
const body=()=>document.querySelector('iframe[title^="Rich Text Area"]').contentDocument.body;
const send=async(action,value={})=>{const r=await fetch('/fixture/native/'+id+'/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...value,nativeUrl:location.href})});if(!r.ok)throw Error('Synthetic native write refused');return r.json();};
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;
if(b.matches('[data-criterion]')){window.__fixture.ratings++;document.querySelector('#score-'+b.dataset.criterion).value=b.dataset.points;b.dataset.chosen='true';b.insertAdjacentHTML('afterbegin','<span class="css-r9cwls-screenReaderContent">Selected</span>');await send('rating',{criterion:Number(b.dataset.criterion),rating:Number(b.dataset.rating)});}
if(b.id==='fa-generate-feedback'){window.__fixture.generations++;body().innerText='Verified source-backed feedback for this synthetic submission.';await send('generate');}
if(b.id==='assessment-submit'){window.__fixture.assessmentClicks++;const selected=[...document.querySelectorAll('button[data-criterion][data-chosen="true"]')].map(b=>({criterion:Number(b.dataset.criterion),rating:Number(b.dataset.rating),points:Number(b.dataset.points)}));const receipt=await send('assessment',{selected});document.querySelector('#final').value=String(receipt.score);}
if(b.id==='comment-submit'){window.__fixture.commentClicks++;const receipt=await send('comment',{comment:body().innerText});body().innerText='';const item=document.createElement('div');item.className='comment';item.setAttribute('data-submission-attempt','2');const text=document.createElement('span');text.textContent=receipt.comment;const button=document.createElement('button');button.setAttribute('aria-label','Delete comment: '+receipt.comment);button.textContent='Delete';item.append(text,button);document.querySelector('#comments').append(item);}});</script>`;
}
const reportHtml=row=>`<!doctype html><style>canvas{display:block;width:640px;height:900px}.textLayer{white-space:pre-wrap}</style><span id="numPages">of 1</span><div class="Pages"><div class="Page-container"><div class="Page PageComponent" data-pagenumber="0"><div class="Page-canvas-container"><canvas class="pageContainer" width="640" height="900"></canvas></div>${row.quiz?`<div class="textLayer">${quizReport}</div>`:''}</div></div></div><img hidden src="data:image/jpeg;base64,${screenshot}" onload="document.querySelector('canvas').getContext('2d').drawImage(this,0,0)">`;

let context,worker,record;
const directory=mkdtempSync(path.join(tmpdir(),'companion-delivery-fixture-'));
execFileSync(process.env.OPENSSL_PATH||'openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',path.join(directory,'key.pem'),'-out',path.join(directory,'cert.pem'),'-days','1','-subj','/CN=companion-delivery-fixture.test'],{stdio:'ignore'});
const readBody=async request=>{const chunks=[];for await(const chunk of request)chunks.push(chunk);return JSON.parse(Buffer.concat(chunks).toString()||'{}');};
const server=createServer({key:readFileSync(path.join(directory,'key.pem')),cert:readFileSync(path.join(directory,'cert.pem'))},async(request,response)=>{
  const url=new URL(request.url,'https://'+request.headers.host);requests.push({method:request.method,origin:url.origin,path:url.pathname});
  const reply=(status,body,type='text/html; charset=utf-8',headers={})=>{response.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store',...headers});response.end(body);};
  const json=(body,status=200)=>reply(status,JSON.stringify(body),'application/json');
  try{
    if(url.pathname==='/favicon.ico')return reply(204,'');
    if(url.href===fac)return reply(200,facHtml());
    if(url.origin===canvasOrigin&&url.pathname==='/')return reply(200,'<h1>Synthetic Canvas dashboard</h1>');
    if(url.origin===canvasOrigin&&url.pathname==='/courses/12/gradebook/speed_grader'){
      const row=rows.find(row=>row.id===Number(url.searchParams.get('student_id')));assert.ok(row);events.push({action:'navigation',id:row.id,at:Date.now()});
      await new Promise(resolve=>setTimeout(resolve,350));return reply(200,attemptHtml(row));
    }
    if(url.origin===canvasOrigin&&url.pathname.startsWith('/preview/redirect/'))return reply(302,'','text/html',{location:'https://canvadocs.instructure.com/sessions/'+url.pathname.split('/').at(-1)});
    if(url.origin==='https://canvadocs.instructure.com'&&url.pathname.startsWith('/sessions/'))return reply(200,reportHtml(rows.find(row=>row.id===Number(url.pathname.split('/').at(-1)))));
    if(url.origin===canvasOrigin&&url.pathname.startsWith('/fixture/native/')){
      assert.equal(request.method,'POST');const [, , ,rawId,action]=url.pathname.split('/'),id=Number(rawId),row=rows.find(row=>row.id===id),saved=records.get(id);assert.ok(row&&!row.existing);const body=await readBody(request);
      assert.equal(body.nativeUrl,mountedAttempt(id),'Every actual native click must use the frozen mounted alias URL');
      if(action==='rating'){saved.ratings++;events.push({action,id});return json({ok:true});}
      if(action==='generate'){assert.equal(++saved.generations,1,'Generate Feedback must only be clicked once');events.push({action,id,at:Date.now()});return json({ok:true});}
      const entry=ledger.get(String(id));assert.ok(entry,'Native save requires a durable reservation');
      if(action==='assessment'){
        assert.equal(entry.phase,'reserve-assessment');assert.equal(++saved.assessmentWrites,1,'No duplicate assessment click');const rubric=rubricFor(row);assert.equal(body.selected.length,rubric.length);
        saved.rubricAssessment=Object.fromEntries(body.selected.map(choice=>{const criterion=rubric[choice.criterion],rating=criterion?.ratings[choice.rating];assert.ok(rating);assert.equal(choice.points,rating.points);return [criterion.id,{rating_id:rating.id,points:rating.points}];}));
        saved.score=body.selected.reduce((sum,choice)=>sum+choice.points,0);assert.equal(saved.score,row.quiz?7:20);events.push({action,id});return json({score:saved.score});
      }
      if(action==='comment'){
        assert.equal(entry.phase,'reserve-comment');assert.equal(++saved.commentWrites,1,'No duplicate comment click');assert.equal(body.comment,'Verified source-backed feedback for this synthetic submission.');
        const comment={id:9000+id,author_id:900,comment:body.comment,created_at:new Date().toISOString()};saved.comments.push(comment);events.push({action,id});return json(comment);
      }
      throw Error('Unknown native action');
    }
    if(url.origin===canvasOrigin&&url.pathname.startsWith('/api/')){
      assert.equal(request.method,'GET','The companion itself must use read-only Canvas APIs');
      if(url.pathname==='/api/v1/users/self/profile')return json({id:900,name:'Synthetic Instructor'});
      const learnerMatch=/^\/api\/v1\/courses\/12\/users\/(\d+)$/.exec(url.pathname);
      if(learnerMatch){const id=Number(learnerMatch[1]);assert.ok(rows.some(row=>row.id===id));return json({id,name:id===1000&&aliasFailure==='learner-name-mismatch'?'Other Learner':'Example Learner'});}
      const assignmentMatch=/^\/api\/v1\/courses\/12\/assignments\/(\d+)$/.exec(url.pathname);
      if(assignmentMatch){const row=rows.find(row=>row.assignmentId===Number(assignmentMatch[1]));assert.ok(row);return json({id:row.assignmentId,course_id:12,group_category_id:null,grade_group_students_individually:false,rubric:rubricFor(row)});}
      const match=/^\/api\/v1\/courses\/12\/assignments\/(\d+)\/submissions\/(\d+)$/.exec(url.pathname);
      if(match){const id=Number(match[2]),row=rows.find(row=>row.id===id),saved=records.get(id);assert.ok(row);assert.equal(row.assignmentId,Number(match[1]));events.push({action:'read-submission',id,afterAssessment:saved.assessmentWrites,afterComment:saved.commentWrites});
        return json({id:10000+id,assignment_id:row.assignmentId,user_id:id,anonymous_id:id===1000&&aliasFailure==='api-alias-mismatch'?'differentAlias':aliasFor(id),attempt:2,attachments:[90,91,92,93,94,95].map(id=>({id})),score:saved.score,rubric_assessment:saved.rubricAssessment,submission_comments:row.uncertain?[]:saved.comments,submission_history:[{attempt:2}]});}
      throw Error('Unknown Canvas read endpoint');
    }
    if(url.origin===appOrigin&&url.pathname==='/')return reply(200,'<h1>Synthetic signed-in workflow app</h1>');
    if(url.origin===appOrigin&&url.pathname==='/api/recorded-grading-workflows'&&url.searchParams.has('probe'))return json(record?{...record,workflowVersion:1,queueConfig:configuration,canvasDelivery:policy}:{},record?200:401);
    if(url.origin===appOrigin&&url.pathname==='/api/recorded-grading-workflows/assess'){
      assert.equal(request.method,'POST');assert.equal(request.headers['x-workflow-owner'],ownerId);const payload=await readBody(request);modelCalls.push(payload.attempt.key);
      assert.equal(payload.rubric.length,2,'Quiz rating must come from its numeric report, never the general model');assert.equal(payload.submission.source,'canvadocs-pages');assert.equal(payload.submission.pages.length,1);
      return json({assessment:{submissionFingerprint:payload.submission.fingerprint,ratings:payload.rubric.map((criterion,i)=>({criterionId:criterion.id,ratingId:'rating-'+i,evidence:'Page 1: The lab report shows eight completed tasks and two incomplete explanations.'}))}});
    }
    if(url.origin===appOrigin&&url.pathname==='/api/recorded-grading-workflows/canvas-delivery'){
      assert.equal(request.method,'POST');assert.equal(request.headers.origin,appOrigin);assert.equal(request.headers['x-workflow-owner'],ownerId);const raw=await readBody(request),input=parseCanvasDeliveryCommand(raw);
      for(const key of ['ownerId','workflowId','instanceId','windowId','bindingToken','dedicatedWindowSession','institutionId','institutionRevision'])assert.equal(input[key],record[key],key);
      assert.equal(input.workflowVersion,1);assert.equal(input.courseCode,configuration.courseCode);assert.ok(sections.includes(raw.section));assert.deepEqual(policy,{kind:'canvas-assessment-and-comment',protocol:1,closeCompletedTabs:'automation-created-only'});
      const id=JSON.parse(raw.attemptKey)[2],next=advanceCanvasDelivery(ledger.get(id),input);ledger.set(id,next);events.push({action:input.phase,id:Number(id)});return json({phase:next.phase});
    }
    denied.push({url:url.href,method:request.method});return reply(404,'Synthetic fixture denied this request.');
  }catch(error){denied.push({path:url.pathname,error:error.message});return json({error:error.message},500);}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;
try{
  const resolverRules=[...fixtureOrigins].map(origin=>'MAP '+new URL(origin).hostname+' 127.0.0.1:'+port).concat('MAP * ~NOTFOUND').join(', ');
  context=await chromium.launchPersistentContext(path.join(directory,'profile'),{channel:'chromium',headless:true,ignoreHTTPSErrors:true,args:['--ignore-certificate-errors','--no-proxy-server','--disable-quic','--disable-features=AutofillServerCommunication','--host-resolver-rules='+resolverRules,'--disable-background-networking','--disable-extensions-except='+extension,'--load-extension='+extension]});
  const tracePage=async page=>{
    const session=await context.newCDPSession(page);session.on('Network.requestWillBeSent',event=>{
      const stackURLs=[];let stack=event.initiator?.stack;while(stack){for(const frame of stack.callFrames||[])if(frame.url)stackURLs.push(frame.url);stack=stack.parent;}
      networkTrace.push({url:event.request.url,documentURL:event.documentURL,initiator:event.initiator?.type,stackURLs,targetURL:page.url(),frameId:event.frameId,type:event.type});
    });await session.send('Network.enable');
  };
  context.on('page',page=>{void tracePage(page).catch(error=>denied.push({error:'CDP attribution failed: '+error.message}));});
  await Promise.all(context.pages().map(tracePage));
  await context.route('**/*',async route=>{
    const request=route.request(),url=request.url();let origin;try{origin=new URL(url).origin;}catch{await route.abort();return;}
    if(fixtureOrigins.has(origin)||url.startsWith('data:')){await route.continue();return;}
    let frameURL,serviceWorker;try{frameURL=request.frame().url();}catch{}try{serviceWorker=request.serviceWorker()?.url();}catch{}
    blockedForeign.push({url,method:request.method(),frameURL,serviceWorker,navigation:request.isNavigationRequest()});await route.abort('blockedbyclient');
  });
  for(const page of context.pages())if(isChromeNewTab(page.url()))await page.goto('about:blank');
  const observe=page=>{const identify=url=>url.includes('/speed_grader')?Number(new URL(url).searchParams.get('student_id')):undefined;let id=identify(page.url());page.on('framenavigated',frame=>{if(frame===page.mainFrame())id=identify(frame.url())||id;});page.on('close',()=>{id=identify(page.url())||id;if(id){events.push({action:'close',id,ledgerPhase:ledger.get(String(id))?.phase,commentWrites:records.get(id)?.commentWrites});}});};context.on('page',observe);for(const page of context.pages())observe(page);
  worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');const extensionId=new URL(worker.url()).host;
  const app=await context.newPage();await app.goto(appOrigin+'/');
  const created=await worker.evaluate(async({ownerId,workflowId,instanceId,canvasOrigin,attempts})=>{
    const a=await chrome.windows.create({url:canvasOrigin+'/',type:'normal'}),b=await chrome.windows.create({url:canvasOrigin+'/',type:'normal'});
    const record={ownerId,workflowId,instanceId,institutionId:'strayer',institutionRevision:0,institutionOrigin:canvasOrigin,dedicatedWindowSession:'55555555-5555-4555-8555-555555555555',windowId:a.id,tabId:a.tabs[0].id,url:canvasOrigin+'/',bindingToken:'44444444-4444-4444-8444-444444444444'};
    const adopted=[];for(const url of attempts)adopted.push(await chrome.tabs.create({windowId:a.id,url,active:false}));
    await chrome.storage.session.set({workerBindingToken:record.bindingToken,dedicatedWorkflowWindows:[record],workerInstances:[]});return {record,b:b.id,adopted:adopted.map(tab=>tab.id)};
  },{ownerId,workflowId,instanceId,canvasOrigin,attempts:[attempt(1005)]});record=created.record;
  const send=message=>app.evaluate(({extensionId,message})=>new Promise(resolve=>chrome.runtime.sendMessage(extensionId,message,resolve)),{extensionId,message});
  const before=await send({action:'workerWindows',ownerId});assert.equal(before.capabilities.canvasAssessmentCommentDelivery,true,'Reviewed release must advertise receipt-verified delivery');assert.equal(before.capabilities.neverPosts,false);assert.equal(before.capabilities.draftByDefault,true);
  const prepared=await send({...record,action:'workerPrepareQueue'});assert.ok(prepared.queueTab,prepared.error);
  const command={...record,action:'workerStart',mode:'queue',queuePolicy:'existing-and-new',canvasDelivery:policy,tabId:prepared.queueTab.id,key:fac,workflowVersion:1,recipe:{title:'Synthetic receipt verified delivery',queue:configuration,steps:['rubricFromReport','generateFeedback'].map(kind=>({kind,target:'Reviewed assignment rubric',timeSec:0}))}};
  await worker.evaluate(()=>{workerCapabilities.canvasAssessmentCommentDelivery=false;});
  const refused=await send(command);assert.match(refused.error,/not enabled/i);assert.equal(events.filter(event=>['generate','assessment','comment'].includes(event.action)).length,0);
  // Disposable MV3 VM only. No source rewrite, live account, or persistent setting.
  await worker.evaluate(({windowId,closeFailure,preexisting})=>{
    workerCapabilities.canvasAssessmentCommentDelivery=true;
    globalThis.__deliveryFixtureRemovals=[];globalThis.__fixtureInstructorReleases=new Set();
    globalThis.__fixtureOwnedLive=new Set();globalThis.__fixtureOwnedPeak=0;globalThis.__fixtureOwnedLifecycle=[];
    const opened=tab=>{
      if(preexisting.includes(tab.id)||tab.windowId!==windowId||![tab.url,tab.pendingUrl].some(url=>url?.includes('/speed_grader'))||globalThis.__fixtureOwnedLive.has(tab.id))return;
      globalThis.__fixtureOwnedLive.add(tab.id);globalThis.__fixtureOwnedPeak=Math.max(globalThis.__fixtureOwnedPeak,globalThis.__fixtureOwnedLive.size);
      globalThis.__fixtureOwnedLifecycle.push({action:'open',tabId:tab.id,url:tab.pendingUrl||tab.url,at:Date.now()});
    };
    chrome.tabs.onCreated.addListener(opened);chrome.tabs.onUpdated.addListener((id,change,tab)=>opened(tab));
    chrome.tabs.onRemoved.addListener(tabId=>{
      const item=[...workers.values()].flatMap(worker=>worker.queueItems||[]).find(item=>item.tabId===tabId);
      globalThis.__fixtureOwnedLive.delete(tabId);
      globalThis.__fixtureOwnedLifecycle.push({action:'close',tabId,at:Date.now()});
      globalThis.__deliveryFixtureRemovals.push({tabId,url:item?.url,phase:item?.delivery?.phase,assessmentReceipt:Boolean(item?.delivery?.assessmentReceiptFingerprint),commentReceipt:Boolean(item?.delivery?.commentReceiptFingerprint),closeRequested:item?.delivery?.closeRequested,closeRemovalAcknowledged:item?.delivery?.closeRemovalAcknowledged,fixtureRelease:globalThis.__fixtureInstructorReleases.has(tabId),at:Date.now()});
    });
    if(closeFailure){const remove=chrome.tabs.remove;globalThis.__fixtureCloseFailures=0;chrome.tabs.remove=async id=>{
      const item=[...workers.values()].flatMap(worker=>worker.queueItems||[]).find(item=>item.tabId===id);
      if(!globalThis.__fixtureInstructorReleases.has(id)&&item?.url.includes('student_id=1004')&&globalThis.__fixtureCloseFailures++===0)throw Error('Synthetic Chrome close failure');
      return remove.call(chrome.tabs,id);
    };}
  },{windowId:record.windowId,closeFailure,preexisting:created.adopted});
  const start=await send(command);assert.ok(start.worker,start.error);
  let result;const deadline=Date.now()+180000;
  const lifecycleStates=['pending','drafted','skipped','needsReview','submitted'];
  while(Date.now()<deadline){
    result=(await send({action:'workerStatus',ownerId,instanceId})).workers?.[0];
    assert.ok((await worker.evaluate(()=>globalThis.__fixtureOwnedPeak))<=1,'A worker opened overlapping assignment tabs');
    if(result&&['paused','blocked','stopped'].includes(result.state))throw Error(JSON.stringify(result));
    const held=await worker.evaluate(async instanceId=>{
      const w=workers.get(instanceId);if(!w||w.inFlight||w.state!=='idle'||w.reason!=='waiting-assignment-closure'||watchBusy.has(w.instanceId))return null;
      const tabs=await chrome.tabs.query({windowId:w.windowId});
      const item=w.queueItems?.find(item=>['needsReview','skipped','submitted'].includes(item.state)&&tabs.some(tab=>tab.id===item.tabId));
      return item?{tabId:item.tabId,url:item.url,state:item.state}:null;
    },instanceId);
    if(held){
      const id=Number(new URL(held.url).searchParams.get('student_id'));
      assert.ok(!manualReleases.has(id),'A held assignment must never be reopened after its fixture release');
      const navigations=events.filter(event=>event.action==='navigation').length,writes=events.filter(event=>['rating','generate','assessment','comment'].includes(event.action)).length;
      await worker.evaluate(async instanceId=>watchTick(workers.get(instanceId)),instanceId);
      await new Promise(resolve=>setTimeout(resolve,350));
      const heldAgain=await worker.evaluate(instanceId=>{const w=workers.get(instanceId);return {state:w.state,reason:w.reason,busy:watchBusy.has(instanceId)};},instanceId);
      assert.deepEqual(heldAgain,{state:'idle',reason:'waiting-assignment-closure',busy:false},'Repeated ticks must return to the same persisted closure hold');
      assert.equal(events.filter(event=>event.action==='navigation').length,navigations,'An open held assignment must block the next attempt navigation');
      assert.equal(events.filter(event=>['rating','generate','assessment','comment'].includes(event.action)).length,writes,'An open held assignment must block later native actions');
      if(id===1005)assert.equal(held.tabId,created.adopted[0],'The worker must preserve and adopt the original manual tab ID');
      manualReleases.add(id);events.push({action:'fixture-instructor-close',id,at:Date.now()});
      await worker.evaluate(async tabId=>{globalThis.__fixtureInstructorReleases.add(tabId);await chrome.tabs.remove(tabId);},held.tabId);
      await worker.evaluate(async instanceId=>watchTick(workers.get(instanceId)),instanceId);
    }
    if(result?.state==='idle'&&result.queueCounts?.pending===0&&lifecycleStates.reduce((sum,state)=>sum+(result.queueCounts[state]??0),0)===rows.length&&
       (await worker.evaluate(()=>globalThis.__fixtureOwnedLive.size))===0)break;
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  assert.deepEqual(result?.queueCounts,{pending:0,drafted:0,skipped:1,needsReview:aliasFailure?2:1,submitted:aliasFailure?3:4,closed:(aliasFailure?2:3)-(closeFailure?1:0)},JSON.stringify(result));
  if(!aliasFailure)assert.equal(modelCalls.length,4);else{assert.ok(modelCalls.length>=3&&modelCalls.length<=4);assert.equal(new Set(modelCalls).size,modelCalls.length);assert.equal(records.get(1000).assessmentWrites,0);assert.equal(records.get(1000).commentWrites,0);assert.equal(ledger.has('1000'),false);}
  assert.equal(ledger.get('1003').phase,'reserve-comment');
  for(const id of [1000,1001,1004,1005].filter(id=>!aliasFailure||id!==1000)){const saved=records.get(id);assert.equal(saved.assessmentWrites,1);assert.equal(saved.commentWrites,1);assert.equal(saved.generations,1);assert.equal(saved.ratings,id===1001?1:2);assert.equal(ledger.get(String(id)).phase,'confirm-comment');assert.ok(events.some(event=>event.id===id&&event.action==='read-submission'&&event.afterAssessment===1&&event.afterComment===1));}
  assert.equal(records.get(1002).score,18);assert.equal(records.get(1002).comments[0].comment,'Existing instructor feedback');assert.equal(records.get(1002).generations,0);assert.equal(records.get(1002).assessmentWrites,0);assert.equal(records.get(1002).commentWrites,0);
  assert.equal(records.get(1003).assessmentWrites,1);assert.equal(records.get(1003).commentWrites,1,'Uncertain receipt follows a real synthetic write, not an optimistic editor-only change');
  const removals=await worker.evaluate(()=>globalThis.__deliveryFixtureRemovals),closedEvents=removals.filter(event=>!event.fixtureRelease);
  const closed=closedEvents.map(event=>Number(new URL(event.url).searchParams.get('student_id')));
  assert.deepEqual(closed,[1000,1001,1004].filter(id=>(!aliasFailure||id!==1000)&&(!closeFailure||id!==1004)));
  for(const event of closedEvents){assert.equal(event.phase,'both-confirmed','Closed tab lacks both durable confirmations');assert.equal(event.assessmentReceipt,true);assert.equal(event.commentReceipt,true);assert.equal(event.closeRequested,true);}
  if(closeFailure){const released=removals.find(event=>event.fixtureRelease&&Number(new URL(event.url).searchParams.get('student_id'))===1004);assert.ok(released);assert.notEqual(released.closeRemovalAcknowledged,true,'A manual close after a refused worker close cannot count as automatic closure');}
  assert.deepEqual([...manualReleases].sort((a,b)=>a-b),[...(aliasFailure?[1000]:[]),1002,1003,1005,...(closeFailure?[1004]:[])].sort((a,b)=>a-b));
  for(const [id,next] of [[1000,1001],[1001,1003],[1003,1004]]){
    const close=removals.find(event=>Number(new URL(event.url).searchParams.get('student_id'))===id),nextOpen=events.find(event=>event.action==='navigation'&&event.id===next);
    assert.ok(close&&nextOpen&&nextOpen.at>=close.at,'Each tracked owned or held attempt must close before the next attempt opens');
  }
  const adoptedClosure=removals.find(event=>Number(new URL(event.url).searchParams.get('student_id'))===1005),firstOwnedOpen=events.find(event=>event.id===1000&&event.action==='navigation');
  assert.ok(adoptedClosure&&firstOwnedOpen&&firstOwnedOpen.at>=adoptedClosure.at,'The sole preexisting adopted assignment must close before the worker opens another');
  assert.equal(events.filter(event=>event.action==='navigation'&&event.id===1005).length,1,'Adoption must preserve the original preexisting tab without another navigation');
  const lifecycle=await worker.evaluate(()=>({peak:globalThis.__fixtureOwnedPeak,events:globalThis.__fixtureOwnedLifecycle}));
  assert.equal(lifecycle.peak,1,'A worker may have at most one automation-created assignment tab open');
  for(const id of [1000,1001,1003,1004])assert.equal(events.filter(event=>event.action==='navigation'&&event.id===id).length,1,'No duplicate attempt opening');
  const remaining=await worker.evaluate(async()=>chrome.tabs.query({}));const remainingUrls=remaining.filter(tab=>tab.url?.includes('/speed_grader')).map(tab=>tab.url).sort();assert.deepEqual(remainingUrls,[]);assert.ok(remaining.some(tab=>tab.id===prepared.queueTab.id&&tab.url===fac));
  const bTabs=remaining.filter(tab=>tab.windowId===created.b);assert.equal(bTabs.length,1);assert.equal(bTabs[0].url,canvasOrigin+'/');
  const writes=events.filter(event=>['assessment','comment','close'].includes(event.action)).length;await worker.evaluate(async instanceId=>watchTick(workers.get(instanceId)),instanceId);assert.equal(events.filter(event=>['assessment','comment','close'].includes(event.action)).length,writes,'Repeated alarm must not repeat submitted or uncertain work');
  const unrelated=[...denied,...blockedForeign];const chromeBackground=unrelated.filter(trustedChromeBackground);assert.deepEqual(unrelated.filter(request=>!trustedChromeBackground(request)),[],'Unexpected app, extension or unattributed network traffic');
  console.log(JSON.stringify({fixture:'synthetic Chromium MV3 Canvas delivery',version,aliasFailure:aliasFailure||null,closeFailure,shippedCapabilityVerified:true,disabledRuntimeRefused:true,counts:result.queueCounts,closed,instructorReleasedHeldTabs:[...manualReleases],ownedAssignmentTabPeak:lifecycle.peak,ownedAssignmentTabLifecycle:lifecycle.events,modelCalls:modelCalls.length,ledgerPhases:Object.fromEntries([...ledger].map(([id,item])=>[id,item.phase])),blockedChromeBackground:chromeBackground.map(request=>({url:request.url,trace:networkTrace.filter(trace=>trace.url===request.url)})),windowBUntouched:true,realAccountsUsed:0},null,2));
}catch(error){
  const state=worker?await worker.evaluate(async()=>({workers:((await chrome.storage.session.get('workerInstances')).workerInstances||[]).map(worker=>({state:worker.state,reason:worker.reason,items:worker.queueItems?.map(item=>({url:item.url,state:item.state,reason:item.reason,automationTabOwner:item.automationTabOwner,delivery:item.delivery}))})),removals:globalThis.__deliveryFixtureRemovals,tabs:(await chrome.tabs.query({})).map(tab=>({id:tab.id,windowId:tab.windowId,url:tab.url,pendingUrl:tab.pendingUrl,status:tab.status}))})).catch(()=>null):null;
  console.error(JSON.stringify({failure:error.message,state,events,requests,denied,blockedForeign,foreignNetworkTrace:networkTrace.filter(trace=>!fixtureOrigins.has(new URL(trace.url).origin)),ledgerPhases:Object.fromEntries([...ledger].map(([id,item])=>[id,item.phase]))},null,2));throw error;
}finally{
  context?.removeAllListeners('page');for(const page of context?.pages()||[])page.removeAllListeners('close');await context?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  if(path.resolve(directory).startsWith(path.resolve(tmpdir())+path.sep)&&path.basename(directory).startsWith('companion-delivery-fixture-'))rmSync(directory,{recursive:true,force:true});
}
