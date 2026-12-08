// Mock-backed rendered recovery/adoption QA. Never connects to live Chrome workers.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
const {build}=require('esbuild');const {chromium}=require('playwright-core');
const entry=`
import {createRoot} from 'react-dom/client';
import {ThemeProvider} from '@mui/material/styles';
import theme from './src/app/theme';
import WorkflowQuickStart from './src/app/components/recording-workflows/WorkflowQuickStart';
const fac='https://fac.strayer.edu/grading/needs-grading';
const delivery={kind:'canvas-assessment-and-comment',protocol:1,closeCompletedTabs:'automation-created-only'};
const root=createRoot(document.getElementById('root'));let generation=0;
window.mountRecovery=(adopt=false)=>{
 const events=window.recoveryEvents=[];
 const instances=['110','376','B'].map((id,index)=>({id,name:id,workflowId:'w'+(id==='110'?'110':'376'),institutionId:'school',institutionRevision:2,windowId:70+index,dedicatedWindowSession:'dedicated-'+id,bindingToken:'original'}));
 const workflows=['110','376'].map(code=>({id:'w'+code,title:'CIS'+code,version:adopt?2:1,...(adopt?{canvasDelivery:delivery,canvasDeliveryPreviousVersion:1}:{}),url:fac,assignmentInstitutionIds:['school'],sourceRecordingId:null,sourceRecordingName:null,recipe:{title:'Grade',steps:[{kind:'rubricFromReport',target:'Rubric',timeSec:0},{kind:'generateFeedback',target:'Draft',timeSec:1}],queue:{source:'strayer-needs-grading',courseCode:'CIS'+code,sections:code==='110'?['030','033']:'all',assignment:'all-assignments',weeks:[],policy:'existing-and-new'}}}));
 const workers=instances.slice(0,2).map((instance,index)=>({ownerId:'owner',instanceId:instance.id,workflowId:instance.workflowId,workflowVersion:1,institutionId:'school',institutionOrigin:'https://canvas.strayer.edu',institutionRevision:2,windowId:instance.windowId,tabId:80+index,key:fac,bindingToken:'original',dedicatedWindowSession:instance.dedicatedWindowSession,mode:'queue',queuePolicy:'existing-and-new',inFlight:false,state:index?'paused':'blocked',reason:index?'reauthentication-required':'scope-unavailable',status:'Original worker needs recovery',queueCounts:{pending:3,drafted:4,skipped:2,needsReview:1},updatedAt:1}));
 const data={ownerId:'owner',instances,workflows,institutions:[{id:'school',label:'Strayer',origin:'https://canvas.strayer.edu'}]};
 const browser={version:'1.6.0',bindingToken:'original',queueAvailable:true,backlogAvailable:true,queueRecoveryAvailable:true,canvasAssessmentCommentDeliveryAvailable:true,recordedQueueConfigurationAvailable:true,generalAssignmentAssessmentAvailable:true,selectedFacSectionsAvailable:true,windows:instances.map((instance,index)=>({id:instance.windowId,tabs:[{id:80+index,key:fac,title:'FAC',origin:'https://fac.strayer.edu'}]}))};
 const manager=window.recoveryManager={...browser,data,workers,ownerId:'owner',busy:false,current:()=>true,request:async command=>{if(command)throw Error('Unexpected account mutation');return data;},refreshBrowser:async()=>browser,refreshWorkers:async()=>render(),perform:async operation=>{if(manager.busy)return;manager.busy=true;render();try{await operation();}finally{manager.busy=false;render();}}};
 const windows={visible:true,views:{},action:async()=>{throw Error('Recovery must not open, replace or bind a window');}};
 const key=++generation;
 function render(){root.render(<ThemeProvider theme={theme} colorSchemeNode={null}><div data-recovery-generation={key}><WorkflowQuickStart key={key} manager={manager} instanceWindows={windows} onManageInstance={id=>events.push({action:'manage',instanceId:id})}/></div></ThemeProvider>);}
 window.recoverySession=value=>{browser.bindingToken=value;manager.bindingToken=value;render();};
 window.recoveryPreviousVersion=value=>{workflows.forEach(workflow=>workflow.canvasDeliveryPreviousVersion=value);render();};
 window.chrome={runtime:{sendMessage:(_extension,command,callback)=>{
   events.push(command);const index=workers.findIndex(worker=>worker.instanceId===command.instanceId);const before=workers[index];
   if(command.action==='workerStatus'){callback({workers:before?[structuredClone(before)]:[]});return;}
   if(!['workerRecoverQueue','workerAdoptCanvasDelivery'].includes(command.action))throw Error('Unexpected mutation: '+command.action);
   if(!before||command.bindingToken!=='original'||browser.bindingToken!=='original')throw Error('Foreign binding');
   for(const field of ['ownerId','instanceId','workflowId','workflowVersion','institutionId','institutionOrigin','institutionRevision','windowId','tabId','key','bindingToken','dedicatedWindowSession'])if(command[field]!==before[field])throw Error('Changed binding: '+field);
   if(command.action==='workerAdoptCanvasDelivery'){
     const workflow=workflows.find(workflow=>workflow.id===before.workflowId);
     if(workflow.canvasDeliveryPreviousVersion!==before.workflowVersion||command.nextWorkflowVersion!==workflow.version)throw Error('Changed delivery consent');
     assertPolicy(command.canvasDelivery);workers[index]={...before,workflowVersion:command.nextWorkflowVersion,canvasDelivery:command.canvasDelivery};
   }
   workers[index]={...workers[index],state:'idle',reason:'queue-recovered',status:'Same worker recovered; queue history preserved'};
   callback({worker:structuredClone(workers[index])});
 }}};
 function assertPolicy(value){if(JSON.stringify(value)!==JSON.stringify(delivery))throw Error('Wrong delivery policy');}
 document.documentElement.dataset.theme='light';render();return key;
};window.mountRecovery();
`;
const compiled=await build({stdin:{contents:entry,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':JSON.stringify('production')}});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});let page;
try{
 page=await browser.newPage({viewport:{width:1536,height:900}});
 await page.route('**/*',route=>route.request().url().startsWith('https://recovery-fixture.test/')?route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width,initial-scale=1"><main id="root"></main>'}):route.abort());
 await page.goto('https://recovery-fixture.test/');await page.addStyleTag({content:readFileSync('src/app/globals.css','utf8')});await page.addScriptTag({content:compiled.outputFiles[0].text});
 const row=id=>page.locator('[data-worker-id="'+id+'"]');
 const button=(adopt,id)=>page.getByRole('button',{name:adopt?'Adopt delivery: saved submit-and-close for '+id:'Recover and resume '+id,exact:true});
 async function attention(){const disclosure=page.locator('[data-worker-disclosure="attention"]');if(await disclosure.getAttribute('aria-expanded')==='false')await disclosure.click();}
 async function mount(adopt){const generation=await page.evaluate(adopt=>window.mountRecovery(adopt),adopt);await page.locator('[data-recovery-generation="'+generation+'"]').waitFor();await page.getByRole('button',{name:'Start grading B',exact:true}).waitFor();await attention();await button(adopt,'110').waitFor({timeout:5000});assert.deepEqual(await page.evaluate(()=>window.recoveryEvents),[]);}
 for(const width of [1536,390])for(const adopt of [false,true]){
  await page.setViewportSize({width,height:900});await mount(adopt);
  const before=await page.evaluate(()=>structuredClone(window.recoveryManager.workers));
  await button(adopt,'110').press('Enter');await page.getByRole('button',{name:'Pause 110',exact:true}).waitFor();await page.waitForFunction(()=>!window.recoveryManager.busy);
  assert.equal(await row('376').getByRole('button',{name:adopt?'Adopt delivery: saved submit-and-close for 376':'Recover and resume 376',exact:true}).count(),1);
  let events=await page.evaluate(()=>window.recoveryEvents);assert.deepEqual(events.map(event=>[event.action,event.instanceId]),[['workerStatus','110'],[adopt?'workerAdoptCanvasDelivery':'workerRecoverQueue','110']]);
  await button(adopt,'376').click();await page.getByRole('button',{name:'Pause 376',exact:true}).waitFor();await page.waitForFunction(()=>!window.recoveryManager.busy);
  const after=await page.evaluate(()=>window.recoveryManager.workers);
  for(let index=0;index<2;index++){
   assert.deepEqual(after[index].queueCounts,before[index].queueCounts);
   for(const field of ['ownerId','instanceId','workflowId','institutionId','institutionOrigin','institutionRevision','windowId','tabId','key','bindingToken','dedicatedWindowSession','queuePolicy'])assert.equal(after[index][field],before[index][field],field);
   assert.equal(after[index].workflowVersion,adopt?2:1);assert.equal(Boolean(after[index].canvasDelivery),adopt);
  }
  events=await page.evaluate(()=>window.recoveryEvents);assert.equal(events.some(event=>event.instanceId==='B'),false);assert.equal(after.some(worker=>worker.instanceId==='B'),false);
  assert.ok(await page.getByRole('button',{name:'Start grading B',exact:true}).isEnabled());assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 for(const adopt of [false,true]){
  await mount(adopt);await page.evaluate(()=>window.recoverySession('replacement'));await row('110').getByText(/Restore the original Chrome session/).waitFor({timeout:5000});
  await button(adopt,'110').waitFor({state:'detached',timeout:5000});assert.equal(await button(adopt,'110').count(),0);
  await page.getByRole('button',{name:'Manage 110',exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.recoveryEvents),[{action:'manage',instanceId:'110'}]);
  await page.evaluate(()=>window.recoverySession('original'));await button(adopt,'110').waitFor();
  assert.equal((await page.evaluate(()=>window.recoveryEvents)).some(event=>event.action!=='manage'),false);
 }
 await mount(true);await page.evaluate(()=>window.recoveryPreviousVersion(0));await button(true,'110').waitFor({state:'detached',timeout:5000});await page.getByRole('button',{name:'Manage 110',exact:true}).waitFor();assert.equal(await button(true,'110').count(),0);assert.deepEqual(await page.evaluate(()=>window.recoveryEvents),[]);
 console.log('PASS: rendered keyboard/click recovery and explicit adoption preserve two original identities/counts at1536/390; B idle; stale Chrome binding and mismatched prior-version consent cannot recover, adopt or replace windows. Mock QA only.');
}catch(error){console.error(JSON.stringify({error:error.message,fixture:await page?.evaluate(()=>({text:document.body.innerText,events:window.recoveryEvents,workers:window.recoveryManager?.workers})).catch(()=>null)},null,2));throw error;}
finally{await browser.close();}
