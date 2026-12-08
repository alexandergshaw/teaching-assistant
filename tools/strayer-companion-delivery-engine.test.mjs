import assert from 'node:assert/strict';
import {postingFixture} from './strayer-companion-posting-independent.test.mjs';

export default async function verifyDeliveryEngine(deps) {
  const policy={kind:'canvas-assessment-and-comment',protocol:1,closeCompletedTabs:'automation-created-only'};
  async function fixture(options={}) {
    const rows=(options.rows||deps.facRows(3).map(row=>({...row,title:'Week 9 - uCertify Lab'}))).map(row=>{const url=new URL(row.url);url.searchParams.set('facAttempt','2');url.searchParams.sort();return {...row,url:url.href};});
    const native=await postingFixture(deps,{...options,rows,mutate(page){
      Object.defineProperty(page.body,'innerHTML',{get:()=>`<p>${page.body.innerText}</p>`});
      page.lab?.trigger?.setAttribute('type','button');
    }});
    const {f,request,pages,events}=native;
    if(options.nativeAlias){const create=f.chrome.tabs.create;f.chrome.tabs.create=async args=>{const tab=await create(args),url=new URL(tab.url),values=url.searchParams;
      url.search=`anonymous_id=aX9pQ${values.get('student_id')}&student_id=${values.get('student_id')}&facAttempt=${values.get('facAttempt')}&assignment_id=${values.get('assignment_id')}`;tab.url=url.href;return tab;};}
    f.api.enableDeliveryForTest();request.canvasDelivery=policy;
    f.setFetch(async()=>({ok:true,json:async()=>({...f.storage.dedicatedWorkflowWindows[0],workflowVersion:1,queueConfig:request.recipe.queue,canvasDelivery:options.savedPolicy===false?null:policy})}));
    const inject=f.chrome.scripting.executeScript;
    const ledger=new Set();
    f.chrome.scripting.executeScript=async arg=>{
      if(options.nativeAlias&&arg.func.name==='generalAttemptAction'&&['submitCanvasAssessment','submitCanvasComment'].includes(arg.args[1]))
        assert.ok(arg.args[0].includes('anonymous_id='),'Final native action must use frozen actual alias URL');
      const result=value=>[{frameId:0,documentId:arg.target.documentIds[0],result:{ok:true,value}}];
      if(arg.func.name==='canvasDeliveryLedgerBridge'){
        const payload=arg.args[1];events.push({action:payload.phase,url:payload.attemptKey});
        assert.equal(payload.ownerId,request.ownerId);assert.equal(payload.windowId,request.windowId);assert.equal(payload.workflowVersion,request.workflowVersion);
        assert.ok(!payload.attemptKey.includes('aX9pQ'),'Native alias must not enter canonical ledger identity');
        const key=payload.reservationId+':'+payload.phase;assert.ok(!ledger.has(key),'Never retry a durable reservation');ledger.add(key);
        if(options.denyReserve&&payload.phase==='reserve-assessment')return [{frameId:0,documentId:arg.target.documentIds[0],result:{ok:false,error:'Denied durable reservation'}}];
        return result({phase:payload.phase});
      }
      if(arg.func.name==='readCanvasDeliveryEvidence'){
        const tab=f.tabs.get(arg.target.tabId),page=pages.get(tab.id),lab=page.lab,durable=lab.durable;
        const rubric=['Completes required lab tasks','Documents and explains results'].map((description,i)=>({id:`native-${i}`,description,points:i?20:10,
          ratings:[{id:`native-${i}-0`,description:'Exemplary',points:i?20:10},{id:`native-${i}-1`,description:'Developing',points:i?10:5}]}));
        const ratings=durable.assessment?Object.fromEntries(durable.assessment.scores.map((points,i)=>[`native-${i}`,{rating_id:`native-${i}-${points===(i?20:10)?0:1}`,points}])):null;
        return result({courseId:'12',assignmentId:'34',learnerId:new URL(tab.url).searchParams.get('student_id'),revision:'2',submissionId:'700',authorId:'900',anonymousId:new URL(tab.url).searchParams.get('anonymous_id'),recipientScope:'individual',
          observedServerTime:f.api.testClock(),rubric,rubricAssessment:ratings,score:durable.assessment?durable.assessment.scores.reduce((a,b)=>a+b,0):null,
          comments:durable.comments.map((comment,i)=>({id:String(800+i),authorId:'900',attempt:null,comment:comment.comment,createdAt:comment.createdAt||=(new Date(f.api.testClock()).toISOString())}))});
      }
      return inject(arg);
    };
    return Object.assign(native,{rows});
  }
  await deps.check('engine posting authorized configured general submits exact native assessment and comment receipts then closes one owned tab at a time',async()=>{
    const {f,request,events}=await fixture();await f.api.handle(request);const done=await deps.finishQueue(f, undefined, {instructorCloses:true});
    assert.equal(done.queueCounts.submitted,3,JSON.stringify(f.storage.workerInstances.map(worker=>worker.queueItems)));assert.equal(done.queueCounts.needsReview,0);assert.equal(done.queueCounts.drafted,0);
    assert.deepEqual(events.filter(event=>event.action!=='generate').map(event=>event.action),Array(3).fill(['reserve-assessment','assessment','confirm-assessment','reserve-comment','comment','confirm-comment','close']).flat());
    assert.equal(events.filter(event=>event.action==='close').length,3);
    assert.ok(f.tabs.has(2),'B stays idle');assert.ok(f.tabs.has(3),'FAC stays open');
  });
  await deps.check('engine posting native opaque aliases and reordered numeric parameters retain canonical ledger identity and close correct owned tabs',async()=>{
    const {f,request,events}=await fixture({nativeAlias:true});await f.api.handle(request);const done=await deps.finishQueue(f, undefined, {instructorCloses:true});
    assert.equal(done.queueCounts.submitted,3,JSON.stringify(f.storage.workerInstances.map(worker=>worker.queueItems)));
    assert.equal(done.queueCounts.needsReview,0);assert.equal(events.filter(event=>event.action==='close').length,3);
    assert.ok(events.filter(event=>event.action==='close').every(event=>event.url.includes('anonymous_id=')));
    assert.equal(JSON.stringify(done).includes('aX9pQ'),false,'Opaque native alias must stay private');
  });
  await deps.check('engine posting saved-policy mismatch refuses all native mutations',async()=>{
    const {f,request,events}=await fixture({savedPolicy:false});const response=await f.api.handle(request);
    assert.equal(response.worker.state,'paused');assert.deepEqual(events,[]);
  });
  await deps.check('engine posting denied reservation preserves draft and never submits or closes',async()=>{
    const {f,request,events}=await fixture({denyReserve:true});await f.api.handle(request);const done=await deps.finishQueue(f, undefined, {instructorCloses:true});
    assert.equal(done.queueCounts.submitted,0);assert.equal(done.queueCounts.needsReview,3);
    assert.equal(events.filter(event=>['assessment','comment','close'].includes(event.action)).length,0);
  });
  await deps.check('engine posting quiz delivery refuses without draft-only or generic assessment fallback',async()=>{
    const {f,request,events}=await fixture({rows:deps.facRows(1)});await f.api.handle(request);const done=await deps.finishQueue(f, undefined, {instructorCloses:true});
    assert.equal(done.queueCounts.needsReview,1);assert.equal(done.queueCounts.submitted,0);assert.equal(done.queueCounts.drafted,0);assert.deepEqual(events,[]);
  });
  await deps.check('engine posting assessment response loss is isolated and never retried or followed by comment or close',async()=>{
    const {f,request,events}=await fixture({assessment:'lost-response'});await f.api.handle(request);const done=await deps.finishQueue(f, undefined, {instructorCloses:true});
    assert.equal(done.queueCounts.submitted,0);assert.equal(done.queueCounts.needsReview,3);
    assert.equal(events.filter(event=>event.action==='assessment').length,3);assert.equal(events.filter(event=>['comment','close','confirm-assessment'].includes(event.action)).length,0);
    f.fireAlarm('ta-worker:instance-a');await deps.finishQueue(f, undefined, {instructorCloses:true});assert.equal(events.filter(event=>event.action==='assessment').length,3);
  });
  await deps.check('engine posting empty editor or optimistic grade without persisted receipt cannot advance or close',async()=>{
    for(const failure of [{assessment:'not-saved'},{comment:'not-saved'}]){
      const {f,request,events}=await fixture(failure);await f.api.handle(request);const done=await deps.finishQueue(f, undefined, {instructorCloses:true});
      assert.equal(done.queueCounts.submitted,0);assert.equal(done.queueCounts.needsReview,3);
      assert.equal(events.filter(event=>event.action==='close').length,0);
      if(failure.assessment)assert.equal(events.filter(event=>event.action==='comment').length,0);
      else assert.equal(events.filter(event=>event.action==='confirm-comment').length,0);
    }
  });
  await deps.check('engine posting preexisting exact attempt tab remains open after positive receipts',async()=>{
    const {f,request,events,rows}=await fixture();const adopted=await f.chrome.tabs.create({windowId:request.windowId,url:rows[0].url,active:true});
    await f.api.handle(request);const held=await deps.finishQueue(f);assert.equal(held.queueCounts.submitted,1);assert.equal(held.reason,'waiting-assignment-closure');
    assert.ok(f.tabs.has(adopted.id));assert.equal(events.filter(event=>event.action==='close').length,0);
    // Only the synthetic instructor may release this adopted tab.
    f.tabs.delete(adopted.id);f.fixturePages.get(adopted.id).fixtureInstructorClosed=true;f.fireAlarm('ta-worker:instance-a');
    const done=await deps.finishQueue(f, undefined, {instructorCloses:true});assert.equal(done.queueCounts.submitted,3);
    assert.equal(events.filter(event=>event.action==='close').length,2);
    assert.ok(!events.some(event=>event.action==='close'&&event.id===adopted.id));
  });
}
