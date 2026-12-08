import assert from 'node:assert/strict';
import {windowFixture} from './strayer-companion-windows.test.mjs';

let passed=0;
async function check(name,fn){await fn();passed++;console.log('PASS independent '+name);}
function gate(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
const probeFor=(fixture,request)=>fixture.probes.get(`${request.workflowId}:${request.instanceId}`);

await check('failed preview releases the shared lock and an already waiting Open safely revalidates',async()=>{
  const f=windowFixture(),request=await f.command(),record=(await f.handle(request)).window;f.claim(record);f.permission(true);
  const entered=gate(),release=gate();
  f.onCapture(async()=>{entered.resolve();await release.promise;throw Error('Independent failed preview');});
  const preview=f.handle({...request,action:'workflowWindowFocus'});
  await entered.promise;
  const opening=f.handle(request);
  f.onCapture(undefined);release.resolve();assert.equal((await preview).window.state,'permission-required');
  assert.equal((await opening).window.windowId,record.windowId);
  assert.equal(f.created.length,1);assert.equal(f.storage.workerInstances,undefined);
});

await check('simultaneous explicit Opens create at most one physical window and never start execution',async()=>{
  const f=windowFixture(),request=await f.command(),entered=gate(),release=gate();
  const create=f.chrome.windows.create;
  f.chrome.windows.create=async options=>{entered.resolve();await release.promise;return create(options);};
  const first=f.handle(request);await entered.promise;
  const second=f.handle(request);release.resolve();
  const [a,b]=await Promise.all([first,second]);
  assert.equal(a.window.windowId,b.window.windowId);assert.equal(f.created.length,1);
  assert.equal(f.storage.workerInstances,undefined);assert.equal(f.captures.length,0);
});

await check('rejected thumbnail conversion releases a waiting Open without retaining a failed operation lock',async()=>{
  const f=windowFixture(),request=await f.command(),record=(await f.handle(request)).window;f.claim(record);f.permission(true);
  const entered=gate(),release=gate();f.conversionFailure(true);
  f.onCapture(async()=>{entered.resolve();await release.promise;});
  const preview=f.handle({...request,action:'workflowWindowFocus'}),failed=assert.rejects(preview,/Conversion failed/);
  await entered.promise;const opening=f.handle(request);
  f.onCapture(undefined);release.resolve();await failed;
  assert.equal((await opening).window.windowId,record.windowId);assert.equal(f.created.length,1);
});

await check('assignment compare-and-swap changes during creation reject the provisional response without capture or execution',async()=>{
  for(const change of ['window','session','institution','revision','url','binding','owner']){
    const f=windowFixture(),request=await f.command(),create=f.chrome.windows.create;
    f.chrome.windows.create=async options=>{
      const created=await create(options),probe=probeFor(f,request);
      if(change==='window')probe.windowId=777;
      if(change==='session')probe.dedicatedWindowSession='other-dedicated';
      if(change==='institution')probe.institutionId='other-school';
      if(change==='revision')probe.institutionRevision++;
      if(change==='url')probe.url='https://course.example.edu/reassigned';
      if(change==='binding')probe.bindingToken='execution-session';
      if(change==='owner')f.owner('owner-b');
      return created;
    };
    await assert.rejects(f.handle(request),/account|assignment|saved|original/i,change);
    assert.equal(f.created.length,1,change);assert.equal(f.captures.length,0,change);
    assert.equal(f.storage.workerInstances,undefined,change);
  }
});

await check('Open timeout preserves the active preview lock until late completion and permits a later explicit retry',async()=>{
  const f=windowFixture(),request=await f.command(),record=(await f.handle(request)).window;f.claim(record);f.permission(true);
  const entered=gate(),release=gate();f.onCapture(async()=>{entered.resolve();await release.promise;});
  const preview=f.handle({...request,action:'workflowWindowFocus'});await entered.promise;
  const start=Date.now();await assert.rejects(f.handle(request),/preview is still updating/);
  assert.ok(Date.now()-start>=3900,'Open must wait for the existing bounded preview deadline');
  assert.equal(f.created.length,1);assert.equal(f.captures.length,1);
  await assert.rejects(f.handle({...request,action:'workflowWindowCapture'}),/being updated/);
  f.onCapture(undefined);release.resolve();await preview;
  assert.equal((await f.handle(request)).window.windowId,record.windowId);
  assert.equal(f.created.length,1);assert.equal(f.storage.workerInstances,undefined);
});

await check('queue preparation timeout clears its waiter but leaves the preview locked until late completion',async()=>{
  const f=windowFixture(),request=await f.command();probeFor(f,request).institutionOrigin='https://canvas.strayer.edu';
  const record=(await f.handle(request)).window;f.claim(record);f.permission(true);
  f.tabs.set(901,{id:901,windowId:record.windowId,url:'https://fac.strayer.edu/grading/needs-grading',active:false,status:'complete'});
  const entered=gate(),release=gate();f.onCapture(async()=>{entered.resolve();await release.promise;});
  const preview=f.handle({...request,action:'workflowWindowFocus'});await entered.promise;
  const prepare={action:'workerPrepareQueue',ownerId:request.ownerId,workflowId:request.workflowId,instanceId:request.instanceId,
    institutionId:'school-a',windowId:record.windowId,dedicatedWindowSession:record.dedicatedWindowSession,bindingToken:request.bindingToken};
  await assert.rejects(f.handle(prepare),/Queue preparation timed out/);
  await assert.rejects(f.handle({...request,action:'workflowWindowCapture'}),/being updated/);
  f.onCapture(undefined);release.resolve();await preview;
  assert.equal((await f.handle(prepare)).queueTab.id,901);
  assert.equal(f.created.length,1);assert.equal(f.storage.workerInstances,undefined);
});

console.log(`${passed} independent stale-window checks passed.`);
