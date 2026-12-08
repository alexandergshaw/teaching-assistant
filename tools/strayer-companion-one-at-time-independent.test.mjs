import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('./strayer-companion/assignment-tab-barrier.js',import.meta.url),'utf8');
const attempt=id=>`https://canvas.strayer.edu/courses/12/gradebook/speed_grader?assignment_id=34&facAttempt=2&student_id=${id}`;
function fixture(){
  const tabs=new Map([[1,{id:1,windowId:7,url:'https://fac.strayer.edu/grading/needs-grading'}],[2,{id:2,windowId:8,url:'https://canvas.strayer.edu/'}],[3,{id:3,windowId:9,url:'https://fac.strayer.edu/grading/needs-grading'}]]),alarms=new Set();
  let inspectionError,inventoryError,saves=0;
  let nonce=0;
  const c=vm.createContext({URL,Set,Number,JSON,crypto:{randomUUID:()=>`opening-${++nonce}`},
    chrome:{tabs:{async query(){if(inventoryError)throw Error(inventoryError);return [...tabs.values()];},async get(id){if(inspectionError)throw Error(inspectionError);if(!tabs.has(id))throw Error(`No tab with id: ${id}.`);return tabs.get(id);}},alarms:{async create(name){alarms.add(name);},async clear(name){alarms.delete(name);}}},
    queueBacklog:()=>true,pendingControl:w=>['paused','stopped'].includes(w.state),alarmName:w=>'worker:'+w.instanceId,
    listRead:async(fn,fallback)=>{try{return await fn();}catch{return fallback;}},saveWorkers:async()=>{saves++;},
    running:new Set(),runningAttempts:new Set(),clearQueueTarget:w=>{delete w.activeTabId;delete w.activeKey;delete w.queueCandidate;},
    queueConfiguration:()=>({}),eligibleQueueRow:()=>true,canonicalQueueAttempt:raw=>raw,
    nativeQueueAttempt:raw=>typeof raw==='string'&&raw.includes('/speed_grader?')?{canonical:raw}:null,
  });
  vm.runInContext(source,c);
  const worker=(instanceId='A',windowId=7,tabId=1)=>({instanceId,windowId,tabId,state:'watching',queueItems:[],assignmentAudit:1});
  return {c,tabs,alarms,worker,barrier:(w,o,candidate)=>c.queueAssignmentBarrier(w,o,candidate),error(value){inspectionError=value;},inventoryError(value){inventoryError=value;},saves:()=>saves};
}
let passed=0;
async function check(name,fn){await fn();passed++;console.log('PASS independent one-at-time '+name);}

