import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {labPage} from './strayer-companion-assessment.test.mjs';

const source=readFileSync(new URL('./strayer-companion/canvas-delivery.js',import.meta.url),'utf8');
const queueContext=vm.createContext({URL});vm.runInContext(readFileSync(new URL('./strayer-companion/submission-queue.js',import.meta.url),'utf8'),queueContext);
const context=vm.createContext({URL,AbortController,setTimeout,clearTimeout});
vm.runInContext(source,context);
const {parseCanvasDelivery,verifyCanvasDeliveryReceipt}=context;
assert.equal(parseCanvasDelivery(undefined),null);
assert.equal(parseCanvasDelivery(null),null);
const policy={kind:'canvas-assessment-and-comment',protocol:1,closeCompletedTabs:'automation-created-only'};
assert.equal(parseCanvasDelivery(policy).protocol,1);
for(const value of [{...policy,protocol:2},{...policy,extra:true},{...policy,closeCompletedTabs:'all'},'post',[]]) assert.throws(()=>parseCanvasDelivery(value));
const baseline={courseId:'1',assignmentId:'2',learnerId:'3',revision:'2',submissionId:'4',authorId:'5',rubricAssessment:null,comments:[],
  rubric:[{id:'native-1',description:'Criterion',points:24.5,ratings:[{id:'rating-1',description:'Exemplary',points:24.5}]}]};
const plan={ratings:[{criterionId:'native-1',ratingId:'rating-1',points:24.5}],comment:'Specific source-backed feedback.',reservedAt:Date.parse('2026-12-07T12:00:00Z')};
const current={...baseline,rubricAssessment:{'native-1':{rating_id:'rating-1',points:24.5}}};
const native=[{id:'criterion-0',description:'Criterion',ratings:[{id:'rating-0',description:'Exemplary 24.5 pts',points:24.5}]}];
const applied=[{criterionId:'criterion-0',ratingId:'rating-0'}];
assert.equal(context.mapCanvasDeliveryRubric(native,applied,baseline)[0].criterionId,'native-1');
assert.equal(context.mapCanvasDeliveryRubric(native,applied,{...baseline,rubric:[{...baseline.rubric[0],description:'Changed'}]}),null);
assert.equal(context.mapCanvasDeliveryRubric(native,applied,{...baseline,rubric:[null]}),null);
assert.equal(verifyCanvasDeliveryReceipt(baseline,{...current,rubric:[null]},plan,'assessment'),null);
assert.equal(verifyCanvasDeliveryReceipt(baseline,current,plan,'assessment').kind,'canvas-assessment');
for(const changed of [{...current,revision:'1'},{...current,authorId:'6'},{...current,rubricAssessment:{}},
  {...current,rubricAssessment:{'native-1':{rating_id:'rating-1',points:22.05}}},
  {...current,rubricAssessment:{...current.rubricAssessment,extra:{points:0}}}]) assert.equal(verifyCanvasDeliveryReceipt(baseline,changed,plan,'assessment'),null);
assert.equal(verifyCanvasDeliveryReceipt(current,current,plan,'assessment'),null);
const comment={id:'8',authorId:'5',attempt:'2',comment:plan.comment,createdAt:'2026-12-07T12:00:00Z'};
assert.equal(verifyCanvasDeliveryReceipt(baseline,{...current,comments:[comment]},plan,'comment').commentId,'8');
assert.equal(verifyCanvasDeliveryReceipt(baseline,{...current,comments:[{...comment,attempt:null}]},plan,'comment').commentId,'8');
for(const changed of [{...comment,attempt:'1'},{...comment,authorId:'9'},{...comment,comment:'Changed'},{...comment,createdAt:'bad'},{...comment,createdAt:'2026-12-07T11:59:00Z'}])
  assert.equal(verifyCanvasDeliveryReceipt(baseline,{...baseline,comments:[changed]},plan,'comment'),null);
assert.equal(verifyCanvasDeliveryReceipt({...baseline,comments:[comment]},{...baseline,comments:[comment]},plan,'comment'),null);
assert.equal(verifyCanvasDeliveryReceipt(baseline,{...baseline,comments:[comment,{...comment,id:'9'}]},plan,'comment'),null);

