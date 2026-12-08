import assert from 'node:assert/strict';
import vm from 'node:vm';

export default async function verifyQueueRecovery({check,backlogFixture,facRows,finishQueue,clickCount}) {
  const authorized=f=>({ok:true,json:async()=>({...f.storage.dedicatedWorkflowWindows[0],
    ...(f.storage.workerInstances?.[0]?.recipe?.queue?{workflowVersion:f.storage.workerInstances[0].workflowVersion,queueConfig:f.storage.workerInstances[0].recipe.queue}:{})})});
  const recovery=worker=>Object.fromEntries(['ownerId','instanceId','workflowId','workflowVersion','institutionId','institutionOrigin','institutionRevision','windowId','tabId','key','dedicatedWindowSession','bindingToken'].map(key=>[key,worker[key]]));
  for(const probe of ['owner','workflowWindow']) {
    await check('queue recovery transient '+probe+' at workflow start retries automatically without opening or grading first',async()=>{
      const native=await backlogFixture({rows:facRows(1)});const {f,pages,opened}=native;let calls=0;
      f.setFetch(async raw=>new URL(raw).searchParams.get('probe')===probe&&++calls<=2?{ok:false,status:503}:authorized(f));
      const response=await f.api.handle(native.request);assert.equal(response.worker.state,'idle');assert.equal(response.worker.reason,'retrying-authorization');
      assert.equal(calls,2);assert.equal(opened.length,0);assert.equal(clickCount(pages,'trigger'),0);assert.ok(f.alarms.has('ta-worker:instance-a'));
      f.setFetch(async()=>authorized(f));f.fireAlarm('ta-worker:instance-a');const done=await finishQueue(f, undefined, {instructorCloses:true});
      assert.equal(done.queueCounts.drafted,1);assert.equal(clickCount(pages,'trigger'),1);assert.equal(f.tabs.get(2).windowId,102);
    });
  }
  await check('queue recovery browser inventory keeps a valid dedicated FAC tab when its scoped network check takes 1800ms',async()=>{
    const native=await backlogFixture({rows:facRows(1)}),{f}=native;let delayed=false;
    f.setFetch(async raw=>{if(new URL(raw).searchParams.get('probe')==='workflowWindow'&&!delayed){delayed=true;await new Promise(resolve=>setTimeout(resolve,1800));}return authorized(f);});
    const browser=await f.api.handle({action:'workerWindows',ownerId:'account-a'});
    assert.ok(browser.windows.some(window=>window.id===101&&window.tabs.some(tab=>tab.id===3&&tab.key==='https://fac.strayer.edu/grading/needs-grading')));
    assert.equal(native.opened.length,0);assert.equal(clickCount(native.pages,'trigger'),0);
  });
  await check('queue recovery dedicated denial malformed protocol and changed identity never automatically resume',async()=>{
    for(const failure of ['denied','malformed','wrong-owner','wrong-session','wrong-url']){
      const native=await backlogFixture({rows:facRows(1)});const {f,pages,opened}=native;let calls=0;
      f.setFetch(async raw=>{
        if(new URL(raw).searchParams.get('probe')!=='workflowWindow')return authorized(f);
        calls++;
        if(failure==='denied')return {ok:false,status:403};
        if(failure==='malformed')return {ok:true,json:async()=>{throw new SyntaxError('Malformed protocol');}};
        const value={...f.storage.dedicatedWorkflowWindows[0]};
        if(failure==='wrong-owner')value.ownerId='another';if(failure==='wrong-session')value.dedicatedWindowSession='another';if(failure==='wrong-url')value.url='https://canvas.strayer.edu/elsewhere';
        return {ok:true,json:async()=>value};
      });
      const result=await f.api.handle(native.request);assert.equal(result.worker.state,'paused',failure);assert.equal(calls,1,failure);
      assert.equal(opened.length,0);assert.equal(clickCount(pages,'trigger'),0);assert.equal(f.alarms.has('ta-worker:instance-a'),false);
    }
  });
  await check('queue recovery body transport rejection retries but malformed JSON never does',async()=>{
    for(const failure of ['transport','syntax']){
      const native=await backlogFixture({rows:facRows(1)});let calls=0;
      native.f.setFetch(async raw=>{
        if(new URL(raw).searchParams.get('probe')!=='owner')return authorized(native.f);
        calls++;return {ok:true,json:async()=>{throw failure==='transport'?new TypeError('Body stream failed'):new SyntaxError('Malformed JSON');}};
      });
      const result=await native.f.api.handle(native.request);
      assert.equal(calls,failure==='transport'?2:1);assert.equal(result.worker.state,failure==='transport'?'idle':'paused');assert.equal(native.opened.length,0);
    }
  });
  await check('queue recovery uses exact bound first-party app GET for background 401 owner and dedicated reads only',async()=>{
    for(const failure of ['none','403','wrong-background-owner','wrong-app-owner','changed-app']){
      const native=await backlogFixture({rows:facRows(1)}),{f,request}=native;request.appTabId=99;
      const app='https://teaching-assistant-pi.vercel.app';f.tabs.set(99,{id:99,windowId:999,url:failure==='changed-app'?'https://example.org/':app+'/',status:'complete'});
      const frames=f.chrome.webNavigation.getAllFrames;f.chrome.webNavigation.getAllFrames=async options=>options.tabId===99?
        [{frameId:0,url:f.tabs.get(99).url,frameType:'outermost_frame',documentLifecycle:'active',documentId:'app-document'}]:frames(options);
      const injected=f.chrome.scripting.executeScript;const calls=[];
      f.chrome.scripting.executeScript=async arg=>{
        if(arg.func.name!=='readQueueAuthorizationInApp')return injected(arg);
        assert.equal(arg.target.tabId,99);assert.deepEqual(Array.from(arg.target.documentIds),['app-document']);
        const surface={};const context=vm.createContext({URLSearchParams,AbortController,setTimeout,clearTimeout,location:{origin:app},top:surface,self:surface,
          fetch:async(path,options)=>{calls.push({path,options});assert.equal(options.method,'GET');assert.equal(options.credentials,'same-origin');assert.equal(options.redirect,'error');
            const value={...f.storage.dedicatedWorkflowWindows[0]};if(failure==='wrong-app-owner')value.ownerId='another';return {ok:true,json:async()=>value};}});
        const func=vm.runInContext('('+arg.func.toString()+')',context);
        return [{frameId:0,documentId:'app-document',result:await func(...arg.args)}];
      };
      f.setFetch(async()=>failure==='wrong-background-owner'?{ok:true,json:async()=>({...f.storage.dedicatedWorkflowWindows[0],ownerId:'another'})}:{ok:false,status:failure==='403'?403:401});
      await f.api.handle(request);const done=await finishQueue(f, undefined, {instructorCloses:true});
      if(failure==='none'){
        assert.equal(done.queueCounts.drafted,1);assert.ok(calls.some(call=>new URL(call.path,app).searchParams.get('probe')==='owner'));
        assert.ok(calls.some(call=>new URL(call.path,app).searchParams.get('probe')==='workflowWindow'));
        const browser=await f.api.handle({action:'workerWindows',ownerId:'account-a',appTabId:99});
        assert.ok(browser.windows.some(window=>window.id===101&&window.tabs.some(tab=>tab.id===3)));
      }else {assert.equal(done.state,'paused');assert.equal(native.opened.length,0);if(['403','wrong-background-owner','changed-app'].includes(failure))assert.equal(calls.length,0);}
    }
  });
  async function terminalSnapshot(configured=false) {
    const native=await backlogFixture({rows:facRows(2)});const {f,pages}=native;
    if(configured)native.request.recipe.queue={source:'strayer-needs-grading',courseCode:'CIS376',sections:'all',assignment:'all-assignments',weeks:[],policy:'existing-and-new'};
    f.setFetch(async raw=>new URL(raw).searchParams.get('probe')==='owner'&&clickCount(pages,'trigger')?{ok:false,status:403}:authorized(f));
    await f.api.handle(native.request);await finishQueue(f, undefined, {instructorCloses:true});
    const saved=structuredClone(f.storage);const worker=saved.workerInstances[0];
    assert.equal(worker.queueItems[0].state,'drafted');assert.ok(worker.activeTabId);
    worker.state='blocked';worker.reason='watch-evidence-unavailable';return saved;
  }
  await check('queue recovery repairs an exact terminal stale tab in the same blocked worker without resetting counts or bindings',async()=>{
    const saved=await terminalSnapshot(),original=structuredClone(saved.workerInstances[0]);
    const native=await backlogFixture({saved,rows:facRows(2)});const {f,pages}=native;f.setFetch(async()=>authorized(f));
    const reply=await f.api.handle({action:'workerRecoverQueue',...recovery(original)});assert.equal(reply.worker.state,'idle');
    assert.equal(reply.worker.queueCounts.drafted,1);assert.equal(reply.worker.instanceId,original.instanceId);assert.equal(reply.worker.dedicatedWindowSession,original.dedicatedWindowSession);
    const done=await finishQueue(f, undefined, {instructorCloses:true});assert.equal(done.queueCounts.drafted,2);assert.equal(native.opened.length,1);assert.equal(clickCount(pages,'trigger'),1);
    assert.equal(f.storage.workerInstances.length,1);assert.equal(f.tabs.get(2).windowId,102);
  });
  await check('queue recovery accepts a fresh trusted app document only after protected same-owner proof without changing LMS binding',async()=>{
    for(const identity of ['same','different']){
      const saved=await terminalSnapshot(),worker=saved.workerInstances[0];worker.appTabId=98;
      const native=await backlogFixture({saved,rows:facRows(2)}),{f}=native;
      const app='https://teaching-assistant-pi.vercel.app/';f.tabs.set(99,{id:99,windowId:999,url:app,status:'complete'});
      const frames=f.chrome.webNavigation.getAllFrames;f.chrome.webNavigation.getAllFrames=async options=>options.tabId===99?
        [{frameId:0,url:app,frameType:'outermost_frame',documentLifecycle:'active',documentId:'fresh-app-document'}]:frames(options);
      const inject=f.chrome.scripting.executeScript;f.chrome.scripting.executeScript=async arg=>{
        if(arg.func.name!=='readQueueAuthorizationInApp')return inject(arg);
        assert.equal(arg.target.tabId,99);assert.deepEqual(Array.from(arg.target.documentIds),['fresh-app-document']);
        return [{frameId:0,documentId:'fresh-app-document',result:{ok:true,value:{owner:{...f.storage.dedicatedWorkflowWindows[0],...(identity==='different'?{ownerId:'another'}:{})}}}}];
      };
      f.setFetch(async()=>({ok:false,status:401}));
      const reply=await f.api.handle({action:'workerRecoverQueue',...recovery(worker),appTabId:99});
      if(identity==='same'){assert.equal(reply.worker.appTabId,99);assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).queueCounts.drafted,2);}
      else {assert.equal(reply.worker.appTabId,98);assert.equal(reply.worker.state,'paused');assert.equal(native.opened.length,0);}
      const retained=f.storage.workerInstances[0];assert.equal(retained.windowId,worker.windowId);assert.equal(retained.tabId,worker.tabId);assert.equal(retained.bindingToken,worker.bindingToken);assert.equal(retained.dedicatedWindowSession,worker.dedicatedWindowSession);
    }
  });
  await check('queue recovery preserves uncertain stale attempts and rejects changed binding before any recovery',async()=>{
    for(const failure of ['inflight','resume','uncertain','wrong-binding']){
      const saved=await terminalSnapshot(),worker=saved.workerInstances[0],pointer=worker.activeTabId;
      if(failure==='inflight')worker.inFlight=true;
      if(failure==='resume')worker.resumeToken='unresolved';
      if(failure==='uncertain'){worker.queueItems[0].state='needsReview';saved.watchAttempts[JSON.stringify([worker.ownerId,worker.activeKey])].state='dispatched';}
      const native=await backlogFixture({saved,rows:facRows(2)});native.f.setFetch(async()=>authorized(native.f));
      const command={action:'workerRecoverQueue',...recovery(worker)};if(failure==='wrong-binding')command.bindingToken='different';
      if(failure==='uncertain'){const result=await native.f.api.handle(command);assert.equal(result.worker.state,'blocked');}
      else await assert.rejects(native.f.api.handle(command));
      assert.equal(native.f.storage.workerInstances[0].activeTabId,pointer);assert.equal(native.opened.length,0);assert.equal(clickCount(native.pages,'trigger'),0);
    }
  });
  await check('queue recovery retries only freshly identical review items proven undispatched and retains review history',async()=>{
    for(const boundary of ['undispatched','reserved','generated','identity-changed']){
      const saved=await terminalSnapshot(true),worker=saved.workerInstances[0],item=worker.queueItems[1];item.state='needsReview';item.reason='Native document was not ready';
      const url=new URL(item.url),key=JSON.stringify([url.pathname,...['assignment_id','student_id','anonymous_id','facAttempt'].map(name=>url.searchParams.get(name)||'')]);
      if(boundary==='reserved')saved.watchAttempts[JSON.stringify([worker.ownerId,key])]={ownerId:worker.ownerId,instanceId:worker.instanceId,state:'dispatched'};
      if(boundary==='generated'){item.tabId=901;saved[`generation:901:${key}`]={verified:true};}
      if(boundary==='identity-changed')item.title='A different assignment';
      const native=await backlogFixture({saved,rows:facRows(2)});native.f.setFetch(async()=>authorized(native.f));
      await native.f.api.handle({action:'workerRecoverQueue',...recovery(worker)});const done=await finishQueue(native.f, undefined, {instructorCloses:true});
      assert.equal(done.queueCounts.drafted,boundary==='undispatched'?2:1,boundary);assert.equal(clickCount(native.pages,'trigger'),boundary==='undispatched'?1:0,boundary);
      const retained=native.f.storage.workerInstances[0].queueItems[1];
      if(boundary==='undispatched'){assert.equal(retained.reviewHistory.length,1);assert.equal(retained.reviewHistory[0].reason,'Native document was not ready');}
      else {assert.equal(retained.state,'needsReview');assert.equal(retained.reviewHistory,undefined);}
    }
  });
  await check('queue recovery explicit delivery adoption requires authoritative unchanged recipe and immediate version provenance',async()=>{
    const saved=await terminalSnapshot(),worker=saved.workerInstances[0];
    worker.recipe.queue={source:'strayer-needs-grading',courseCode:'CIS376',sections:'all',assignment:'all-assignments',weeks:[],policy:'existing-and-new'};
    const policy={kind:'canvas-assessment-and-comment',protocol:1,closeCompletedTabs:'automation-created-only'};
    for(const proof of ['missing-transition','changed-recipe','verified']){
      const native=await backlogFixture({saved:structuredClone(saved),rows:facRows(2)});const {f}=native;f.api.enableDeliveryForTest();
      const executionRecipe=structuredClone(worker.recipe);if(proof==='changed-recipe')executionRecipe.steps[0].target='A changed instruction';
      f.setFetch(async ()=>({ok:true,json:async()=>({...f.storage.dedicatedWorkflowWindows[0],workflowVersion:2,queueConfig:worker.recipe.queue,canvasDelivery:policy,
        ...(proof==='missing-transition'?{}:{canvasDeliveryPreviousVersion:1}),executionRecipe})}));
      const command={action:'workerAdoptCanvasDelivery',...recovery(worker),nextWorkflowVersion:2,canvasDelivery:policy};
      if(proof!=='verified'){await assert.rejects(f.api.handle(command));assert.equal(f.storage.workerInstances[0].workflowVersion,1);assert.equal(f.storage.workerInstances[0].canvasDelivery,undefined);}
      else {const result=await f.api.handle(command);assert.equal(result.worker.workflowVersion,2);assert.equal(result.worker.instanceId,worker.instanceId);assert.equal(result.worker.queueCounts.drafted,1);assert.ok(result.worker.canvasDelivery);}
      assert.equal(f.storage.workerInstances.length,1);assert.equal(f.tabs.get(2).windowId,102);
    }
  });
  await check('queue recovery stop during protected reads wins over recovery and delivery adoption without resetting evidence',async()=>{
    for(const operation of ['workerRecoverQueue','workerAdoptCanvasDelivery']){
      const saved=await terminalSnapshot(),worker=saved.workerInstances[0];
      if(operation==='workerAdoptCanvasDelivery')worker.recipe.queue={source:'strayer-needs-grading',courseCode:'CIS376',sections:'all',assignment:'all-assignments',weeks:[],policy:'existing-and-new'};
      const native=await backlogFixture({saved,rows:facRows(2)}),{f}=native;f.api.enableDeliveryForTest();
      const policy={kind:'canvas-assessment-and-comment',protocol:1,closeCompletedTabs:'automation-created-only'};
      let release,entered,gated=false;const gate=new Promise(resolve=>release=resolve),waiting=new Promise(resolve=>entered=resolve);
      f.setFetch(async raw=>{
        if(new URL(raw).searchParams.get('probe')==='owner'&&!gated){gated=true;entered();await gate;}
        return operation==='workerRecoverQueue'?authorized(f):{ok:true,json:async()=>({...f.storage.dedicatedWorkflowWindows[0],workflowVersion:2,queueConfig:worker.recipe.queue,canvasDelivery:policy,canvasDeliveryPreviousVersion:1,executionRecipe:worker.recipe})};
      });
      const command={action:operation,...recovery(worker),...(operation==='workerAdoptCanvasDelivery'?{nextWorkflowVersion:2,canvasDelivery:policy}:{})};
      const running=f.api.handle(command);await waiting;await f.api.handle({action:'workerStop',ownerId:worker.ownerId,instanceId:worker.instanceId});release();
      const response=await running;assert.equal(response.worker.state,'stopped');assert.equal(response.worker.workflowVersion,1);assert.equal(response.worker.canvasDelivery,undefined);
      assert.equal(response.worker.queueCounts.drafted,1);assert.equal(native.opened.length,0);assert.equal(f.storage.workerInstances[0].activeTabId,worker.activeTabId);
    }
  });
  await check('queue recovery fresh workers preserve an old user tab when the same learner assignment has an unknown revision',async()=>{
    const rows=facRows(1).map(row=>{const url=new URL(row.url);url.searchParams.set('facAttempt','2');url.searchParams.sort();return {...row,url:url.href};});
    const native=await backlogFixture({rows}),{f}=native;const old=new URL(rows[0].url);old.searchParams.delete('facAttempt');
    f.tabs.set(30,{id:30,windowId:102,url:old.href,status:'complete'});const original={...f.tabs.get(30)};
    const query=f.chrome.tabs.query;f.chrome.tabs.query=async options=>options?.url?.includes('speed_grader')?[original]:query(options);
    f.setFetch(async()=>authorized(f));await f.api.handle(native.request);const done=await finishQueue(f, undefined, {instructorCloses:true});
    assert.equal(done.queueCounts.needsReview,1);assert.equal(native.opened.length,0);assert.deepEqual(f.tabs.get(30),original);assert.equal(clickCount(native.pages,'trigger'),0);
  });
  await check('queue recovery permits a distinct explicitly attested revision while preserving the old user tab',async()=>{
    const rows=facRows(1).map(row=>{const url=new URL(row.url);url.searchParams.set('facAttempt','2');url.searchParams.sort();return {...row,url:url.href};});
    const native=await backlogFixture({rows}),{f}=native;const old=new URL(rows[0].url);old.searchParams.set('facAttempt','1');
    const original={id:30,windowId:102,url:old.href,status:'complete'};f.tabs.set(30,original);
    const query=f.chrome.tabs.query;f.chrome.tabs.query=async options=>options?.url?.includes('speed_grader')?[original]:query(options);
    f.setFetch(async()=>authorized(f));await f.api.handle(native.request);const done=await finishQueue(f, undefined, {instructorCloses:true});
    assert.equal(done.queueCounts.drafted,1);assert.equal(done.queueCounts.needsReview,0);assert.equal(native.opened.length,1);assert.deepEqual(f.tabs.get(30),original);assert.equal(clickCount(native.pages,'trigger'),1);
  });
}
