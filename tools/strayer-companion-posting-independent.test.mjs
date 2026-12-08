import assert from 'node:assert/strict';
import {parse} from 'node-html-parser';
import {labPage} from './strayer-companion-assessment.test.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const deliveryUrl='https://canvas.strayer.edu/courses/12/gradebook/speed_grader?assignment_id=34&student_id=1000&facAttempt=2';
const deliveryCanonical='https://canvas.strayer.edu/courses/12/gradebook/speed_grader?assignment_id=34&facAttempt=2&student_id=1000';
function deliveryVm(overrides={}) {
  const context=vm.createContext({URL,AbortController,setTimeout,clearTimeout,location:{href:deliveryUrl,origin:'https://canvas.strayer.edu'},...overrides});
  const queueSource=readFileSync(new URL('./strayer-companion/submission-queue.js',import.meta.url),'utf8');
  const start=queueSource.indexOf('function canonicalQueueAttempt(raw)'),end=queueSource.indexOf('function quizQueueWeek(title)',start);
  assert.ok(start>=0&&end>start);vm.runInContext(queueSource.slice(start,end),context);
  vm.runInContext(readFileSync(new URL('./strayer-companion/canvas-delivery.js',import.meta.url),'utf8')+'\nglobalThis.delivery={parseCanvasDelivery,readCanvasDeliveryEvidence,canvasDeliveryControls,verifyCanvasDeliveryReceipt};',context);
  return context;
}