const url='https://canvas.strayer.edu/courses/1/gradebook/speed_grader?assignment_id=2&facAttempt=2&student_id=3';
const calls=[];
context.location={href:url,origin:'https://canvas.strayer.edu'};
context.fetch=async(path,options)=>{
  calls.push({path,options});
  return {ok:true,url:'https://canvas.strayer.edu'+path,json:async()=>path.endsWith('/profile')?{id:5,name:'Private Author'}:
    path.includes('/submissions/')?{id:4,assignment_id:2,user_id:3,attempt:2,submission_comments:[],rubric_assessment:null,user:{name:'Private Learner'}}:
    {id:2,rubric:[],group_category_id:null,grade_group_students_individually:false}};
};
const evidence=await context.readCanvasDeliveryEvidence(url);
assert.equal(evidence.ok,true);assert.equal(evidence.value.revision,'2');
assert.equal(JSON.stringify(evidence).includes('Private'),false);
assert.equal(calls.length,3);assert.ok(calls.every(call=>call.options.method==='GET'&&call.options.credentials==='same-origin'&&call.options.redirect==='error'&&call.options.cache==='no-store'));
const validRead=context.fetch;
for(const groupFields of [{},{group_category_id:123,grade_group_students_individually:false},{group_category_id:123,grade_group_students_individually:true},
  {group_category_id:null},{group_category_id:null,grade_group_students_individually:'false'}]){
  context.fetch=async(path,options)=>{const response=await validRead(path,options);if(path==='/api/v1/courses/1/assignments/2')response.json=async()=>({id:2,rubric:[],...groupFields});return response;};
  assert.equal((await context.readCanvasDeliveryEvidence(url)).ok,false,'Unsupported or unknown group scope must refuse before delivery');
}
context.fetch=validRead;
calls.length=0;
assert.equal((await context.readCanvasDeliveryEvidence(url.replace('facAttempt=2','facAttempt=current'))).ok,false);assert.equal(calls.length,0);
context.location.href=url;
context.fetch=async()=>({ok:true,json:async()=>({id:4,assignment_id:2,user_id:3,attempt:1})});
assert.equal((await context.readCanvasDeliveryEvidence(url)).ok,false);
console.log('Canvas delivery read-only policy, receipts and canonical GET checks passed.');

