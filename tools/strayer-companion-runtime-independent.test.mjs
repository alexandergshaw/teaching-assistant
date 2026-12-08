import assert from 'node:assert/strict';

export default async function verifyIndependentRuntime({check,backlogFixture,facRows,finishQueue,clickCount}) {
  const authorized=f=>({ok:true,json:async()=>({...f.storage.dedicatedWorkflowWindows[0]})});
  let terminal;
  async function terminalSnapshot(){
    if(terminal)return structuredClone(terminal);
    const native=await backlogFixture({rows:facRows(2)});const {f,pages}=native;
    f.setFetch(async raw=>new URL(raw).searchParams.get('probe')==='owner'&&clickCount(pages,'trigger')?{ok:false,status:403}:authorized(f));
    await f.api.handle(native.request);assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'paused');
    assert.equal(clickCount(pages,'trigger'),1);assert.equal(f.storage.workerInstances[0].queueItems[0].state,'drafted');
    terminal=structuredClone(f.storage);return structuredClone(terminal);
  }
  await check('independent 1.5.2 owner denial malformed response and changed scope never become an automatic retry',async()=>{
    for(const failure of ['401','403','404','429','malformed-json','missing-owner','wrong-window','wrong-binding','workflow-version']){
      const native=await backlogFixture({rows:facRows(1)});let calls=0;
      native.f.setFetch(async raw=>{
        if(new URL(raw).searchParams.get('probe')!=='owner')return authorized(native.f);
        calls++;
        if(calls>1)return authorized(native.f);
        if(/^\d+$/.test(failure))return {ok:false,status:Number(failure)};
        if(failure==='malformed-json')return {ok:true,json:async()=>{throw new SyntaxError('Malformed owner JSON');}};
        const value={...native.f.storage.dedicatedWorkflowWindows[0]};
        if(failure==='missing-owner')delete value.ownerId;
        if(failure==='wrong-window')value.windowId=999;
        if(failure==='wrong-binding')value.bindingToken='different-session';
        if(failure==='workflow-version')value.workflowVersion=999;
        return {ok:true,json:async()=>value};
      });
      await native.f.api.handle(native.request);const result=await finishQueue(native.f, undefined, {instructorCloses:true});
      assert.equal(result.state,'paused',failure+': '+JSON.stringify(result));assert.equal(calls,1,failure);
      assert.equal(native.opened.length,0,failure);assert.equal(clickCount(native.pages,'trigger'),0,failure);
    }
  });
  await check('independent 1.5.2 owner network timeout is bounded to one retry and never falls through to dispatch',async()=>{
    const native=await backlogFixture({rows:facRows(1)});const signals=[];const started=Date.now();
    native.f.setFetch(async(raw,options)=>{
      if(new URL(raw).searchParams.get('probe')!=='owner')return authorized(native.f);
      signals.push(options.signal);return new Promise(()=>{});
    });
    await native.f.api.handle(native.request);const result=await finishQueue(native.f, undefined, {instructorCloses:true});
    assert.equal(signals.length,2);assert.ok(signals.every(signal=>signal.aborted));
    assert.ok(Date.now()-started>=7900);assert.ok(Date.now()-started<12000,'Owner timeout must remain bounded');
    assert.equal(result.state,'idle');assert.equal(result.reason,'retrying-authorization');assert.equal(result.queueDiagnostics.authorization.code,'temporary-unavailable');
    assert.equal(native.opened.length,0);assert.equal(clickCount(native.pages,'trigger'),0);assert.equal(native.f.tabs.get(2).windowId,102);
  });
  await check('independent 1.5.2 terminal recovery rejects every wrong pointer and unresolved execution boundary',async()=>{
    for(const changed of ['item-tab','item-url','key','other-window-tab','pending-item','dispatched-item','in-flight','resume-token','reserved-dispatch','duplicate-terminal','pending-step','uncertain-generation']){
      const saved=await terminalSnapshot();const worker=saved.workerInstances[0],item=worker.queueItems[0];
      if(changed==='item-tab')item.tabId=9999;
      if(changed==='item-url')item.url=worker.queueItems[1].url;
      if(changed==='key')worker.activeKey='unverified-key';
      if(changed==='other-window-tab')worker.activeTabId=2;
      if(changed==='pending-item')item.state='pending';
      if(changed==='dispatched-item')item.state='dispatched';
      if(changed==='in-flight')worker.inFlight=true;
      if(changed==='resume-token')worker.resumeToken='unresolved-token';
      if(changed==='reserved-dispatch'){
        item.state='needsReview';saved.watchAttempts[JSON.stringify([worker.ownerId,worker.activeKey])]={ownerId:worker.ownerId,instanceId:worker.instanceId,state:'dispatched'};
      }
      if(changed==='duplicate-terminal')worker.queueItems.push({...item});
      if(changed==='pending-step')saved['pending:'+worker.activeTabId]={token:'unfinished'};
      if(changed==='uncertain-generation')saved['generation:'+worker.activeTabId+':'+worker.activeKey]={uncertain:true};
      const pointer=worker.activeTabId;
      const native=await backlogFixture({saved,rows:facRows(2)});native.f.setFetch(async()=>authorized(native.f));
      await native.f.api.handle(native.request);const result=await finishQueue(native.f, undefined, {instructorCloses:true});
      assert.equal(result.state,'blocked',changed+': '+JSON.stringify(result));
      assert.equal(native.f.storage.workerInstances[0].activeTabId,pointer,changed);
      assert.equal(native.opened.length,0,changed);assert.equal(clickCount(native.pages,'trigger'),0,changed);
      assert.equal(native.f.tabs.get(2).windowId,102,changed);
    }
  });
  await check('independent 1.5.2 optional diagnostic snapshot only exposes exact configured sections and fixed reason counts',async()=>{
    const saved=await terminalSnapshot();const worker=saved.workerInstances[0];
    worker.recipe.queue={source:'strayer-needs-grading',courseCode:'CIS110',sections:['030','033'],assignment:'all-assignments',weeks:[],policy:'existing-and-new'};
    worker.queueCourseSections=['CIS110-033-1268','CIS110-030-1268','CIS110-030-1268','CIS110-031-1268','CIS376-030-1268','Private Student'];
    worker.queueItems=[{state:'needsReview',reason:'Private Student learner identity failed student_id=111'},
      {state:'needsReview',reason:'Private Student /sessions/private native rubric failed'},
      {state:'needsReview',reason:'Private Student unknown raw error'},
      {state:'drafted',reason:'Private Student feedback draft secret'},
      {state:'pending',reason:'Private Student pending'}];
    worker.authorizationReason='unknown-private-auth-text';
    const native=await backlogFixture({saved,rows:facRows(1)});
    const reply=await native.f.api.handle({action:'workerStatus',ownerId:'account-a',instanceId:'instance-a'});const result=reply.workers[0];
    assert.deepEqual(Array.from(result.queueDiagnostics.verifiedSections),['CIS110-030-1268','CIS110-033-1268']);
    assert.deepEqual(JSON.parse(JSON.stringify(result.queueDiagnostics.reasons)),[
      {code:'draft-ready',label:'Draft ready; nothing posted',count:1},
      {code:'identity-review',label:'Attempt identity needs review',count:1},
      {code:'rubric-review',label:'Native rubric needs review',count:1},
      {code:'manual-review',label:'Instructor review needed',count:1},
    ]);
    assert.equal(result.queueDiagnostics.authorization,undefined);assert.equal(result.authorizationReason,undefined);assert.equal(result.queueItems,undefined);
    assert.doesNotMatch(JSON.stringify(result.queueDiagnostics),/Private Student|student_id|\/sessions|secret|raw error|private-auth/);
    assert.equal(native.opened.length,0);
    assert.equal((await native.f.api.handle({action:'workerStatus',ownerId:'other-account',instanceId:'instance-a'})).workers.length,0);
  });
}
