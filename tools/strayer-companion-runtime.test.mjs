import assert from 'node:assert/strict';

export default async function verifyRuntime({check,backlogFixture,facRows,finishQueue,counts,clickCount}) {
  const recordOf=f=>({...f.storage.dedicatedWorkflowWindows[0]});
  const valid=f=>({ok:true,json:async()=>recordOf(f)});
  await check('runtime 1.5.2 accepts a valid 1800ms owner response without weakening inventory reads',async()=>{
    const {f,request,pages}=await backlogFixture({rows:facRows(1)});let delayed=false,aborted=false;
    f.setFetch(async(raw,options)=>{
      if(new URL(raw).searchParams.get('probe')==='owner'&&!delayed){
        delayed=true;options.signal.addEventListener('abort',()=>{aborted=true;});
        await new Promise(resolve=>setTimeout(resolve,1800));
      }
      return valid(f);
    });
    await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
    assert.equal(result.state,'idle',result.status);assert.equal(result.queueCounts.drafted,1);
    assert.equal(delayed,true);assert.equal(aborted,false);assert.equal(clickCount(pages,'trigger'),1);
    assert.equal(result.queueDiagnostics.authorization.code,'verified');
  });
  await check('runtime 1.5.2 retries one transient owner failure but never retries denial or changed identity',async()=>{
    for(const failure of ['network','server','denied','identity']) {
      const {f,request,pages,opened}=await backlogFixture({rows:facRows(1)});let calls=0;
      f.setFetch(async raw=>{
        if(new URL(raw).searchParams.get('probe')==='owner'&&++calls===1){
          if(failure==='network')throw Error('Temporary transport failure');
          if(failure==='server')return {ok:false,status:503};
          if(failure==='denied')return {ok:false,status:403};
          return {ok:true,json:async()=>({...recordOf(f),ownerId:'another-account'})};
        }
        return valid(f);
      });
      await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
      if(failure==='network'||failure==='server') {
        assert.equal(result.state,'idle',result.status);assert.equal(result.queueCounts.drafted,1);assert.ok(calls>=2);
      } else {
        assert.equal(result.state,'paused');assert.equal(calls,1);assert.equal(opened.length,0);assert.equal(clickCount(pages,'trigger'),0);
      }
    }
  });
  async function pausedAfterItem({uncertain=false}={}) {
    const native=await backlogFixture({rows:facRows(2),configure(page){if(uncertain)page.trigger.onclick=()=>{};}});
    const {f,request,pages}=native;
    f.setFetch(async raw=>new URL(raw).searchParams.get('probe')==='owner'&&clickCount(pages,'trigger')>0 ? {ok:false,status:403} : valid(f));
    await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});assert.equal(result.state,'paused');
    assert.ok(f.storage.workerInstances[0].activeTabId);
    return native;
  }
  await check('runtime 1.5.2 releases only a matched terminal target after fresh FAC authorization and never redrafts it',async()=>{
    const {f,request,pages,opened}=await pausedAfterItem();
    const first=f.storage.workerInstances[0];const original={tabId:first.tabId,windowId:first.windowId,key:first.key};
    assert.equal(first.queueItems[0].state,'drafted');const closed=first.activeTabId;f.tabs.delete(closed);
    f.setFetch(async()=>valid(f));
    await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
    assert.equal(result.state,'idle',result.status);assert.deepEqual(counts(result),{pending:0,drafted:2,skipped:0,needsReview:0});
    assert.equal(opened.length,2);assert.equal(clickCount(pages,'trigger'),2);assert.ok(pages.get(closed).body.innerText);
    const final=f.storage.workerInstances[0];assert.deepEqual({tabId:final.tabId,windowId:final.windowId,key:final.key},original);
    assert.equal(f.tabs.get(2).windowId,102);assert.equal((await f.api.handle({action:'workerStatus',ownerId:'account-a',instanceId:'instance-b'})).workers.length,0);
  });
  await check('runtime 1.5.2 retains uncertain generation and mismatched terminal pointers instead of dropping execution evidence',async()=>{
    const uncertain=await pausedAfterItem({uncertain:true});
    const saved=structuredClone(uncertain.f.storage);const pointer=saved.workerInstances[0].activeTabId;
    assert.equal(saved.workerInstances[0].queueItems[0].state,'needsReview');
    const generation=Object.keys(saved).find(key=>key.startsWith('generation:'));assert.ok(generation);assert.equal(saved[generation].verified,undefined);
    const restored=await backlogFixture({saved,rows:facRows(2),previousPages:uncertain.pages});restored.f.setFetch(async()=>valid(restored.f));
    await restored.f.api.handle(restored.request);const result=await finishQueue(restored.f);
    assert.equal(result.state,'idle');assert.equal(result.reason,'waiting-assignment-closure');assert.equal(restored.f.storage.workerInstances[0].activeTabId,pointer);
    assert.deepEqual(restored.f.storage[generation],saved[generation]);assert.equal(restored.opened.length,0);
    const finished=await pausedAfterItem();const mismatched=structuredClone(finished.f.storage);mismatched.workerInstances[0].queueItems[0].tabId=9999;
    const mismatch=await backlogFixture({saved:mismatched,rows:facRows(2),previousPages:finished.pages});mismatch.f.setFetch(async()=>valid(mismatch.f));
    await mismatch.f.api.handle(mismatch.request);assert.equal((await finishQueue(mismatch.f)).reason,'waiting-assignment-closure');assert.equal(mismatch.opened.length,0);
  });
  await check('runtime 1.5.2 public diagnostics aggregate allowlisted reasons and exact approved section proof without learner data',async()=>{
    const native=await backlogFixture({rows:facRows(2),configure(page){page.body.innerText='Private Student draft content';}});
    await native.f.api.handle(native.request);const result=await finishQueue(native.f, undefined, {instructorCloses:true});
    assert.deepEqual(Array.from(result.queueDiagnostics.verifiedSections),Array.from(native.f.storage.workerInstances[0].queueCourseSections));
    assert.deepEqual(JSON.parse(JSON.stringify(result.queueDiagnostics.reasons)),[{code:'existing-work',label:'Existing work preserved',count:2}]);
    assert.doesNotMatch(JSON.stringify(result.queueDiagnostics),/Private Student|student_id|speed_grader|assignment_id|draft content/);
    assert.equal(result.queueItems,undefined);
  });
  await check('runtime 1.5.2 never clears a terminal pointer after the original FAC window or account changes',async()=>{
    for(const changed of ['fac','account','pending']) {
      const original=await pausedAfterItem();const saved=structuredClone(original.f.storage);const pointer=saved.workerInstances[0].activeTabId;
      if(changed==='pending')saved[`pending:${pointer}`]={token:'unresolved-continuation'};
      const restored=await backlogFixture({saved,rows:facRows(2),...(changed==='pending'?{previousPages:original.pages}:{})});
      if(changed==='fac')restored.f.tabs.get(3).windowId=404;
      restored.f.setFetch(async()=>changed==='account'?{ok:true,json:async()=>({...recordOf(restored.f),ownerId:'other'})}:valid(restored.f));
      await restored.f.api.handle(restored.request);const result=await finishQueue(restored.f);
      assert.equal(result.state,changed==='account'?'paused':changed==='pending'?'idle':'blocked');assert.equal(restored.f.storage.workerInstances[0].activeTabId,pointer);assert.equal(restored.opened.length,0);
      if(changed==='pending'){assert.equal(result.reason,'waiting-assignment-closure');assert.deepEqual(restored.f.storage[`pending:${pointer}`],saved[`pending:${pointer}`]);}
    }
  });
}