async function deliveryRun({denyReserve=false,lostNativeReply=false,adopted=false,closeFailure=false}={}) {
  const events=[];const body='Specific source-backed feedback.';
  const item={url,title:'Lab',section:'CIS110-030-1268',learnerHash:'local-hash'};
  const tab={id:30,windowId:10,url,status:'complete'};
  const worker={ownerId:'owner',instanceId:'instance',workflowId:'workflow',workflowVersion:1,institutionId:'school',windowId:10,
    tabId:1,appTabId:99,dedicatedWindowSession:'session',bindingToken:'binding',canvasDelivery:policy,queueCourseSections:[item.section]};
  if(!adopted)item.automationTabOwner={ownerId:worker.ownerId,instanceId:worker.instanceId,windowId:10,dedicatedWindowSession:'session',tabId:30,url,nonce:'creation'};
  const baseline={courseId:'1',assignmentId:'2',learnerId:'3',revision:'2',submissionId:'4',authorId:'5',recipientScope:'individual',score:null,observedServerTime:Date.now(),
    rubric:[{id:'native-1',description:'Criterion',points:24.5,ratings:[{id:'rating-1',description:'Exemplary',points:24.5}]}],rubricAssessment:null,comments:[]};
  let persisted=structuredClone(baseline),removed=false;
  const rubric=[{id:'criterion-0',description:'Criterion',ratings:[{id:'rating-0',description:'Exemplary 24.5 pts',points:24.5}]}];
  const applied=[{criterionId:'criterion-0',ratingId:'rating-0'}];
  const report={proof:'native-proof',revision:'2',rubric,top:{documentId:'attempt-doc'},submission:{fingerprint:'source-proof'}};
  const app='https://teaching-assistant-pi.vercel.app';
  const c=vm.createContext({crypto:webcrypto,TextEncoder,URL,setTimeout,clearTimeout,AbortController,Date,appOrigin:app,
    sameNativeQueueUrl:queueContext.sameNativeQueueUrl,nativeQueueAttempt:queueContext.nativeQueueAttempt,
    generalAttemptAction:function generalAttemptAction(){},pendingControl:()=>false,workerAuthorization:async()=>true,workerScope:async()=>{},
    confirmGeneralSource:async()=>{},facAssignmentIdentity:()=>({title:'Lab',revision:'2'}),attemptKey:value=>value,canonicalQueueAttempt:value=>value,
    currentQueueRows:async()=>({rows:[{url,title:'Lab',learnerHash:'local-hash',courseCode:item.section}],courseSections:[item.section]}),
    saveWorkers:async()=>events.push('persist'),boundTab:async()=>tab,
    chrome:{tabs:{get:async id=>{if(id===99)return {id:99,url:app+'/'};if(removed)throw Error(`No tab with id: ${id}.`);return tab;},remove:async id=>{if(closeFailure===true)throw Error('Synthetic Chrome close failure');if(closeFailure==='no-effect'){events.push(`remove-ack:${id}`);return;}events.push(`close:${id}`);removed=true;}},webNavigation:{getAllFrames:async({tabId})=>
      [{frameId:0,url:tabId===99?app+'/':url,frameType:'outermost_frame',documentLifecycle:'active',documentId:tabId===99?'app-doc':'attempt-doc'}]}},
    execute:async(_id,fn,args)=>{
      if(fn.name==='readCanvasDeliveryEvidence')return structuredClone(persisted);
      if(fn.name==='canvasDeliveryControls')return {assessment:{enabled:true},comment:{enabled:true}};
      if(fn.name==='canvasDeliveryLedgerBridge'){
        const phase=args[1].phase;events.push(phase);if(denyReserve&&phase==='reserve-assessment')throw Error('ledger unavailable');return {phase};
      }
      if(args[1]==='captureDraft')return {proof:report.proof,rubric,applied,commentText:body,commentHtml:`<p>${body}</p>`};
      const action=args[1];events.push(action);
      if(action==='submitCanvasAssessment'){persisted.rubricAssessment={'native-1':{rating_id:'rating-1',points:24.5}};persisted.score=24.5;if(lostNativeReply)throw Error('lost native reply');}
      if(action==='submitCanvasComment')persisted.comments.push({id:'8',authorId:'5',attempt:null,comment:body,createdAt:new Date().toISOString()});
      return {verified:true};
    }});
  c.executeGeneralAction=async(_worker,target,action,context,top)=>c.execute(target.id,c.generalAttemptAction,[target.url,action,context],top);
  vm.runInContext(readFileSync(new URL('./strayer-companion/assignment-tab-barrier.js',import.meta.url),'utf8'),c);
  vm.runInContext(source,c);
  let error;try{const completion=await c.deliverCanvasAttempt(worker,tab,item,report,applied);await c.closeCompletedCanvasTab(worker,tab,item,completion);}catch(caught){error=caught;}
  return {events,item,error};
}
const success=await deliveryRun();assert.equal(success.error,undefined);
assert.deepEqual(success.events.filter(event=>event!=='persist'),['reserve-assessment','submitCanvasAssessment','confirm-assessment','reserve-comment','submitCanvasComment','confirm-comment','verifyCanvasCompletion','verifyCanvasCompletion','close:30']);
assert.equal(success.item.delivery.phase,'both-confirmed');assert.equal(success.item.delivery.closed,true);
const adopted=await deliveryRun({adopted:true});assert.equal(adopted.error,undefined);assert.ok(!adopted.events.includes('close:30'));
const failedClose=await deliveryRun({closeFailure:true});assert.equal(failedClose.item.delivery.phase,'both-confirmed');assert.notEqual(failedClose.item.delivery.closed,true);assert.notEqual(failedClose.item.delivery.closeRemovalAcknowledged,true);assert.ok(!failedClose.events.includes('close:30'));
const unconfirmedClose=await deliveryRun({closeFailure:'no-effect'});assert.equal(unconfirmedClose.item.delivery.closeRemovalAcknowledged,true);assert.notEqual(unconfirmedClose.item.delivery.closed,true);assert.ok(!unconfirmedClose.events.includes('close:30'));
const denied=await deliveryRun({denyReserve:true});assert.ok(denied.error);assert.ok(!denied.events.includes('submitCanvasAssessment'));assert.ok(!denied.events.includes('close:30'));
const lost=await deliveryRun({lostNativeReply:true});assert.ok(lost.error);assert.equal(lost.events.filter(event=>event==='submitCanvasAssessment').length,1);
assert.ok(!lost.events.includes('submitCanvasComment'));assert.ok(!lost.events.includes('close:30'));
console.log('Canvas delivery synthetic ledger sequencing, receipt persistence, owned close and uncertain dispatch checks passed.');

const page={body:{isContentEditable:true,innerText:'',innerHTML:'',querySelectorAll:()=>[]},top:{},reportDoc:{},reportSelf:{}};
const lab=labPage(page,'Lab');
lab.root.insertAdjacentHTML('beforeend','<button type="button" id="assessment">Submit Assessment</button><button type="button" id="comment">Submit Comment</button>');
const nativeEvents=[];
for(const id of ['assessment','comment']){
  const button=lab.root.querySelector('#'+id);button.getClientRects=()=>[{}];button.click=()=>nativeEvents.push(id);
}
const nativeContext=vm.createContext({URL,BigInt,Date,setTimeout,clearTimeout,location:{href:url},navigator:{onLine:true},document:page.top,
  window:{frames:[page.reportSelf]},getComputedStyle:()=>({visibility:'visible'})});