await check('draft, existing grade, uncertain dispatch and completed-but-open tabs hold without altering evidence',async()=>{
  for(const state of ['drafted','skipped','needsReview','submitted']){
    const f=fixture(),w=f.worker();const item={state,tabId:10,url:attempt(1000),delivery:{phase:'both-confirmed',closed:false,closeRemovalAcknowledged:true},reason:'Preserved fixture evidence'};
    w.queueItems=[item];f.tabs.set(10,{id:10,windowId:7,url:item.url});const before=structuredClone(item);
    assert.equal(await f.barrier(w),false,state);assert.equal(w.reason,'waiting-assignment-closure');assert.deepEqual(item,before);assert.ok(f.tabs.has(10));
    assert.equal(await f.barrier(w),false,'Repeated audit cannot bypass open hold');
    f.tabs.delete(10);w.assignmentAudit++;
    assert.equal(await f.barrier(w),true,state);assert.deepEqual(item,before,'Manual closure releases the barrier without changing automatic closure receipts');
  }
});
await check('moved or redirected held IDs and ambiguous inspection errors cannot authorize another opening',async()=>{
  for(const mode of ['moved','redirected','missing-permission','wrong-missing-id','inventory-failed']){
    const f=fixture(),w=f.worker();w.queueItems=[{state:'needsReview',tabId:10,url:attempt(1000)}];
    f.tabs.set(10,{id:10,windowId:mode==='moved'?99:7,url:mode==='redirected'?'https://unrelated.example/':attempt(1000)});
    if(mode==='missing-permission')f.error('Missing tab permission');
    if(mode==='wrong-missing-id')f.error('No tab with id: 99.');
    if(mode==='inventory-failed')f.inventoryError('Unavailable inventory');
    assert.equal(await f.barrier(w),false,mode);assert.equal(w.reason,'waiting-assignment-closure');assert.ok(f.tabs.has(10));
  }
});
await check('legacy unknown openings remain held while a positively identified closed original ID can release',async()=>{
  const f=fixture(),w=f.worker();w.reviewOpening=true;
  assert.equal(await f.barrier(w),false);w.assignmentAudit++;
  assert.equal(await f.barrier(w),false,'No-ID legacy intent has no proof of safe absence');
  const known=f.worker('known');known.reviewOpening=true;known.reviewTabId=10;f.tabs.set(10,{id:10,windowId:7,url:attempt(1000)});
  assert.equal(await f.barrier(known),false);f.tabs.delete(10);known.assignmentAudit++;
  assert.equal(await f.barrier(known),true);
});
await check('a previously visited and closed URL cannot release a fresh ambiguous opening intent',async()=>{
  const f=fixture(),w=f.worker(),url=attempt(1000);
  w.assignmentTabs=[{id:10,url,closed:true}];w.assignmentOpening={url,beforeIds:[1,2,3],startedAt:Date.now()};
  assert.equal(await f.barrier(w),false,'Old closed reference must not discharge a new opening for the same URL');
  f.tabs.set(11,{id:11,windowId:7,url});w.assignmentAudit++;
  assert.equal(await f.barrier(w),false);f.tabs.delete(11);w.assignmentAudit++;
  assert.equal(await f.barrier(w),false,'A coincident matching URL cannot prove the missing create reply');
});
await check('two empty inventories after a lost create reply cannot defeat a late appearing assignment tab',async()=>{
  const f=fixture(),w=f.worker(),url=attempt(1000);w.assignmentOpening={url,beforeIds:[1,2,3],startedAt:Date.now()};
  assert.equal(await f.barrier(w),false);w.assignmentAudit++;
  assert.equal(await f.barrier(w),false,'A late create can materialize after two empty audits');
  f.tabs.set(10,{id:10,windowId:7,url});w.assignmentAudit++;
  assert.equal(await f.barrier(w),false);assert.equal(w.assignmentOpening.url,url);
  f.tabs.delete(10);w.assignmentAudit++;
  assert.equal(await f.barrier(w),false,'The late matching URL is not an attributable create result');
});
await check('an extension-persisted returned tab ID releases only after that exact tab closes',async()=>{
  const f=fixture(),w=f.worker(),url=attempt(1000);w.assignmentOpening={url,beforeIds:[1,2,3],returnedTabId:10};
  f.tabs.set(10,{id:10,windowId:7,url});assert.equal(await f.barrier(w),false);
  f.tabs.delete(10);assert.equal(await f.barrier(w),true);assert.equal(w.assignmentOpening,undefined);
});
await check('one exact preexisting pending tab may be adopted, while multiple or unrelated in-scope assignments remain preserved',async()=>{
  for(const mode of ['sole','multiple','other-assignment']){
    const f=fixture(),w=f.worker(),url=attempt(1000);w.queueItems=[{state:'pending',url}];
    f.tabs.set(10,{id:10,windowId:7,url:mode==='other-assignment'?attempt(1001):url});
    if(mode==='multiple')f.tabs.set(11,{id:11,windowId:7,url:attempt(1001)});
    assert.equal(await f.barrier(w,{rows:[{url}]},{url}),mode==='sole',mode);
    assert.equal(w.assignmentAdoptUrl,mode==='sole'?url:undefined);assert.ok(f.tabs.has(10));
  }
});
await check('A can hold while CIS110 independently advances through two assignments and B stays untouched',async()=>{
  const f=fixture(),a=f.worker(),cis110=f.worker('110',9,3),b=structuredClone(f.tabs.get(2));
  a.queueItems=[{state:'needsReview',url:attempt(1000),tabId:10}];f.tabs.set(10,{id:10,windowId:7,url:attempt(1000)});
  for(const [id,tabId] of [[1100,20],[1101,21]]){
    assert.deepEqual(await Promise.all([f.barrier(a),f.barrier(cis110)]),[false,true]);
    cis110.queueItems.push({state:'drafted',url:attempt(id),tabId});f.tabs.set(tabId,{id:tabId,windowId:9,url:attempt(id)});
    assert.equal(await f.barrier(cis110),false);f.tabs.delete(tabId);cis110.assignmentAudit++;
    assert.equal(await f.barrier(cis110),true);assert.equal(await f.barrier(a),false);
  }
  assert.deepEqual(f.tabs.get(2),b);assert.ok(f.tabs.has(10));
});
console.log(`${passed} independent one-assignment lifecycle matrices passed.`);
