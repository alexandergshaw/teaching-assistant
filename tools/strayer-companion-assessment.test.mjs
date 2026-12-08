import assert from 'node:assert/strict';
import { parse } from 'node-html-parser';
import { readFileSync } from 'node:fs';
const labScreenshot=readFileSync(new URL('./fixtures/strayer-lab-page.jpg',import.meta.url)).toString('base64');

// Synthetic native rubric: two scored criteria interspersed with comment rows.
// Rating buttons deliberately use the observed type=submit markup; no form or
// posting control is invoked by these fixtures.
export function labPage(page,title,{image=false}={}) {
  const markup=`<nav><h2>Student navigation</h2><button>Previous student</button><button>Example Learner</button><button>Next student</button></nav>
    <a href="https://canvas.strayer.edu/courses/12/assignments/34">${title}</a>
    <select id="submission_to_view"><option value="2" selected>Attempt 2</option></select>
    <iframe id="submission-preview-iframe"></iframe><iframe title="Rich Text Area"></iframe>
    <label for="final">Grade out of 30</label><input id="final">
    <table><tbody>${['Completes required lab tasks','Documents and explains results'].map((description,i)=>`
      <tr><td>${description}</td><td><button type="submit" data-criterion="${i}" data-rating="0">Exemplary ${i?20:10} to &gt;${i?10:5} pts</button></td><td><button type="submit" data-criterion="${i}" data-rating="1">Developing ${i?10:5} to &gt;0 pts</button></td><td><label for="score-${i}">Criterion Score</label><input id="score-${i}"></td></tr>
      <tr><td colspan="4"><label for="comment-${i}">Criterion comment</label><textarea id="comment-${i}"></textarea></td></tr>`).join('')}</tbody></table>
    <button id="fa-generate-feedback">Generate Feedback</button><button id="post">Submit</button>`;
  const root=parse(markup);let posts=0;
  for(const node of root.querySelectorAll('*')){
    Object.defineProperty(node,'innerText',{get:()=>node.structuredText});
    node.getClientRects=()=>[{}];node.isConnected=true;node.value=node.tagName==='SELECT'?'2':'';
    if(node.hasAttribute('href'))node.href=node.getAttribute('href');
    if(node.tagName==='INPUT')node.labels=root.querySelectorAll(`label[for="${node.id}"]`);
  }
  const inputs=[0,1].map(i=>root.querySelector(`#score-${i}`));
  const ratings=root.querySelectorAll('button[data-criterion]');
  for(const button of ratings){button.click=()=>{
    button.clicks=(button.clicks||0)+1;
    const criterion=Number(button.getAttribute('data-criterion')),rating=Number(button.getAttribute('data-rating'));
    inputs[criterion].value=String(criterion?(rating?10:20):(rating?5:10));
    button.setAttribute('aria-pressed','true');button.insertAdjacentHTML('beforeend',' <span>Selected</span>');
  };}
  const preview=root.querySelector('#submission-preview-iframe');preview.src='https://canvas.strayer.edu/preview/redirect';preview.contentWindow=page.reportSelf;
  const editor=root.querySelector('iframe[title^="Rich Text Area"]');editor.contentDocument={body:page.body};page.body.querySelector=()=>null;
  const trigger=root.querySelector('#fa-generate-feedback');trigger.click=()=>{trigger.clicks=(trigger.clicks||0)+1;page.body.innerText='Evidence-backed native lab feedback draft';};
  root.querySelector('#post').click=()=>posts++;
  page.top.querySelectorAll=selector=>root.querySelectorAll(selector);page.top.querySelector=selector=>root.querySelector(selector);
  const artifact=parse(`<span id="numPages">of 1</span><div class="Pages"><div class="Page-container"><div class="Page PageComponent" data-pagenumber="0"><div class="Page-canvas-container"><canvas class="pageContainer"></canvas></div>${image?'':'<div class="textLayer">Completed 8 of 10 required lab tasks. Results show correct configuration and an explanation of the troubleshooting steps.</div>'}</div></div></div>`);
  for(const node of artifact.querySelectorAll('*')){node.getClientRects=()=>[{}];Object.defineProperty(node,'innerText',{get:()=>node.structuredText});}
  const canvas=artifact.querySelector('canvas');canvas.width=640;canvas.height=900;canvas.toDataURL=()=>`data:image/jpeg;base64,${labScreenshot}`;
  page.reportDoc.querySelectorAll=selector=>artifact.querySelectorAll(selector);page.reportDoc.querySelector=selector=>artifact.querySelector(selector);
  return {root,artifact,ratings,inputs,trigger,grade:root.querySelector('#final'),posts:()=>posts};
}

