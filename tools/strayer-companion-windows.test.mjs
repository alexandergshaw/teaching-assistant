import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const extension = new URL('./strayer-companion/', import.meta.url);
const firstInstance = '22222222-2222-4222-8222-222222222222';
const secondInstance = '33333333-3333-4333-8333-333333333333';
const workflowId = '11111111-1111-4111-8111-111111111111';
const exactUrl = 'https://course.example.edu/grade?assignment=3&view=all#rubric';
let fixtureSeed = 0;
export function windowFixture(saved) {
  const storage = structuredClone(saved?.storage || {});
  const tabs = new Map(saved?.tabs || []), windows = new Map(saved?.windows || []), probes = new Map(saved?.probes || []);
  const events = {}, dimensions = [], created = [], captures = [];
  let uuid = ++fixtureSeed * 100, nextWindow = 300, nextTab = 400, clock = 10000, permission = false, currentOwner = 'owner-a', captureHook, conversionFailure = false;
  const event = name => ({addListener(fn){(events[name] ||= []).push(fn);}});
  const fire = (name,...args) => {for(const fn of events[name]||[])fn(...args);};
  const key = value => `${value.workflowId}:${value.instanceId}`;
  const clone = value => structuredClone(value);
  const chrome = {
    storage:{session:{async get(key){return {[key]:clone(storage[key])};},async set(value){Object.assign(storage,clone(value));},async remove(key){delete storage[key];}}},
    alarms:{async create(){},async clear(){},onAlarm:event('alarm')},
    action:{onClicked:event('toolbar'),async setBadgeText(){}},
    runtime:{getURL:file=>`chrome-extension://fixture/${file}`,onMessageExternal:event('external')},
    tabs:{onActivated:event('activated'),onUpdated:event('updated'),onDetached:event('detached'),onRemoved:event('removed'),
      async query(query){return [...tabs.values()].filter(tab=>(query.windowId===undefined||tab.windowId===query.windowId)&&(!query.active||tab.active)&&(!query.url||tab.url?.startsWith('https://canvas.strayer.edu/'))).map(clone);},
      async get(id){if(!tabs.has(id))throw Error('Missing tab');return clone(tabs.get(id));},
      async update(id,change){const tab=tabs.get(id);if(!tab)throw Error('Missing tab');if(change.active){for(const other of tabs.values())if(other.windowId===tab.windowId)other.active=other.id===id;fire('activated',{tabId:id,windowId:tab.windowId});}Object.assign(tab,change);return clone(tab);},
      async create(change){return {id:++nextTab,url:change.url};},
      async captureVisibleTab(id){captures.push(id);if(!permission)throw Error('activeTab or all_urls permission required');if(captureHook)await captureHook();return 'data:image/png;base64,AQID';},
    },
    windows:{async create(options){created.push(clone(options));while(windows.has(nextWindow+1))nextWindow++;while(tabs.has(nextTab+1))nextTab++;const id=++nextWindow,tabId=++nextTab;const tab={id:tabId,windowId:id,url:options.url,status:'complete',active:true,documentId:`doc-${tabId}`};tabs.set(tabId,tab);windows.set(id,{id,type:'normal',focused:true});return {...windows.get(id),tabs:[clone(tab)]};},
      async get(id,options){if(!windows.has(id))throw Error('No window with id: '+id);return {...clone(windows.get(id)),...(options?.populate?{tabs:[...tabs.values()].filter(tab=>tab.windowId===id).map(clone)}:{})};},
      async update(id,change){if(!windows.has(id))throw Error('No window with id: '+id);Object.assign(windows.get(id),change);return clone(windows.get(id));},
      async remove(id){windows.delete(id);for(const tab of [...tabs.values()])if(tab.windowId===id){tabs.delete(tab.id);fire('removed',tab.id,{windowId:id});}}},
    webNavigation:{async getAllFrames({tabId}){const tab=tabs.get(tabId);return tab?[{frameId:0,documentId:tab.documentId,url:tab.url,documentLifecycle:'active'}]:[];}},
    permissions:{async request(){permission=true;return true;},async remove(){permission=false;return true;}},
  };
  const context=vm.createContext({URL,URLSearchParams,console,Set,AbortController,Blob,Uint8Array,atob,btoa,setTimeout,clearTimeout,Date:{now:()=>clock},
    crypto:{randomUUID:()=>`00000000-0000-4000-8000-${String(++uuid).padStart(12,'0')}`},chrome,
    importScripts:file=>vm.runInContext(readFileSync(new URL(file,extension),'utf8'),context),
    fetch:async request=>{const url=new URL(request);const probe=probes.get(`${url.searchParams.get('workflowId')}:${url.searchParams.get('instanceId')}`);return {ok:!!probe&&probe.ownerId===currentOwner,json:async()=>clone(probe)};},
    createImageBitmap:async()=>({width:1920,height:1080,close(){}}),
    OffscreenCanvas:class{constructor(width,height){this.width=width;this.height=height;dimensions.push([width,height]);}getContext(){return {drawImage(){}};}async convertToBlob(){if(conversionFailure)throw Error('Conversion failed');return new Blob([new Uint8Array([4,5,6])],{type:'image/webp'});}},
  });
  vm.runInContext(readFileSync(new URL('worker.js',extension),'utf8')+'\nglobalThis.windowApi={handle};',context);
  const handle=message=>context.windowApi.handle(message);
  const command=async(instanceId=firstInstance,url=exactUrl)=>{
    const binding=(await handle({action:'workerWindows'})).bindingToken;
    const value={ownerId:'owner-a',workflowId,instanceId,url,windowId:null,bindingToken:null,dedicatedWindowSession:null,institutionId:'school-a',institutionOrigin:'https://lms.example.edu',institutionRevision:0};
    if(!probes.has(key(value)))probes.set(key(value),value);
    return {action:'workflowWindowOpen',ownerId:'owner-a',workflowId,instanceId,url,bindingToken:binding};
  };
  const claim=record=>{const value=probes.get(key(record));Object.assign(value,{windowId:record.windowId,dedicatedWindowSession:record.dedicatedWindowSession});};
  return {handle,command,claim,chrome,storage,tabs,windows,probes,created,captures,dimensions,
    permission(value){permission=value;},owner(value){currentOwner=value;},onCapture(fn){captureHook=fn;},conversionFailure(value){conversionFailure=value;},advance(){clock+=1000;},
    navigate(id,url){const tab=tabs.get(id);tab.url=url;tab.documentId+='-next';fire('updated',id,{url});},
    activate(id){const tab=tabs.get(id);for(const other of tabs.values())if(other.windowId===tab.windowId)other.active=other.id===id;fire('activated',{tabId:id,windowId:tab.windowId});},
    split(id,value){tabs.get(id).splitViewId=value;fire('updated',id,{splitViewId:value});},
    snapshot(){return clone({storage,tabs:[...tabs],windows:[...windows],probes:[...probes]});},
  };
}
let passed=0;
async function check(name,fn){await fn();passed++;console.log('PASS '+name);}
await check('dedicated child Open creates one real normal-window request with exact params and fragment and never grades',async()=>{
  const f=windowFixture(),request=await f.command();const first=(await f.handle(request)).window;
  assert.equal(first.provisional,true);assert.equal(first.url,exactUrl);assert.equal(f.created[0].type,'normal');assert.equal(f.created[0].url,exactUrl);assert.equal(f.captures.length,0);assert.equal(f.storage.workerInstances,undefined);
  const retry=(await f.handle(request)).window;assert.equal(retry.windowId,first.windowId);assert.equal(f.created.length,1);
  f.claim(first);const focused=(await f.handle({...request,action:'workflowWindowFocus'})).window;assert.equal(focused.state,'permission-required');assert.equal(focused.preview,undefined);
});
await check('distinct child instances of the same workflow get separate windows and downscaled ephemeral thumbnails',async()=>{
  const f=windowFixture();f.permission(true);const a=await f.command(),b=await f.command(secondInstance);
  const first=(await f.handle(a)).window,second=(await f.handle(b)).window;f.claim(first);f.claim(second);assert.notEqual(first.windowId,second.windowId);
  const image=(await f.handle({...a,action:'workflowWindowFocus'})).window;assert.match(image.preview,/^data:image\/webp;base64,/);assert.notEqual(image.preview,'data:image/png;base64,AQID');assert.deepEqual(f.dimensions[0],[360,203]);
  assert.ok(!JSON.stringify(f.storage).includes('data:image'));assert.equal(f.storage.workerInstances,undefined);
});
await check('same-origin activity stays previewable while cross-origin pending split and inactive targets cannot leak pixels',async()=>{
  const f=windowFixture();f.permission(true);const request=await f.command(),record=(await f.handle(request)).window;f.claim(record);await f.handle({...request,action:'workflowWindowFocus'});f.advance();
  f.navigate(record.tabId,'https://course.example.edu/next?student=2#report');assert.ok((await f.handle({...request,action:'workflowWindowCapture'})).window.preview);
  for(const reason of ['origin','pending','split','inactive']){
    f.advance();f.navigate(record.tabId,exactUrl);f.tabs.get(record.tabId).pendingUrl=undefined;f.split(record.tabId,-1);f.tabs.get(record.tabId).active=true;
    if(reason==='origin')f.navigate(record.tabId,'https://unrelated.example/');
    if(reason==='pending')f.tabs.get(record.tabId).pendingUrl='https://unrelated.example/';
    if(reason==='split')f.split(record.tabId,1);
    if(reason==='inactive')f.tabs.get(record.tabId).active=false;
    await assert.rejects(f.handle({...request,action:'workflowWindowCapture'}));
  }
});
await check('mid-capture tab switch navigation document replacement split or account change discards all pixels',async()=>{
  for(const reason of ['switch','navigation','document','split','owner','assignment']){
    const f=windowFixture();f.permission(true);const request=await f.command(),record=(await f.handle(request)).window;f.claim(record);
    f.onCapture(async()=>{if(reason==='switch'){f.tabs.set(900,{id:900,windowId:record.windowId,url:'https://unrelated.example/',active:true});f.activate(900);f.activate(record.tabId);}if(reason==='navigation')f.navigate(record.tabId,'https://course.example.edu/different');if(reason==='document')f.tabs.get(record.tabId).documentId+='-replacement';if(reason==='split')f.split(record.tabId,1);if(reason==='owner')f.owner('owner-b');if(reason==='assignment')f.probes.get(`${workflowId}:${firstInstance}`).institutionRevision++;});
    await assert.rejects(f.handle({...request,action:'workflowWindowFocus'}));assert.ok(!JSON.stringify(f.storage).includes('data:image'));
  }
});
await check('manual grading windows and stale browser sessions are never silently replaced',async()=>{
  const f=windowFixture(),request=await f.command();f.probes.get(`${workflowId}:${firstInstance}`).windowId=55;
  await assert.rejects(f.handle(request),/manually selected|foreign/);assert.equal(f.created.length,0);
  await assert.rejects(f.handle({...request,bindingToken:'old-session'}),/session changed/);
});
await check('idle reassignment including A to B to A detaches old previews and opens a fresh physical child window',async()=>{
  const f=windowFixture(),request=await f.command(),first=(await f.handle(request)).window;f.claim(first);await f.handle({...request,action:'workflowWindowFocus'});
  const probe=f.probes.get(`${workflowId}:${firstInstance}`);Object.assign(probe,{windowId:null,dedicatedWindowSession:null,institutionRevision:2});
  assert.equal((await f.handle({action:'workflowWindowStatus',ownerId:'owner-a'})).windows.length,0);
  await assert.rejects(f.handle({...request,action:'workflowWindowFocus'}),/assignment changed/);
  const next=(await f.handle(request)).window;assert.notEqual(next.windowId,first.windowId);assert.equal(next.institutionRevision,2);assert.ok(f.windows.has(first.windowId));
});
await check('status omits all private binding metadata after owner scope or saved URL becomes unavailable',async()=>{
  const f=windowFixture(),request=await f.command();await f.handle(request);f.owner('owner-b');
  const status=await f.handle({action:'workflowWindowStatus',ownerId:'owner-a'});assert.equal(status.windows.length,0);assert.ok(!JSON.stringify(status).includes(exactUrl));
});
await check('status also omits binding metadata when the account changes during Chrome inspection',async()=>{
  const f=windowFixture(),request=await f.command();await f.handle(request);
  const get=f.chrome.tabs.get;f.chrome.tabs.get=async id=>{const tab=await get(id);f.owner('owner-b');return tab;};
  const status=await f.handle({action:'workflowWindowStatus',ownerId:'owner-a'});assert.equal(status.windows.length,0);assert.ok(!JSON.stringify(status).includes(exactUrl));
});
await check('closed owned dedicated windows can be reopened and unsafe rollback never closes used browsing',async()=>{
  const f=windowFixture(),request=await f.command(),first=(await f.handle(request)).window;f.claim(first);await f.handle({...request,action:'workflowWindowFocus'});await f.chrome.windows.remove(first.windowId);
  const reopened=(await f.handle(request)).window;assert.equal(reopened.previousWindowClosed,true);assert.notEqual(reopened.windowId,first.windowId);
  f.navigate(reopened.tabId,'https://course.example.edu/user-activity');await assert.rejects(f.handle({...request,action:'workflowWindowRelease'}),/changed|browsing/);assert.ok(f.windows.has(reopened.windowId));
});
await check('thumbnail conversion failure has no raw screenshot fallback and consent stays explicit',async()=>{
  const f=windowFixture(),request=await f.command(),record=(await f.handle(request)).window;f.claim(record);f.permission(true);f.conversionFailure(true);
  await assert.rejects(f.handle({...request,action:'workflowWindowFocus'}),/Conversion failed/);
  const consent=(await f.handle({...request,action:'workflowWindowConsent'})).window;assert.equal(consent.consentRequired,true);assert.equal(consent.preview,undefined);
});
await check('shared browser-session context reuses its exact dedicated marker after service-worker reload',async()=>{
  const original=windowFixture(),request=await original.command(),record=(await original.handle(request)).window;original.claim(record);await original.handle({...request,action:'workflowWindowFocus'});
  const restored=windowFixture(original.snapshot()),same=await restored.command();
  assert.equal(same.bindingToken,request.bindingToken);
  assert.equal((await restored.handle(same)).window.windowId,record.windowId);assert.equal(restored.created.length,0);assert.equal(restored.captures.length,1);
});
await check('fresh browser repairs a confirmed absent dedicated window but never steals reused numeric IDs',async()=>{
  for(const collision of [false,true]){
    const original=windowFixture(),request=await original.command(),record=(await original.handle(request)).window;original.claim(record);await original.handle({...request,action:'workflowWindowFocus'});
    const state=original.snapshot();state.storage={};state.tabs=[];state.windows=[];
    if(collision){state.tabs=[[900,{id:900,windowId:record.windowId,url:'https://unrelated.example/',active:true,status:'complete'}]];state.windows=[[record.windowId,{id:record.windowId,type:'normal'}]];}
    const fresh=windowFixture(state),next=await fresh.command();assert.notEqual(next.bindingToken,request.bindingToken);
    if(!collision){
      const repaired=(await fresh.handle(next)).window;
      assert.equal(repaired.previousWindowId,record.windowId);assert.equal(repaired.previousDedicatedWindowSession,record.dedicatedWindowSession);
      assert.equal(repaired.previousWindowClosed,true);assert.equal(repaired.provisional,true);assert.equal(fresh.created.length,1);assert.equal(fresh.captures.length,0);
      assert.equal(fresh.probes.get(`${workflowId}:${firstInstance}`).windowId,record.windowId,'only the app CAS may commit the replacement');
      fresh.claim(repaired);assert.equal((await fresh.handle({...next,action:'workflowWindowFocus'})).window.windowId,repaired.windowId);
      assert.equal(fresh.storage.workerInstances,undefined);continue;
    }
    await assert.rejects(fresh.handle(next),/still open/);assert.equal(fresh.created.length,0);assert.equal(fresh.captures.length,0);
    // The explicit authenticated CAS detach is owned by the account domain.
    // Model its resulting snapshot; this companion never clears server state.
    const probe=fresh.probes.get(`${workflowId}:${firstInstance}`);Object.assign(probe,{windowId:null,dedicatedWindowSession:null,institutionRevision:probe.institutionRevision+1});
    const opened=(await fresh.handle(next)).window;assert.equal(opened.provisional,true);assert.equal(opened.institutionRevision,1);assert.equal(fresh.captures.length,0);
    if(collision){assert.notEqual(opened.windowId,record.windowId);assert.equal(fresh.tabs.get(900).url,'https://unrelated.example/');}
    assert.ok(original.windows.has(record.windowId),'disconnect must leave old browser browsing open');
  }
});
await check('closed matching local records from an earlier session recover without weakening foreign-record guards',async()=>{
  for(const foreign of [false,true]){
    const original=windowFixture(),request=await original.command(),record=(await original.handle(request)).window;original.claim(record);
    const state=original.snapshot();delete state.storage.workerBindingToken;state.tabs=[];state.windows=[];
    // Retain the dedicated record but model a new companion binding explicitly.
    state.storage.dedicatedWorkflowWindows[0].bindingToken='earlier-session';
    if(foreign)state.storage.dedicatedWorkflowWindows[0].dedicatedWindowSession='foreign-session';
    const fresh=windowFixture(state),next=await fresh.command();
    if(foreign){await assert.rejects(fresh.handle(next),/earlier Chrome session/);assert.equal(fresh.created.length,0);}
    else {const repaired=(await fresh.handle(next)).window;assert.equal(repaired.previousWindowClosed,true);assert.equal(repaired.previousDedicatedWindowSession,record.dedicatedWindowSession);assert.equal(fresh.created.length,1);}
  }
});
await check('unavailable Chrome inspection cannot authorize replacement without a local record',async()=>{
  const f=windowFixture(),request=await f.command(),probe=f.probes.get(`${workflowId}:${firstInstance}`);
  Object.assign(probe,{windowId:55,dedicatedWindowSession:'old-dedicated'});
  for(const message of ['Chrome inspection unavailable','Missing window permission','Invalid window ID','No window with id: 99.']){
    f.chrome.windows.get=async()=>{throw Error(message);};
    await assert.rejects(f.handle(request));assert.equal(f.created.length,0);assert.equal(f.captures.length,0);
  }
});
await check('explicit queue preparation waits for another app tab preview and rechecks authority after it finishes',async()=>{
  for(const changeOwner of [false,true]){
    const f=windowFixture(),request=await f.command(),probe=f.probes.get(`${workflowId}:${firstInstance}`);
    probe.institutionOrigin='https://canvas.strayer.edu';
    const record=(await f.handle(request)).window;f.claim(record);f.permission(true);
    const queueUrl='https://fac.strayer.edu/grading/needs-grading';
    f.tabs.set(901,{id:901,windowId:record.windowId,url:queueUrl,active:false,status:'complete'});
    let release,entered;const capturing=new Promise(resolve=>{entered=resolve;});
    f.onCapture(async()=>{entered();await new Promise(resolve=>{release=resolve;});});
    const preview=f.handle({...request,action:'workflowWindowFocus'});await capturing;
    let settled=false;
    const preparation=f.handle({action:'workerPrepareQueue',ownerId:'owner-a',workflowId,instanceId:firstInstance,institutionId:'school-a',
      windowId:record.windowId,dedicatedWindowSession:record.dedicatedWindowSession,bindingToken:request.bindingToken});
    preparation.then(()=>{settled=true;},()=>{settled=true;});
    await new Promise(resolve=>setTimeout(resolve,0));assert.equal(settled,false,'Start waits for the active preview instead of failing');
    await assert.rejects(f.handle({...request,action:'workflowWindowCapture'}),/queue is being prepared/,'later preview work cannot starve the queued Start');
    if(changeOwner)f.owner('owner-b');release();
    if(changeOwner){await assert.rejects(preview);await assert.rejects(preparation,/original account|assignment/);}
    else {await preview;assert.equal((await preparation).queueTab.id,901);}
    assert.equal(f.created.length,1);assert.equal(f.storage.workerInstances,undefined);
  }
});
await check('missing dedicated windows remain protected while an idle paused or manual execution exists',async()=>{
  for(const state of ['idle','paused','manual']){
    const f=windowFixture({storage:{workerInstances:[{ownerId:'owner-a',instanceId:firstInstance,state,mode:'queue'}]}}),request=await f.command();
    Object.assign(f.probes.get(`${workflowId}:${firstInstance}`),{windowId:55,dedicatedWindowSession:'old-dedicated'});
    await assert.rejects(f.handle(request),/execution/);assert.equal(f.created.length,0);
  }
});
await check('explicit Open waits for cross-tab preview when the saved dashboard is absent from workerWindows',async()=>{
  const f=windowFixture(),request=await f.command(),record=(await f.handle(request)).window;f.claim(record);f.permission(true);
  let release,entered;const capturing=new Promise(resolve=>{entered=resolve;});
  f.onCapture(async()=>{entered();await new Promise(resolve=>{release=resolve;});});
  const preview=f.handle({...request,action:'workflowWindowFocus'});await capturing;
  let settled=false;const opening=f.handle(request);opening.then(()=>{settled=true;},()=>{settled=true;});
  await new Promise(resolve=>setTimeout(resolve,0));assert.equal(settled,false);
  f.onCapture(undefined);release();await preview;
  assert.equal((await opening).window.windowId,record.windowId);assert.equal(f.created.length,1);
});
await check('Start keeps priority when an Open already waits behind an active preview',async()=>{
  const f=windowFixture(),request=await f.command(),probe=f.probes.get(`${workflowId}:${firstInstance}`);
  probe.institutionOrigin='https://canvas.strayer.edu';
  const record=(await f.handle(request)).window;f.claim(record);f.permission(true);
  f.tabs.set(901,{id:901,windowId:record.windowId,url:'https://fac.strayer.edu/grading/needs-grading',active:false,status:'complete'});
  let release,entered;const capturing=new Promise(resolve=>{entered=resolve;});
  f.onCapture(async()=>{entered();await new Promise(resolve=>{release=resolve;});});
  const preview=f.handle({...request,action:'workflowWindowFocus'});await capturing;
  const opening=f.handle(request);const deniedOpen=assert.rejects(opening,/queue is being prepared/);
  await new Promise(resolve=>setTimeout(resolve,0));
  const preparing=f.handle({action:'workerPrepareQueue',ownerId:'owner-a',workflowId,instanceId:firstInstance,institutionId:'school-a',
    windowId:record.windowId,dedicatedWindowSession:record.dedicatedWindowSession,bindingToken:request.bindingToken});
  await new Promise(resolve=>setTimeout(resolve,0));f.onCapture(undefined);release();
  await preview;await deniedOpen;assert.equal((await preparing).queueTab.id,901);
  assert.equal(f.created.length,1);assert.equal(f.probes.get(`${workflowId}:${firstInstance}`).windowId,record.windowId);
  assert.equal(f.storage.workerInstances,undefined);
});
await check('fresh-browser recovery preserves manual or execution-bound rows and drops capture when association is disconnected',async()=>{
  for(const mode of ['manual','execution']){
    const f=windowFixture(),request=await f.command(),probe=f.probes.get(`${workflowId}:${firstInstance}`);
    Object.assign(probe,{windowId:55,dedicatedWindowSession:mode==='execution'?'old-dedicated':null,bindingToken:mode==='execution'?'grading-session':null});
    await assert.rejects(f.handle(request));assert.equal(f.created.length,0);assert.equal(f.captures.length,0);
  }
  const f=windowFixture();f.permission(true);const request=await f.command(),record=(await f.handle(request)).window;f.claim(record);
  f.onCapture(async()=>{Object.assign(f.probes.get(`${workflowId}:${firstInstance}`),{windowId:null,dedicatedWindowSession:null,institutionRevision:1});});
  await assert.rejects(f.handle({...request,action:'workflowWindowFocus'}),/assignment changed/);assert.ok(!JSON.stringify(f.storage).includes('data:image'));
});
console.log(`${passed} dedicated-window regression checks passed.`);
