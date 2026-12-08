import assert from 'node:assert/strict';

export default async function verifyFacSignIn({check,backlogFixture,facRows,finishQueue,clickCount}) {
  const fac='https://fac.strayer.edu/grading/needs-grading';
  const sso='https://signon.strayer.edu/as/authorization.oauth2?client_id=synthetic';
  const alarm='ta-worker:instance-a';
  const stored=f=>f.storage.workerInstances.find(worker=>worker.instanceId==='instance-a');
  const authorized=f=>({ok:true,json:async()=>({...f.storage.dedicatedWorkflowWindows[0]})});
  async function started(){const native=await backlogFixture({rows:facRows(1)});await native.f.api.handle(native.request);await finishQueue(native.f, undefined, {instructorCloses:true});return native;}
  async function tick(f){f.fireAlarm(alarm);await new Promise(resolve=>setImmediate(resolve));return finishQueue(f, undefined, {instructorCloses:true});}

  await check('FAC sign-in original-tab SSO preserves completed work and resumes the same sections without repeating dispatch',async()=>{
    for(const transition of ['committed','pending-out','pending-back']){
      const {f,pages,opened,dom}=await started(),before=structuredClone(stored(f)),reservations=structuredClone(f.storage.watchAttempts),b=structuredClone(f.tabs.get(2));
      Object.assign(f.tabs.get(3),transition==='pending-out'?{url:fac,pendingUrl:sso}:transition==='pending-back'?{url:sso,pendingUrl:fac}:{url:sso});
      let result=await tick(f);assert.equal(result.state,'idle',transition);assert.equal(result.reason,'fac-sign-in-required',transition);
      assert.ok(f.alarms.has(alarm));assert.equal(opened.length,1);assert.equal(clickCount(pages,'trigger'),1);
      assert.deepEqual(stored(f).queueItems,before.queueItems);assert.deepEqual(f.storage.watchAttempts,reservations);assert.deepEqual(f.tabs.get(2),b);
      Object.assign(f.tabs.get(3),{url:fac,pendingUrl:undefined});
      result=await tick(f);assert.equal(result.state,'idle');assert.equal(result.reason,'waiting-new-submission');
      assert.deepEqual(stored(f).queueCourseSections,before.queueCourseSections);assert.deepEqual(f.storage.watchAttempts,reservations);
      dom.state.rows.push({...facRows(1)[0],url:facRows(1)[0].url.replace('student_id=1000','student_id=9999')});dom.render();
      await tick(f);assert.equal(clickCount(pages,'trigger'),2);assert.equal(opened.length,2);assert.deepEqual(f.tabs.get(2),b);
    }
  });
  await check('FAC sign-in foreign redirects and moved original tabs remain blocked without touching other FAC tabs',async()=>{
    for(const changed of ['foreign','lookalike','wrong-path','wrong-window','foreign-pending']){
      const {f,opened}=await started();const tab=f.tabs.get(3);
      tab.url=changed==='foreign'?'https://example.org/':changed==='lookalike'?'https://signon.strayer.edu.evil.example/as/authorization.oauth2':changed==='wrong-path'?'https://signon.strayer.edu/other':sso;
      if(changed==='wrong-window')tab.windowId=999;
      if(changed==='foreign-pending')tab.pendingUrl='https://example.org/';
      const result=await tick(f);assert.equal(result.state,'blocked',changed);assert.equal(f.alarms.has(alarm),false,changed);assert.equal(opened.length,1);
      assert.equal(f.tabs.get(5).url,fac);
    }
  });
  await check('FAC sign-in legacy exact navigation blocks recover in place after return but reject changed section scope and unresolved pointers',async()=>{
    const native=await started(),saved=structuredClone(native.f.storage);
    for(const changed of ['observed-sso','persisted-sso','unobserved','sections','active','status']){
      const state=structuredClone(saved),worker=state.workerInstances[0];worker.state='blocked';worker.reason='watch-evidence-unavailable';worker.status='The selected tab left the FAC Needs Grading queue.';
      if(changed==='sections')worker.queueCourseSections=['CIS376-999-1268'];
      if(changed==='persisted-sso'||changed==='sections')worker.facSignInRecovery=true;
      if(changed==='active'){worker.activeTabId=77;worker.activeKey='unresolved';}
      if(changed==='status')worker.status='A different browser target could not be verified.';
      const {f,opened}=await backlogFixture({saved:state,rows:facRows(1),previousPages:native.pages});
      assert.equal(f.alarms.has(alarm),!['active','status'].includes(changed),changed);
      if(changed==='observed-sso'){
        f.tabs.get(3).url=sso;
        const waiting=await tick(f);assert.equal(waiting.reason,'fac-sign-in-required');
        f.tabs.get(3).url=fac;
      }
      const result=await tick(f);
      assert.equal(result.state,['observed-sso','persisted-sso'].includes(changed)?'idle':'blocked',changed);assert.equal(opened.length,0,changed);
      if(changed==='unobserved')assert.equal(f.alarms.has(alarm),false,'Unobserved old navigation remains blocked for explicit recovery');
      assert.deepEqual(f.storage.watchAttempts,saved.watchAttempts,changed);
    }
  });
  await check('FAC sign-in wrong account and pause during a busy return audit cannot resume or dispatch',async()=>{
    for(const changed of ['account','pause']){
      const {f,pages,opened}=await started();f.tabs.get(3).url=sso;await tick(f);f.tabs.get(3).url=fac;
      if(changed==='account')f.setFetch(async()=>({ok:true,json:async()=>({...f.storage.dedicatedWorkflowWindows[0],ownerId:'other-account'})}));
      else {
        let release,entered;const waiting=new Promise(resolve=>{entered=resolve;});
        f.setFetch(async()=>{entered();await new Promise(resolve=>{release=resolve;});return authorized(f);});
        f.fireAlarm(alarm);await waiting;f.fireAlarm(alarm);
        await f.api.handle({action:'workerPause',ownerId:'account-a',instanceId:'instance-a'});f.setFetch(async()=>authorized(f));release();
      }
      const result=changed==='account'?await tick(f):await finishQueue(f, undefined, {instructorCloses:true});
      assert.equal(result.state,'paused',changed);assert.equal(opened.length,1);assert.equal(clickCount(pages,'trigger'),1);assert.equal(f.alarms.has(alarm),false);
    }
  });
  await check('FAC sign-in recovery preserves uncertain dispatch reservations and never requeues their held attempts',async()=>{
    const native=await started(),saved=structuredClone(native.f.storage),worker=saved.workerInstances[0];
    Object.assign(worker,{state:'blocked',reason:'watch-evidence-unavailable',status:'The selected tab left the FAC Needs Grading queue.'});
    worker.facSignInRecovery=true;
    worker.queueItems[0].state='needsReview';worker.queueItems[0].reason='Feedback generation was dispatched; inspect the preserved draft.';
    for(const marker of Object.values(saved.watchAttempts))marker.state='dispatched';
    const expectedItems=structuredClone(worker.queueItems),expectedReservations=structuredClone(saved.watchAttempts);
    const {f,opened}=await backlogFixture({saved,rows:facRows(1),previousPages:native.pages});
    const result=await tick(f);assert.equal(result.state,'idle');assert.equal(result.queueCounts.needsReview,1);
    assert.equal(opened.length,0);assert.deepEqual(stored(f).queueItems,expectedItems);assert.deepEqual(f.storage.watchAttempts,expectedReservations);
  });
}