vm.runInContext(readFileSync(new URL('./strayer-companion/assignment-assessment.js',import.meta.url),'utf8'),nativeContext);
const localHash=value=>{
  let first=14695981039346656037n,second=7809847782465536322n;
  for(const char of value.toLowerCase().split(' ').sort().join(' ')){first=BigInt.asUintN(64,(first^BigInt(char.codePointAt(0)))*1099511628211n);second=BigInt.asUintN(64,(second^BigInt(char.codePointAt(0)))*1099511628211n);}
  return first.toString(16).padStart(16,'0')+second.toString(16).padStart(16,'0');
};
// labPage uses the existing native test course/assignment identifiers.
const nativeUrl='https://canvas.strayer.edu/courses/12/gradebook/speed_grader?assignment_id=34&student_id=3&facAttempt=2';
nativeContext.location.href=nativeUrl;
const identity={title:'Lab',facTitle:'Lab',facRevision:'2',learnerHash:localHash('Example Learner')};
const inspection=await nativeContext.generalAttemptAction(nativeUrl,'inspect',identity);assert.equal(inspection.ok,true,inspection.error);
const nativeProof={...identity,proof:inspection.value.proof,rubric:inspection.value.rubric,applied:[]};
for(const criterion of nativeProof.rubric){
  const choice={criterionId:criterion.id,ratingId:criterion.ratings[0].id};
  const selected=await nativeContext.generalAttemptAction(nativeUrl,'rating',{...nativeProof,choice});assert.equal(selected.ok,true,selected.error);nativeProof.applied.push(choice);
}
page.body.innerText='Source-backed feedback';page.body.innerHTML='<p>Source-backed feedback</p>';
const captured=await nativeContext.generalAttemptAction(nativeUrl,'captureDraft',nativeProof);assert.equal(captured.ok,true,captured.error);
const frozen={...nativeProof,commentText:captured.value.commentText,commentHtml:captured.value.commentHtml};
const wrongPhase=await nativeContext.generalAttemptAction(nativeUrl,'submitCanvasAssessment',{...frozen,reservedPhase:'reserve-comment'});
assert.equal(wrongPhase.ok,false);assert.deepEqual(nativeEvents,[]);
const assessmentButton=lab.root.querySelector('#assessment');assessmentButton.form={};
assert.equal((await nativeContext.generalAttemptAction(nativeUrl,'submitCanvasAssessment',{...frozen,reservedPhase:'reserve-assessment'})).ok,false);assert.deepEqual(nativeEvents,[]);
assessmentButton.form=null;
assert.equal((await nativeContext.generalAttemptAction(nativeUrl,'submitCanvasAssessment',{...frozen,reservedPhase:'reserve-assessment'})).ok,true);
page.body.innerText='Manual changed feedback';
assert.equal((await nativeContext.generalAttemptAction(nativeUrl,'submitCanvasComment',{...frozen,reservedPhase:'reserve-comment'})).ok,false);assert.deepEqual(nativeEvents,['assessment']);
page.body.innerText=frozen.commentText;
assert.equal((await nativeContext.generalAttemptAction(nativeUrl,'submitCanvasComment',{...frozen,reservedPhase:'reserve-comment'})).ok,true);
assert.deepEqual(nativeEvents,['assessment','comment']);
assert.equal((await nativeContext.generalAttemptAction(nativeUrl,'verifyCanvasCompletion',nativeProof)).ok,false);
page.body.innerText='';page.body.innerHTML='';
assert.equal((await nativeContext.generalAttemptAction(nativeUrl,'verifyCanvasCompletion',nativeProof)).ok,true);
page.body.innerText=frozen.commentText;page.body.innerHTML=frozen.commentHtml;
lab.root.insertAdjacentHTML('beforeend','<input type="checkbox" name="group_comment">');
lab.root.querySelector('input[name="group_comment"]').getClientRects=()=>[];
assert.equal((await nativeContext.generalAttemptAction(nativeUrl,'submitCanvasAssessment',{...frozen,reservedPhase:'reserve-assessment'})).ok,false);
assert.deepEqual(nativeEvents,['assessment','comment']);
console.log('Canvas delivery actual native rubric DOM, typed exact buttons, associated form and edited draft checks passed.');