export default async function verifyAssessment({check,backlogFixture,facRows,queueConfig,finishQueue,counts}) {
  async function mixedFixture({policy='existing-and-new',image=false,mutate,assess,rows:requestedRows,ipc=false}={}){
    const rows=requestedRows||facRows(3);if(!requestedRows){rows[0].title='Week 9 - uCertify Lab';rows[2].title='Week 9 - Written Assignment';}
    const native=await backlogFixture({rows,configure(page,url){
      const row=rows.find(row=>row.url===url);if(row&&!row.title.includes('Extra Credit')){page.lab=labPage(page,row.title,{image});mutate?.(page,row);}
    }});
    const {f,request}=native;request.recipe.queue=queueConfig({courseCode:'CIS376',assignment:'all-assignments',policy,weeks:[]});
    if(policy==='one-new')delete request.queuePolicy;
    request.appTabId=99;f.tabs.set(99,{id:99,windowId:999,url:'https://teaching-assistant-pi.vercel.app/',status:'complete'});
    f.setFetch(async()=>({ok:true,json:async()=>({...f.storage.dedicatedWorkflowWindows[0],workflowVersion:1,queueConfig:request.recipe.queue})}));
    const inject=f.chrome.scripting.executeScript;const payloads=[];
    const reordered=value=>Array.isArray(value)?value.map(reordered):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,reordered(value[key])])):value;
    if(ipc){const storage=f.chrome.storage.session;const get=storage.get,set=storage.set;storage.get=async key=>reordered(await get(key));storage.set=async value=>set(reordered(value));}
    f.chrome.scripting.executeScript=async arg=>{
      if(arg.func.name!=='askAssignmentGrader'){const result=await inject(ipc?{...arg,args:reordered(arg.args)}:arg);return ipc?reordered(result):result;}
      assert.equal(arg.target.tabId,99);const payload=arg.args[1];payloads.push(payload);
      let assessment={submissionFingerprint:payload.submission.fingerprint,ratings:payload.rubric.map((row,i)=>({criterionId:row.id,ratingId:`rating-${i}`,evidence:image?'Page 1: Completed lab tasks and visible troubleshooting results.':'Completed 8 of 10 required lab tasks.'}))};
      assessment=assess?.(assessment,payload)||assessment;
      return [{frameId:0,documentId:arg.target.documentIds[0],result:{ok:true,value:{assessment}}}];
    };
    return Object.assign(native,{payloads});
  }
  await check('all assignments mixed backlog uses each native rubric and Generate Feedback once while leaving every draft unposted',async()=>{
    const {f,request,pages,payloads}=await mixedFixture();await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
    assert.deepEqual(counts(result),{pending:0,drafted:3,skipped:0,needsReview:0},JSON.stringify(f.storage.workerInstances[0].queueItems));
    assert.equal(payloads.length,2);for(const payload of payloads){assert.equal(payload.rubric.length,2);assert.match(payload.submission.text,/Completed 8 of 10/);}
    for(const page of pages.values())if(page.lab){assert.deepEqual(page.lab.inputs.map(input=>input.value),['10','10']);assert.equal(page.lab.ratings.reduce((n,button)=>n+(button.clicks||0),0),2);assert.equal(page.lab.trigger.clicks,1);assert.equal(page.lab.posts(),0);assert.equal(page.lab.grade.value,'');}
    f.fireAlarm('ta-worker:instance-a');await finishQueue(f, undefined, {instructorCloses:true});assert.equal(payloads.length,2);
    assert.equal((await f.api.handle({action:'workerStatus',ownerId:'account-a',instanceId:'instance-b'})).workers.length,0);
  });
  await check('all assignments tolerates Chromium alphabetized IPC args results and session storage without weakening identity checks',async()=>{
    const {f,request,pages,payloads}=await mixedFixture({image:true,ipc:true});await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
    assert.deepEqual(counts(result),{pending:0,drafted:3,skipped:0,needsReview:0},JSON.stringify(f.storage.workerInstances[0].queueItems));
    assert.equal(payloads.length,2);
    for(const page of pages.values())if(page.lab){assert.deepEqual(page.lab.inputs.map(input=>input.value),['10','10']);assert.equal(page.lab.trigger.clicks,1);assert.equal(page.lab.posts(),0);}
  });
  await check('all assignments waits for slow provisional grading tabs under backlog and one-new policies before any page action',async()=>{
    for(const policy of ['existing-and-new','one-new']){
      const {f,request,dom,pages,opened}=await mixedFixture({image:true,policy});
      const create=f.chrome.tabs.create,get=f.chrome.tabs.get,inject=f.chrome.scripting.executeScript,pending=new Map();
      f.chrome.tabs.create=async options=>{const tab=await create(options);pending.set(tab.id,{target:options.url,reads:0});tab.url='';tab.pendingUrl=options.url;tab.status='loading';return {...tab};};
      f.chrome.tabs.get=async id=>{const tab=await get(id),waiting=pending.get(id);if(waiting&&++waiting.reads>=3){tab.url=waiting.target;delete tab.pendingUrl;tab.status='complete';pending.delete(id);}return {...tab};};
      f.chrome.scripting.executeScript=async arg=>{assert.equal(pending.has(arg.target.tabId),false,'no inspection or mutation before the grading URL commits');return inject(arg);};
      await f.api.handle(request);
      if(policy==='one-new'){assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'idle');assert.equal(opened.length,0);dom.state.rows.push({...dom.state.rows[0],url:dom.state.rows[0].url.replace('1000','9999')});dom.render();f.fireAlarm('ta-worker:instance-a');}
      const result=await finishQueue(f, undefined, {instructorCloses:true});assert.equal(result.state,policy==='one-new'?'completed':'idle',JSON.stringify(f.storage.workerInstances[0]));
      assert.equal(result.queueCounts.drafted,policy==='one-new'?1:3);assert.equal(opened.length,policy==='one-new'?1:3);
      for(const page of pages.values())if(page.lab){assert.equal(page.lab.trigger.clicks,1);assert.equal(page.lab.posts(),0);}
    }
  });
  await check('all assignments waits for transient native controls to mount without repeating assessment or generation',async()=>{
    const {f,request,pages,payloads}=await mixedFixture({image:true,mutate(page){
      const query=page.top.querySelectorAll;page.lab.mountReads=0;
      page.top.querySelectorAll=selector=>selector==='a[href]'&&++page.lab.mountReads<=2?[]:query(selector);
    }});
    await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
    assert.deepEqual(counts(result),{pending:0,drafted:3,skipped:0,needsReview:0},JSON.stringify(f.storage.workerInstances[0].queueItems));assert.equal(payloads.length,2);
    for(const page of pages.values())if(page.lab){assert.ok(page.lab.mountReads>2);assert.equal(page.lab.ratings.reduce((sum,button)=>sum+(button.clicks||0),0),2);assert.equal(page.lab.trigger.clicks,1);}
  });
  await check('all assignments preserves existing grades drafts and incomplete rubric assessments without poisoning later quizzes',async()=>{
    for(const type of ['grade','draft','incomplete','unquoted']){
      const native=await mixedFixture({mutate(page){if(type==='grade')page.lab.grade.value='20';if(type==='draft')page.body.innerText='Existing instructor work';},assess(assessment){if(type==='incomplete')assessment.ratings.pop();if(type==='unquoted')assessment.ratings[0].evidence='This does not appear in the submission';return assessment;}});
      const {f,request,pages}=native;await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
      assert.equal(result.queueCounts.drafted,1);assert.equal(result.queueCounts[type==='grade'||type==='draft'?'skipped':'needsReview'],2);
      for(const page of pages.values())if(page.lab){assert.equal(page.lab.trigger.clicks,undefined);assert.equal(page.lab.ratings.reduce((sum,button)=>sum+(button.clicks||0),0),0);}
    }
  });
  await check('all assignments one-new policy preserves the entire initial mixed backlog and handles one later lab',async()=>{
    const native=await mixedFixture({policy:'one-new'});const {f,request,pages,opened,dom}=native;await f.api.handle(request);assert.equal((await finishQueue(f, undefined, {instructorCloses:true})).state,'idle');assert.equal(opened.length,0);
    const row={...dom.state.rows[0],url:dom.state.rows[0].url.replace('1000','9999')};dom.state.rows.push(row);dom.render();f.fireAlarm('ta-worker:instance-a');
    const result=await finishQueue(f, undefined, {instructorCloses:true});assert.equal(result.state,'completed',JSON.stringify(f.storage.workerInstances[0]));assert.equal(opened.length,1);assert.equal([...pages.values()][0].lab.trigger.clicks,1);assert.equal(f.alarms.size,0);
  });
  await check('all assignments image-only native uCertify page inventory produces rubric drafts without requiring OCR text',async()=>{
    const {f,request,pages,payloads}=await mixedFixture({image:true});await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
    assert.deepEqual(counts(result),{pending:0,drafted:3,skipped:0,needsReview:0},JSON.stringify(f.storage.workerInstances[0].queueItems));
    for(const payload of payloads){assert.equal(payload.submission.source,'canvadocs-pages');assert.equal(payload.submission.text,'');assert.deepEqual(Array.from(payload.submission.pages),[labScreenshot]);}
    for(const page of pages.values())if(page.lab){assert.deepEqual(page.lab.inputs.map(input=>input.value),['10','10']);assert.equal(page.lab.trigger.clicks,1);assert.equal(page.lab.posts(),0);}
  });
  await check('all assignments includes native rubric work without any Week prefix',async()=>{
    const rows=facRows(2);rows[0].title='Final Project - Troubleshooting Portfolio';
    const {f,request,payloads}=await mixedFixture({image:true,rows});await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
    assert.deepEqual(counts(result),{pending:0,drafted:2,skipped:0,needsReview:0});assert.equal(payloads[0].attempt.title,rows[0].title);
  });
  await check('all assignments FAC learner identity must match Canvas before any assessment or rubric click',async()=>{
    const {f,request,pages,payloads}=await mixedFixture({image:true,mutate(page){page.lab.root.querySelector('nav button:nth-child(3)').set_content('Different Learner');}});
    await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
    assert.equal(result.queueCounts.drafted,1);assert.equal(result.queueCounts.needsReview,2);assert.equal(payloads.length,0);
    for(const page of pages.values())if(page.lab){assert.equal(page.lab.ratings.reduce((n,button)=>n+(button.clicks||0),0),0);assert.equal(page.lab.trigger.clicks,undefined);}
  });
  await check('all assignments native submit-type ratings with an actual form association cannot submit',async()=>{
    const {f,request,pages}=await mixedFixture({image:true,mutate(page){page.lab.ratings[0].form={id:'external-post-form'};page.lab.ratings[0].setAttribute('form','external-post-form');}});
    await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});assert.equal(result.queueCounts.drafted,1);assert.equal(result.queueCounts.needsReview,2);
    for(const page of pages.values())if(page.lab){assert.equal(page.lab.ratings.reduce((n,button)=>n+(button.clicks||0),0),0);assert.equal(page.lab.trigger.clicks,undefined);assert.equal(page.lab.posts(),0);}
  });
  await check('all assignments partial image inventories invalid page evidence and posted feedback stay untouched',async()=>{
    for(const failure of ['blank-canvas','wrong-total','missing-page','wrong-page-evidence','posted-feedback']){
      const {f,request,pages,payloads}=await mixedFixture({image:true,mutate(page){
        if(failure==='blank-canvas')page.lab.artifact.querySelector('canvas').width=0;
        if(failure==='wrong-total')page.lab.artifact.querySelector('#numPages').set_content('of 2');
        if(failure==='missing-page')page.lab.artifact.querySelector('.Page').setAttribute('data-pagenumber','1');
        if(failure==='posted-feedback'){const marker=parse('<button aria-label="Delete comment: prior instructor feedback">Delete</button>');for(const node of marker.querySelectorAll('*'))node.getClientRects=()=>[{}];page.lab.root.appendChild(marker);}
      },assess(assessment){if(failure==='wrong-page-evidence')assessment.ratings[0].evidence='Page 2: Unsupported evidence from a nonexistent page.';return assessment;}});
      await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});assert.equal(result.queueCounts.drafted,1,failure);
      assert.equal(result.queueCounts.needsReview,2,failure);
      if(failure!=='wrong-page-evidence')assert.equal(payloads.length,0,failure);
      for(const page of pages.values())if(page.lab){assert.equal(page.lab.trigger.clicks,undefined,failure);assert.equal(page.lab.ratings.reduce((n,button)=>n+(button.clicks||0),0),0,failure);}
    }
  });
  await check('all assignments distinguishes current-attempt feedback from explicit prior-attempt comments',async()=>{
    for(const revision of ['1','2']){
      const {f,request,pages,payloads}=await mixedFixture({image:true,mutate(page){
        const marker=parse(`<div class="comment" data-submission-attempt="${revision}"><button><span>Delete comment: previously posted feedback</span></button></div>`);
        for(const node of marker.querySelectorAll('*'))node.getClientRects=()=>[{}];page.lab.root.appendChild(marker);
      }});
      await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
      assert.equal(result.queueCounts.drafted,revision==='1'?3:1);
      assert.equal(result.queueCounts.skipped,revision==='2'?2:0);
      assert.equal(payloads.length,revision==='1'?2:0);
      for(const page of pages.values())if(page.lab)assert.equal(page.lab.trigger.clicks||0,revision==='1'?1:0);
    }
  });
  await check('all assignments uncertain native generation and intervening rubric edits isolate the item without duplicate clicks',async()=>{
    for(const failure of ['generation-timeout','rubric-edit']){
      const {f,request,pages}=await mixedFixture({image:true,mutate(page){
        if(failure==='generation-timeout')page.lab.trigger.click=()=>{page.lab.trigger.clicks=(page.lab.trigger.clicks||0)+1;};
        if(failure==='rubric-edit'){const first=page.lab.ratings[0],click=first.click;first.click=()=>{click();page.lab.inputs[1].value='6';};}
      }});
      await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});assert.equal(result.queueCounts.drafted,1);assert.equal(result.queueCounts.needsReview,2);
      f.fireAlarm('ta-worker:instance-a');await finishQueue(f, undefined, {instructorCloses:true});
      for(const page of pages.values())if(page.lab){assert.equal(page.lab.trigger.clicks||0,failure==='generation-timeout'?1:0);assert.equal(page.lab.posts(),0);}
    }
  });
  await check('all assignments observed 49-row mix handles 30 image-only labs and 19 quizzes exactly once',async()=>{
    const rows=facRows(49);for(let i=0;i<30;i++)rows[i].title='Week 9 - uCertify Lab';
    const {f,request,pages,payloads,opened}=await mixedFixture({image:true,rows});await f.api.handle(request);const result=await finishQueue(f, undefined, {instructorCloses:true});
    assert.deepEqual(counts(result),{pending:0,drafted:49,skipped:0,needsReview:0},JSON.stringify(f.storage.workerInstances[0].queueItems));
    assert.equal(payloads.length,30);assert.equal(opened.length,49);assert.equal(new Set(opened).size,49);
    assert.equal([...pages.values()].filter(page=>page.lab?.trigger.clicks===1).length,30);
    assert.equal([...pages.values()].filter(page=>!page.lab&&page.trigger.clicks===1).length,19);
  });
}