export async function verifyCanvasDeliveryIndependent(check) {
  const baseline={courseId:'12',assignmentId:'34',learnerId:'1000',revision:'2',submissionId:'700',authorId:'800',
    rubric:[{id:'criterion-native-a',description:'Completes required tasks',points:10,ratings:[{id:'rating-native-a',description:'Exemplary',points:10}]},{id:'criterion-native-b',description:'Explains results',points:20,ratings:[{id:'rating-native-b',description:'Developing',points:10}]}],rubricAssessment:{},comments:[]};
  const plan={ratings:[{criterionId:'criterion-native-a',ratingId:'rating-native-a',points:10},{criterionId:'criterion-native-b',ratingId:'rating-native-b',points:10}],comment:'Feedback supported by the submitted lab.',reservedAt:Date.parse('2026-12-07T18:00:00Z')};
  const completed=()=>({...structuredClone(baseline),rubricAssessment:Object.fromEntries(plan.ratings.map(choice=>[choice.criterionId,{rating_id:choice.ratingId,points:choice.points}])),comments:[{id:'900',authorId:'800',attempt:'2',comment:plan.comment,createdAt:'2026-12-07T18:00:00Z'}]});
  await check('independent posting strict explicit protocol rejects malformed or broadened policy',async()=>{
    const {delivery}=deliveryVm();
    const policy={kind:'canvas-assessment-and-comment',protocol:1,closeCompletedTabs:'automation-created-only'};
    assert.deepEqual(JSON.parse(JSON.stringify(delivery.parseCanvasDelivery(policy))),policy);
    assert.equal(delivery.parseCanvasDelivery(undefined),null);
    for(const invalid of [true,[],{}, {...policy,protocol:'1'},{...policy,protocol:2},{...policy,closeCompletedTabs:'all'},{...policy,kind:'comment-only'},{...policy,extra:true}])
      assert.throws(()=>delivery.parseCanvasDelivery(invalid));
  });
  await check('independent posting receipts distinguish assessment and comment and reject partial optimistic or wrong identity evidence',async()=>{
    const {delivery}=deliveryVm();const verify=delivery.verifyCanvasDeliveryReceipt;
    assert.equal(verify(baseline,completed(),plan,'assessment').kind,'canvas-assessment');
    assert.equal(verify(baseline,completed(),plan,'comment').commentId,'900');
    const withoutCommentAttempt=completed();delete withoutCommentAttempt.comments[0].attempt;
    assert.equal(verify(baseline,withoutCommentAttempt,plan,'comment').commentId,'900','Canvas omits comment.attempt; exact unchanged latest submission revision and bounded new comment evidence remain required');
    assert.equal(verify(baseline,{...baseline,grade:20,editor:''},plan,'assessment'),null);
    assert.equal(verify(baseline,{...baseline,grade:20,editor:''},plan,'comment'),null);
    for(const key of ['courseId','assignmentId','learnerId','revision','submissionId','authorId'])for(const action of ['assessment','comment']){
      const current=completed();current[key]='999';assert.equal(verify(baseline,current,plan,action),null,key+' '+action);
    }
    for(const mutation of ['missing-criterion','wrong-rating','wrong-points','extra-criterion','existing-assessment']){
      const current=completed(),before=structuredClone(baseline);
      if(mutation==='missing-criterion')delete current.rubricAssessment['criterion-native-b'];
      if(mutation==='wrong-rating')current.rubricAssessment['criterion-native-b'].rating_id='other';
      if(mutation==='wrong-points')current.rubricAssessment['criterion-native-b'].points=11;
      if(mutation==='extra-criterion')current.rubricAssessment.extra={rating_id:'other',points:0};
      if(mutation==='existing-assessment')before.rubricAssessment=structuredClone(current.rubricAssessment);
      assert.equal(verify(before,current,plan,'assessment'),null,mutation);
    }
    for(const mutation of ['wrong-attempt','wrong-author','wrong-body','no-date','invalid-date','old-date','future-date','no-id','duplicate','already-present']){
      const current=completed(),before=structuredClone(baseline),comment=current.comments[0];
      if(mutation==='wrong-attempt')comment.attempt='1';
      if(mutation==='wrong-author')comment.authorId='801';
      if(mutation==='wrong-body')comment.comment+=' Manual edit';
      if(mutation==='no-date')delete comment.createdAt;
      if(mutation==='invalid-date')comment.createdAt='not-a-date';
      if(mutation==='old-date')comment.createdAt='2026-12-07T17:59:29Z';
      if(mutation==='future-date')comment.createdAt='2026-12-07T18:05:01Z';
      if(mutation==='no-id')delete comment.id;
      if(mutation==='duplicate')current.comments.push({...comment,id:'901'});
      if(mutation==='already-present')before.comments.push({...comment});
      assert.equal(verify(before,current,plan,'comment'),null,mutation);
    }
  });
  await check('independent posting receipt refuses changed native rubric definition even when saved numbers match',async()=>{
    const {delivery}=deliveryVm();
    for(const mutation of ['criterion-id','rating-id','rating-points','missing-definition']){
      const current=completed();
      if(mutation==='criterion-id')current.rubric[0].id='replacement';
      if(mutation==='rating-id')current.rubric[0].ratings[0].id='replacement';
      if(mutation==='rating-points')current.rubric[0].ratings[0].points=9;
      if(mutation==='missing-definition')current.rubric=[];
      assert.equal(delivery.verifyCanvasDeliveryReceipt(baseline,current,plan,'assessment'),null,mutation);
    }
  });
  await check('independent posting evidence reads only canonical Canvas GET endpoints and omits names',async()=>{
    const calls=[];
    const context=deliveryVm({fetch:async(path,options)=>{
      calls.push({path,options});
      const body=path.endsWith('/profile')?{id:800,name:'Private Instructor'}:path.includes('/submissions/')?{id:700,assignment_id:34,user_id:1000,attempt:2,rubric_assessment:{},submission_comments:[],name:'Private Learner'}:{id:34,course_id:12,rubric:baseline.rubric,group_category_id:null,grade_group_students_individually:false};
      return {ok:true,url:'https://canvas.strayer.edu'+path,json:async()=>body};
    }});
    const result=await context.delivery.readCanvasDeliveryEvidence(deliveryUrl);
    assert.equal(result.ok,true);assert.equal(calls.length,3);
    for(const {path,options} of calls){assert.match(path,/^\/api\/v1\//);assert.equal(options.method,'GET');assert.equal(options.credentials,'same-origin');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.equal(options.body,undefined);}
    assert.doesNotMatch(JSON.stringify(result),/Private Learner|Private Instructor/);
    for(const bad of [deliveryUrl+'&facAttempt=3',deliveryUrl.replace('facAttempt=2','facAttempt=current'),deliveryUrl.replace('canvas.strayer.edu','example.org'),deliveryUrl+'#other',deliveryUrl+'&unknown=1']){
      context.location.href=bad;const count=calls.length;assert.equal((await context.delivery.readCanvasDeliveryEvidence(bad)).ok,false);assert.equal(calls.length,count);
    }
  });
  await check('independent posting persisted evidence rejects denial changed attempt and response navigation without retry',async()=>{
    for(const failure of ['denied','redirected','wrong-origin','wrong-assignment','wrong-learner','wrong-attempt','missing-author','changed-location','invalid-json','group-assignment','individually-graded-group']){
      let count=0;
      const context=deliveryVm({fetch:async path=>{
        count++;
        const body=path.endsWith('/profile')?{id:800}:path.includes('/submissions/')?{id:700,assignment_id:34,user_id:1000,attempt:2,submission_comments:[]}:{id:34,rubric:baseline.rubric,group_category_id:null,grade_group_students_individually:false};
        if(failure==='wrong-assignment'&&body.assignment_id)body.assignment_id=35;
        if(failure==='wrong-learner'&&body.user_id)body.user_id=1001;
        if(failure==='wrong-attempt'&&body.attempt)body.attempt=1;
        if(failure==='missing-author'&&path.endsWith('/profile'))delete body.id;
        if(['group-assignment','individually-graded-group'].includes(failure)&&path.endsWith('/assignments/34')){
          body.group_category_id=123;body.grade_group_students_individually=failure==='individually-graded-group';
        }
        if(failure==='changed-location')context.location.href=deliveryUrl.replace('student_id=1000','student_id=1001');
        return {ok:failure!=='denied',redirected:failure==='redirected',url:failure==='wrong-origin'?'https://example.org/api':'https://canvas.strayer.edu'+path,json:async()=>{if(failure==='invalid-json')throw new SyntaxError('bad response');return body;}};
      }});
      assert.equal((await context.delivery.readCanvasDeliveryEvidence(deliveryUrl)).ok,false,failure);
      assert.ok(count<=3,'No evidence endpoint may retry or mutate on '+failure);
    }
  });
  await check('independent posting frozen native alias requires exact numeric identity and matching optional persisted alias',async()=>{
    const alias='aX9pQ1000',nativeUrl='https://canvas.strayer.edu/courses/12/gradebook/speed_grader?student_id=1000&anonymous_id='+alias+'&facAttempt=2&assignment_id=34';
    for(const scenario of ['valid','api-omits-alias','api-alias-conflict','api-alias-without-native','duplicate-alias','alias-only','unknown-param','invalid-alias','changed-url-during-read']){
      let url=scenario==='api-alias-without-native'?deliveryUrl:nativeUrl;
      if(scenario==='duplicate-alias')url+='&anonymous_id=other';
      if(scenario==='alias-only')url=url.replace('student_id=1000&','');
      if(scenario==='unknown-param')url+='&other=1';
      if(scenario==='invalid-alias')url=url.replace(alias,'bad%2Falias');
      const calls=[];const context=deliveryVm({location:{href:url,origin:'https://canvas.strayer.edu'},fetch:async(path,options)=>{
        calls.push({path,options});const body=path.endsWith('/profile')?{id:800}:path.includes('/submissions/')?{id:700,assignment_id:34,user_id:1000,attempt:2,rubric_assessment:{},submission_comments:[],...(scenario==='api-omits-alias'?{}:{anonymous_id:scenario==='api-alias-conflict'?'other':alias})}:{id:34,group_category_id:null,grade_group_students_individually:false,rubric:baseline.rubric};
        if(scenario==='changed-url-during-read')context.location.href=nativeUrl.replace(alias,'changedAlias');
        return {ok:true,url:'https://canvas.strayer.edu'+path,json:async()=>body};
      }});
      const result=await context.delivery.readCanvasDeliveryEvidence(url);assert.equal(result.ok,['valid','api-omits-alias'].includes(scenario),scenario);
      if(result.ok)assert.equal(result.value.anonymousId,alias);
      if(['duplicate-alias','alias-only','unknown-param','invalid-alias'].includes(scenario))assert.equal(calls.length,0,scenario);
      assert.ok(calls.length<=3);for(const call of calls){assert.equal(call.options.method,'GET');assert.ok(!call.path.includes('anonymous_id'));}
    }
  });
  await check('independent posting both persisted receipts reject alias drift after initial native attestation',async()=>{
    const {delivery}=deliveryVm(),before={...baseline,anonymousId:'aX9pQ1000'};
    for(const action of ['assessment','comment']){
      const current={...completed(),anonymousId:'aX9pQ1000'};assert.ok(delivery.verifyCanvasDeliveryReceipt(before,current,plan,action));
      for(const anonymousId of ['changedAlias',null,undefined])assert.equal(delivery.verifyCanvasDeliveryReceipt(before,{...current,anonymousId},plan,action),null,action+' '+anonymousId);
    }
  });
  await check('independent posting native control discovery is read-only and refuses ambiguous or form-associated submit controls',async()=>{
    for(const failure of [null,'duplicate','submit-type','form','form-attribute','formaction','wrong-document']){
      const root=parse('<button type="button">Submit Assessment</button><button type="button">Submit Comment</button><button type="button">Generate Feedback</button>');
      let clicks=0;
      for(const button of root.querySelectorAll('button')){button.getClientRects=()=>[{}];button.click=()=>clicks++;}
      const target=root.querySelector('button');
      if(failure==='duplicate'){const clone=parse('<button type="button">Submit Assessment</button>').querySelector('button');clone.getClientRects=()=>[{}];root.appendChild(clone);}
      if(failure==='submit-type')target.setAttribute('type','submit');
      if(failure==='form')target.form={};
      if(failure==='form-attribute')target.setAttribute('form','outside-form');
      if(failure==='formaction')target.setAttribute('formaction','/post');
      const context=deliveryVm({document:root,getComputedStyle:()=>({visibility:'visible'})});
      if(failure==='wrong-document')context.location.href=deliveryUrl+'&moved=1';
      const result=context.delivery.canvasDeliveryControls(deliveryUrl);
      assert.equal(result.ok,!failure,String(failure));assert.equal(clicks,0);
      if(!failure)assert.equal(result.value.dispatchEnabled,false);
    }
  });
}

// Isolate the final close boundary after valid receipts/native completion. The
// asynchronous durable close-marker write is an observable race boundary.
export async function verifyCanvasCloseBoundaryIndependent(check) {
  await check('independent posting closure rechecks cancellation owner window and document after persisting close intent',async()=>{
    for(const change of ['cancel','owner','window','url','alias','document']){
      let authorized=true,cancelled=false,documentId='same-document';const removed=[];
      const tab={id:10,windowId:101,url:deliveryUrl,status:'complete'};
      const currentTab={...tab};
      const worker={ownerId:'owner',instanceId:'a',windowId:101,tabId:3,dedicatedWindowSession:'dedicated',queueCourseSections:['CIS110-033-1268']};
      const item={url:deliveryCanonical,section:'CIS110-033-1268',title:'Lab',learnerHash:'learner',automationTabOwner:{ownerId:'owner',instanceId:'a',windowId:101,tabId:10,url:deliveryCanonical,dedicatedWindowSession:'dedicated',nonce:'created-here'},
        delivery:{phase:'both-confirmed',assessmentReceiptFingerprint:'assessment',commentReceiptFingerprint:'comment',planFingerprint:'plan'}};
      const completion={planFingerprint:'plan',documentId,nativeContext:{},receiptBaseline:{},receiptPlan:{}};
      const context=deliveryVm({
        workerScope:async()=>{},workerAuthorization:async()=>authorized,pendingControl:()=>cancelled,
        currentQueueRows:async()=>({courseSections:['CIS110-033-1268'],rows:[]}),boundTab:async()=>currentTab,attemptKey:()=> 'key',
        readCanvasDeliveryEvidence:()=>{},generalAttemptAction:()=>{},execute:async()=>({verified:true}),
        saveWorkers:async()=>{
          if(change==='cancel')cancelled=true;
          if(change==='owner')authorized=false;
          if(change==='window')currentTab.windowId=202;
          if(change==='url')currentTab.url='https://canvas.strayer.edu/profile';
          if(change==='alias')currentTab.url=deliveryUrl+'&anonymous_id=lateAlias';
          if(change==='document')documentId='replacement-document';
        },
        chrome:{webNavigation:{getAllFrames:async()=>[{frameId:0,frameType:'outermost_frame',documentId,url:currentTab.url,documentLifecycle:'active'}]},tabs:{remove:async id=>removed.push(id)}},
      });
      // Receipt correctness is independently tested above; here all initial
      // receipts are valid and only the final asynchronous boundary changes.
      context.verifyCanvasDeliveryReceipt=()=>({kind:'canvas-comment'});
      try { await context.closeCompletedCanvasTab(worker,tab,item,completion); }
      catch(error) { assert.match(error.message,/paused|changed|preserved/i); }
      assert.equal(item.delivery.closeRequested,true,'The fixture must reach close-intent persistence before the injected race');
      assert.deepEqual(removed,[],change+' after close-intent persistence must preserve the tab');
    }
  });
  await check('independent posting final native dispatch checks pause and app owner after asynchronous evidence read',async()=>{
    for(const change of ['cancel','owner']){
      let cancelled=false,authorized=true,reads=0;const clicks=[];
      const baseline={observedServerTime:Date.now(),revision:'2',rubricAssessment:null,comments:[]};
      const plan={reservationId:'reservation',fingerprint:'fingerprint',comment:'Draft',commentHtml:'<p>Draft</p>',baseline};
      const context=deliveryVm({
        crypto:{subtle:{}},TextEncoder,
        freezeCanvasDeliveryPlan:async()=>plan,facAssignmentIdentity:()=>({title:'Lab',revision:'2'}),saveWorkers:async()=>{},
        canvasDeliveryScope:async()=>{if(cancelled||!authorized)throw Error('Changed scope');},canvasDeliveryLedger:async()=>{},
        pendingControl:()=>cancelled,workerAuthorization:async()=>authorized,workerScope:async()=>{},
        generalAttemptAction:function generalAttemptAction(){},
        execute:async(tabId,func)=>{
          if(func.name==='readCanvasDeliveryEvidence'){
            if(++reads===2){if(change==='cancel')cancelled=true;else authorized=false;}
            return {...baseline,observedServerTime:Date.now()};
          }
          clicks.push(func.name);throw Error('Stop fixture after unauthorized final dispatch');
        },
      });
      // Override orchestration dependencies, retaining the production dispatch
      // ordering and final boundary in deliverCanvasAttempt itself.
      context.freezeCanvasDeliveryPlan=async()=>plan;
      context.canvasDeliveryScope=async()=>{if(cancelled||!authorized)throw Error('Changed scope');};
      context.canvasDeliveryLedger=async()=>{};
      await assert.rejects(context.deliverCanvasAttempt({}, {id:10,url:deliveryUrl}, {url:deliveryUrl,title:'Lab',learnerHash:'learner'}, {proof:'proof',rubric:[],top:{}}, []));
      assert.equal(reads,2,'The fixture must reach the post-reservation evidence read before the injected race');
      assert.deepEqual(clicks,[],change+' during final evidence read must block native submission');
    }
  });
}

// This fixture models native button clicks separately from durable server data.
// Neither an optimistic Grade change nor an empty editor is a save receipt.
export function postingPage(page,title,{events=[],url,assessment='saved',comment='saved',beforeAssessment,beforeComment}={}) {
  const lab=labPage(page,title,{image:true});
  lab.root.querySelector('#post').remove();
  const controls=parse('<section aria-label="Rubric assessment"><button type="button" id="assessment-submit">Submit Assessment</button></section><section aria-label="Assignment Comments"><button type="button" id="comment-submit">Submit Comment</button><div id="comments"></div></section>');
  for(const node of controls.querySelectorAll('*')){
    Object.defineProperty(node,'innerText',{get:()=>node.structuredText});
    node.getClientRects=()=>[{}];node.isConnected=true;
  }
  lab.root.appendChild(controls);
  const durable={assessment:null,comments:[]};
  const assessmentButton=lab.root.querySelector('#assessment-submit');
  const commentButton=lab.root.querySelector('#comment-submit');
  assessmentButton.click=()=>{
    events.push({action:'assessment',url});
    beforeAssessment?.({page,lab,durable});
    const scores=lab.inputs.map(input=>Number(input.value));
    // Even the failed save can produce an optimistic displayed grade.
    lab.grade.value=String(scores.reduce((sum,score)=>sum+score,0));
    if(assessment==='saved')durable.assessment={scores,attempt:2};
    if(assessment==='lost-response'){
      durable.assessment={scores,attempt:2};
      throw Error('Synthetic response lost after native assessment write');
    }
  };
  commentButton.click=()=>{
    events.push({action:'comment',url});
    beforeComment?.({page,lab,durable});
    const body=page.body.innerText;
    page.body.innerText='';
    if(comment==='saved'||comment==='lost-response')durable.comments.push({id:'comment-'+(durable.comments.length+1),comment:body,attempt:2});
    if(comment==='saved'){
      const posted=parse('<div class="comment" data-submission-attempt="2"><span class="comment-body"></span><button type="button" aria-label="Delete comment: submitted feedback">Delete</button></div>');
      posted.querySelector('.comment-body').set_content(body);
      for(const node of posted.querySelectorAll('*')){node.getClientRects=()=>[{}];node.isConnected=true;Object.defineProperty(node,'innerText',{get:()=>node.structuredText});}
      lab.root.querySelector('#comments').appendChild(posted);
    }
    if(comment==='lost-response')throw Error('Synthetic response lost after native comment write');
  };
  const generate=lab.trigger.click;
  lab.trigger.click=()=>{events.push({action:'generate',url});generate();};
  return Object.assign(lab,{durable,assessmentButton,commentButton});
}

export function assertNoPosting(events,message='No native submission or tab closure is authorized') {
  assert.deepEqual(events.filter(event=>['assessment','comment','close'].includes(event.action)),[],message);
}

export async function postingFixture({backlogFixture,facRows,queueConfig},{rows=facRows(3).map(row=>({...row,title:'Week 9 - uCertify Lab'})),mutate,...pageOptions}={}) {
  const events=[];
  const native=await backlogFixture({rows,configure(page,url){
    page.lab=postingPage(page,rows.find(row=>row.url===url).title,{...pageOptions,url,events});
    mutate?.(page,url);
  }});
  const {f,request}=native;
  request.recipe.queue=queueConfig({courseCode:'CIS376',assignment:'all-assignments',weeks:[]});
  request.appTabId=99;
  f.tabs.set(99,{id:99,windowId:999,url:'https://teaching-assistant-pi.vercel.app/',status:'complete'});
  f.setFetch(async()=>({ok:true,json:async()=>({...f.storage.dedicatedWorkflowWindows[0],workflowVersion:1,queueConfig:request.recipe.queue})}));
  const inject=f.chrome.scripting.executeScript;
  f.chrome.scripting.executeScript=async arg=>{
    if(arg.func.name!=='askAssignmentGrader')return inject(arg);
    const payload=arg.args[1];
    return [{frameId:0,documentId:arg.target.documentIds[0],result:{ok:true,value:{assessment:{
      submissionFingerprint:payload.submission.fingerprint,
      ratings:payload.rubric.map((row,i)=>({criterionId:row.id,ratingId:`rating-${i}`,evidence:'Page 1: Completed lab tasks and visible troubleshooting results.'})),
    }}}}];
  };
  f.chrome.tabs.remove=async id=>{
    assert.equal(Array.isArray(id),false,'Only one completed attempt tab may close at a time');
    const tab=f.tabs.get(id);
    events.push({action:'close',url:tab?.url,id});
    assert.notEqual(id,3,'FAC must stay open');assert.notEqual(id,2,'B must remain untouched');
    f.tabs.delete(id);
  };
  return Object.assign(native,{events});
}

export default async function verifyIndependentPosting(deps) {
  const {check,finishQueue,counts,facRows}=deps;
  await verifyCanvasDeliveryIndependent(check);
  await verifyCanvasCloseBoundaryIndependent(check);
  await check('independent posting enabled request or saved consent cannot fall back to a draft-only unready runtime',async()=>{
    const policy={kind:'canvas-assessment-and-comment',protocol:1,closeCompletedTabs:'automation-created-only'};
    const explicit=await postingFixture(deps);
    const capabilities=(await explicit.f.api.handle({action:'workerWindows',ownerId:'account-a'})).capabilities;
    assert.equal(capabilities.canvasAssessmentCommentDelivery,true);
    assert.equal(capabilities.neverPosts,false);
    assert.equal(capabilities.draftByDefault,true);
    // Direct VM fixture reference: simulate an older/disabled companion only.
    capabilities.canvasAssessmentCommentDelivery=false;
    await assert.rejects(explicit.f.api.handle({...explicit.request,canvasDelivery:policy}),/not enabled|consent|receipt/i);
    assert.equal(explicit.opened.length,0);assertNoPosting(explicit.events);
    const saved=await postingFixture(deps);
    (await saved.f.api.handle({action:'workerWindows',ownerId:'account-a'})).capabilities.canvasAssessmentCommentDelivery=false;
    saved.f.setFetch(async()=>({ok:true,json:async()=>({...saved.f.storage.dedicatedWorkflowWindows[0],workflowVersion:1,queueConfig:saved.request.recipe.queue,canvasDelivery:policy})}));
    await saved.f.api.handle(saved.request);const result=await finishQueue(saved.f, undefined, {instructorCloses:true});
    assert.equal(result.state,'paused');assert.equal(saved.opened.length,0);assertNoPosting(saved.events);
  });
  await check('independent posting omitted policy preserves legacy drafts and never submits or closes',async()=>{
    const native=await postingFixture(deps);
    await native.f.api.handle(native.request);const result=await finishQueue(native.f, undefined, {instructorCloses:true});
    assert.deepEqual(counts(result),{pending:0,drafted:3,skipped:0,needsReview:0});
    assertNoPosting(native.events);
    for(const [id,page] of native.pages){
      assert.ok(native.f.tabs.has(id));assert.equal(page.lab.trigger.clicks,1);
      assert.equal(page.lab.durable.assessment,null);assert.equal(page.lab.durable.comments.length,0);
      assert.ok(page.body.innerText);assert.equal(page.lab.grade.value,'');
    }
    for(let i=0;i<3;i++)native.f.fireAlarm('ta-worker:instance-a');
    await finishQueue(native.f, undefined, {instructorCloses:true});assertNoPosting(native.events);
    assert.equal(native.events.filter(event=>event.action==='generate').length,3);
    assert.equal(native.f.tabs.get(2).windowId,102);
  });
  await check('independent posting existing instructor grades and drafts remain intact even beside exact native submit controls',async()=>{
    const rows=facRows(2).map(row=>({...row,title:'Week 9 - uCertify Lab'}));
    const native=await postingFixture(deps,{rows,mutate(page,url){
      if(url===rows[0].url)page.body.innerText='Existing instructor feedback';
      else page.lab.grade.value='18';
    }});
    await native.f.api.handle(native.request);const result=await finishQueue(native.f, undefined, {instructorCloses:true});
    assert.equal(result.queueCounts.skipped,2);assertNoPosting(native.events);
    assert.equal(native.events.length,0);
    for(const [id,page] of native.pages){
      assert.ok(native.f.tabs.has(id));
      assert.equal(page.lab.trigger.clicks,undefined);
      assert.equal(page.lab.ratings.reduce((sum,button)=>sum+(button.clicks||0),0),0);
    }
    assert.equal([...native.pages.values()][0].body.innerText,'Existing instructor feedback');
    assert.equal([...native.pages.values()][1].lab.grade.value,'18');
  });
}
