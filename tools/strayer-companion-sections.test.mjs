import assert from 'node:assert/strict';
import {labPage} from './strayer-companion-assessment.test.mjs';
import {createFacDom} from './strayer-companion-filter.test.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const fac='https://fac.strayer.edu/grading/needs-grading';
const course='CIS110';
const wanted=['CIS110-030-1268','CIS110-033-1268'];
const inventory=[wanted[0],'CIS110-031-1268',wanted[1],'CIS376-001-1268','CIS376-002-1268'];
const attempt=(id,revision)=>{const url=new URL(`https://canvas.strayer.edu/courses/12/gradebook/speed_grader?assignment_id=34&student_id=${id}`);if(revision)url.searchParams.set('facAttempt',revision);url.searchParams.sort();return url.href;};
export default async function verifySections({check,backlogFixture,queueConfig,finishQueue,counts,element,reportText}){
  await check('selected sections resubmission suffix requires exact terminal numeric FAC revision',()=>{
    const context=vm.createContext({URL,URLSearchParams});vm.runInContext(readFileSync(new URL('./strayer-companion/submission-queue.js',import.meta.url),'utf8'),context);
    const title='Week 9 - uCertify Lab';
    assert.deepEqual(JSON.parse(JSON.stringify(context.facAssignmentIdentity(title+' - Attempt 2',attempt(3000,'2')))),{title,revision:'2'});
    for(const [suffix,revision] of [['2',undefined],['2','1'],['02','2'],['0','0'],['2','02']])assert.equal(context.facAssignmentIdentity(title+' - Attempt '+suffix,attempt(3000,revision)),null);
    assert.equal(context.facAssignmentIdentity(title+' - Attempt 2 extra',attempt(3000,'2')).title,title+' - Attempt 2 extra');
  });
  await check('selected sections native checkbox and section-chip contract handles empty partial mixed and already-correct selections',()=>{
    const context=vm.createContext({URL,URLSearchParams,Event,location:{href:fac}});vm.runInContext(readFileSync(new URL('./strayer-companion/submission-queue.js',import.meta.url),'utf8'),context);
    for(const selected of [[],[wanted[0]],[...inventory],wanted]){
      const dom=createFacDom({sections:inventory,selected,sectionChips:true,partialGroupIndeterminate:false,filterRows:true});context.document=dom.document;
      let result;
      for(let step=0;step<60;step++){context.document=dom.document;result=context.reconcileFacCourseFilter(fac,course,['030','033']);assert.equal(result.ok,true,result.error);if(result.value.ready)break;}
      assert.equal(result.value.ready,true);assert.deepEqual(Array.from(result.value.sections),wanted);assert.deepEqual([...dom.state.selected].sort(),wanted);
      assert.equal(dom.state.events.some(event=>event.type==='change'&&event.value===course),false);
      context.document=dom.document;const queue=context.readFacQueue(fac,wanted,course,false,['030','033']);assert.equal(queue.ok,true,queue.error);
      assert.ok(queue.value.rows.every(row=>wanted.includes(row.courseCode)));
    }
    for(const sections of [inventory.filter(value=>value!==wanted[1]),[...inventory,'CIS110-030-1270']]){
      const dom=createFacDom({sections,sectionChips:true,partialGroupIndeterminate:false,open:true});context.document=dom.document;
      const result=context.reconcileFacCourseFilter(fac,course,['030','033']);assert.equal(result.ok,false);assert.equal(dom.state.events.filter(event=>event.type==='change').length,0);
    }
  });
  async function selectedFixture({mutate,existing=true}={}){
    const rows=[
      {url:attempt(3000,'2'),courseCode:wanted[0],title:'Week 9 - uCertify Lab - Attempt 2'},
      {url:attempt(3001),courseCode:wanted[1],title:'Week 9 - Submit Extra Credit Quiz Results'},
      {url:attempt(3002),courseCode:wanted[0],title:'Final Project'},
      {url:attempt(3003),courseCode:wanted[1],title:'Week 9 - Written Assignment'},
      {url:attempt(3100),courseCode:'CIS110-031-1268',title:'Week 9 - uCertify Lab'},
      {url:attempt(3200),courseCode:'CIS376-001-1268',title:'Week 9 - uCertify Lab'},
    ];
    const record={ownerId:'account-a',workflowId:'workflow-a',instanceId:'instance-a',institutionId:'institution-a',institutionOrigin:'https://canvas.strayer.edu',dedicatedWindowSession:'window-session-a',windowId:101,tabId:1,url:'https://canvas.strayer.edu/',bindingToken:'chrome-session-a'};
    const old={...record,instanceId:'existing-376',windowId:404,tabId:5,key:fac,state:'idle',mode:'queue',queuePolicy:'existing-and-new',workflowVersion:1,reason:'waiting-new-submission',status:'Existing CIS376 monitor remains active.',updatedAt:1,recipe:{title:'Existing queue',steps:['rubricFromReport','generateFeedback'].map(kind=>({kind,target:'Reviewed assignment',timeSec:0})),queue:queueConfig({courseCode:'CIS376',assignment:'all-assignments',weeks:[]})},queueItems:[{url:attempt(3900),state:'drafted',reason:'Prior draft preserved.'}]};
    const native=await backlogFixture({rows,sections:inventory,saved:{workerBindingToken:record.bindingToken,dedicatedWorkflowWindows:[record],...(existing?{workerInstances:[old]}:{})},facOptions:{expectedSections:wanted,filterRows:true,sectionChips:true,partialGroupIndeterminate:false,resetSelected:[wanted[0],'CIS376-001-1268']},configure(page,url){
      const row=rows.find(row=>row.url===url);if(row&&!row.title.includes('Extra Credit')){page.lab=labPage(page,row.title.replace(/ - Attempt 2$/,''),{image:true});mutate?.(page,row);}else{
        page.reportDoc.querySelectorAll=()=>[element(reportText.replace('CIS376:','CIS110:'))];
      }
    }});
    const {f,request}=native;request.recipe.queue=queueConfig({courseCode:course,sections:['030','033'],assignment:'all-assignments',weeks:[]});request.appTabId=99;
    f.tabs.set(99,{id:99,windowId:999,url:'https://teaching-assistant-pi.vercel.app/',status:'complete'});
    native.authorize=(change={})=>f.setFetch(async()=>({ok:true,json:async()=>({...record,workflowVersion:1,queueConfig:request.recipe.queue,...change})}));native.authorize();
    const inject=f.chrome.scripting.executeScript,payloads=[];
    f.chrome.scripting.executeScript=async arg=>{
      if(arg.func.name!=='askAssignmentGrader')return inject(arg);
      const payload=arg.args[1];payloads.push(payload);assert.deepEqual(Array.from(payload.queueConfig.sections),['030','033']);
      return [{frameId:0,documentId:arg.target.documentIds[0],result:{ok:true,value:{assessment:{submissionFingerprint:payload.submission.fingerprint,ratings:payload.rubric.map((criterion,i)=>({criterionId:criterion.id,ratingId:'rating-'+i,evidence:'Page 1: Eight lab tasks are complete and the final two explanations are incomplete.'}))}}}}];
    };
    return Object.assign(native,{rows,payloads});
  }
  await check('selected sections separate CIS110 worker grades only 030 and 033 then watches a new permitted arrival without disturbing CIS376 or B',async()=>{
    const native=await selectedFixture();const {f,request,rows,opened,pages,dom,payloads}=native;
    const before=(await f.api.handle({action:'workerStatus',ownerId:'account-a',instanceId:'existing-376'})).workers[0];
    await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
    assert.deepEqual(counts(result),{pending:0,drafted:4,skipped:0,needsReview:0},JSON.stringify(f.storage.workerInstances));
    assert.deepEqual([...dom.state.selected].sort(),wanted);assert.deepEqual(opened,rows.slice(0,4).map(row=>row.url));assert.equal(payloads.length,3);
    assert.deepEqual(Array.from(result.queueDiagnostics.verifiedSections),wanted,'public section proof must exclude other CIS110 sections and CIS376');
    assert.equal(dom.state.events.some(event=>event.type==='change'&&event.value===course),false,'subset must use individual native section controls');
    assert.deepEqual((await f.api.handle({action:'workerStatus',ownerId:'account-a',instanceId:'existing-376'})).workers[0],before);assert.equal(f.tabs.get(2).windowId,102);
    const fresh={...rows[3],url:attempt(3300)};rows.push(fresh,{...rows[4],url:attempt(3301)});dom.render();f.fireAlarm('ta-worker:instance-a');
    assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).queueCounts.drafted,5);assert.deepEqual(opened,rows.slice(0,4).map(row=>row.url).concat(fresh.url));
    for(const page of pages.values())if(page.lab){assert.equal(page.lab.trigger.clicks,1);assert.equal(page.lab.posts(),0);}
  });
  await check('selected sections retries missing inventory and extra chips without widening scope then restores pending work',async()=>{
    for(const failure of ['missing','extra-chip','loading']){
      const native=await selectedFixture({existing:false});const {f,request,dom,opened}=native;
      const index=dom.state.inventory.indexOf(wanted[1]);if(failure==='missing')dom.state.inventory.splice(index,1);
      if(failure==='extra-chip')dom.state.chipOverride=[...wanted,'CIS376'];if(failure==='loading')dom.state.loading=true;
      await f.api.handle(request);const blocked=await finishQueue(f, undefined, {instructorCloses:true});assert.equal(blocked.state,'idle');assert.equal(blocked.reason,'retrying-fac-observation');assert.equal(opened.length,0);
      if(failure==='missing')dom.state.inventory.splice(index,0,wanted[1]);dom.state.chipOverride=null;dom.state.loading=false;dom.render();f.fireAlarm('ta-worker:instance-a');
      assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).queueCounts.drafted,4,failure);assert.equal(opened.length,4);
    }
  });
  await check('selected sections rejects saved scope widening and wrong explicit resubmission revision',async()=>{
    const stale=await selectedFixture({existing:false});stale.authorize({queueConfig:{...stale.request.recipe.queue,sections:'all'}});
    await stale.f.api.handle(stale.request);assert.equal((await finishQueue(stale.f, undefined, {instructorCloses:true})).state,'paused');assert.equal(stale.opened.length,0);
    for(const value of ['1','current']){
      const native=await selectedFixture({existing:false,mutate(page,row){if(row.url.includes('facAttempt=2'))page.lab.root.querySelector('#submission_to_view').value=value;}});
      await native.f.api.handle(native.request);const result=await finishQueue(native.f, undefined, {instructorCloses:true});assert.equal(result.queueCounts.drafted,3);assert.equal(result.queueCounts.needsReview,1);assert.equal(native.pages.get(10).lab.trigger.clicks,undefined);
    }
  });
  await check('selected sections preserves the opened assignment across scope changes until instructor closure permits the same queued work',async()=>{
    const native=await selectedFixture({existing:false});const {f,request,dom,opened}=native;let removed=false;
    native.beforeRead=()=>{if(opened.length===1&&!removed){removed=true;dom.state.inventory.splice(dom.state.inventory.indexOf(wanted[1]),1);dom.render();}};
    await f.api.handle(request);const first=await finishQueue(f, undefined, {instructorCloses:true});assert.equal(first.reason,'retrying-fac-observation');assert.equal(opened.length,1);assert.equal(first.queueCounts.drafted,0);
    native.beforeRead=null;dom.state.inventory.push(wanted[1]);dom.render();f.fireAlarm('ta-worker:instance-a');
    const held=await finishQueue(f);assert.equal(held.reason,'waiting-assignment-closure');assert.equal(held.queueCounts.drafted,0);assert.equal(opened.length,1);
    // This unmutated provisional assignment also remains open until the
    // synthetic instructor deliberately closes it after fixing the scope.
    f.tabs.delete(10);native.pages.get(10).fixtureInstructorClosed=true;f.fireAlarm('ta-worker:instance-a');
    const resumed=await finishQueue(f, undefined, {instructorCloses:true});assert.equal(resumed.queueCounts.drafted,3);assert.equal(resumed.queueCounts.needsReview,1);assert.equal(opened.length,4);assert.equal(new Set(opened).size,4);
  });
}
