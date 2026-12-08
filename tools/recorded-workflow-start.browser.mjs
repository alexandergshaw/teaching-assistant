// Follow-on launcher check; deliberately separate from the staged mobile release gate.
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
const fac='https://fac.strayer.edu/grading/needs-grading';const events=window.launchEvents=[];
const instances=['A','110','B'].map((id,index)=>({id,name:id,workflowId:id==='110'?'w110':'w376',institutionId:'strayer',institutionRevision:2,windowId:70+index,dedicatedWindowSession:'window-'+id,bindingToken:'binding'}));
const workflows=['376','110'].map(code=>({id:'w'+code,title:'CIS'+code,version:3,url:fac,assignmentInstitutionIds:['strayer'],sourceRecordingId:null,sourceRecordingName:null,recipe:{title:'CIS'+code,steps:[{kind:'rubricFromReport',target:'Rubric',timeSec:0},{kind:'generateFeedback',target:'Feedback',timeSec:1}],queue:{source:'strayer-needs-grading',courseCode:'CIS'+code,sections:code==='110'?['030','033']:'all',assignment:'all-assignments',weeks:[],policy:'existing-and-new'}}}));
const tabs=instances.map((row,index)=>({id:80+index,key:fac,title:'Needs Grading',origin:'https://fac.strayer.edu'}));
const data={ownerId:'owner',instances,workflows,institutions:[{id:'strayer',label:'Strayer',origin:'https://canvas.strayer.edu'}]};
const browser={version:'1.5.2',bindingToken:'binding',queueAvailable:true,backlogAvailable:true,recordedQueueConfigurationAvailable:true,generalAssignmentAssessmentAvailable:true,selectedFacSectionsAvailable:true,windows:instances.map((row,index)=>({id:row.windowId,tabs:[tabs[index]]}))};
const manager=window.launchManager={...browser,data,ownerId:'owner',busy:false,workers:[],current:()=>true,request:async command=>{if(command)events.push(command);return data;},refreshBrowser:async()=>browser,refreshWorkers:async()=>render(),perform:async action=>{if(manager.busy)return;manager.busy=true;render();try{await action();}finally{manager.busy=false;render();}}};
const windows={visible:true,views:Object.fromEntries(instances.map(row=>[row.id,{state:'ready',busy:true,windowId:row.windowId,dedicatedWindowSession:row.dedicatedWindowSession}])),action:async id=>{events.push({action:'unexpected-open',instanceId:id});if(id==='A')throw Error('This window is already being updated.');return new Promise(()=>{});}};
const pending=new Map();window.releasePreparation=(id,error)=>{const callback=pending.get(id);if(!callback)throw Error('No pending preparation');pending.delete(id);callback(error?{error}:{queueTab:tabs[instances.findIndex(row=>row.id===id)]});};
window.chrome={runtime:{sendMessage:(_extension,command,callback)=>{
  events.push(command);
  if(command.action==='workerPrepareQueue'){pending.set(command.instanceId,callback);return;}
  if(command.action!=='workerStart')throw Error('Unexpected companion command');
  const worker={ownerId:'owner',instanceId:command.instanceId,workflowId:command.workflowId,workflowVersion:3,windowId:command.windowId,tabId:command.tabId,key:fac,state:'watching',mode:'queue',queuePolicy:'existing-and-new',reason:'grading-queue',status:'Processing verified submissions',queueCounts:{pending:2,drafted:0,skipped:0,needsReview:0}};
  manager.workers.push(worker);callback({worker});
}}};
document.documentElement.dataset.theme='light';const root=createRoot(document.getElementById('root'));
function render(){root.render(<ThemeProvider theme={theme} colorSchemeNode={null}><WorkflowQuickStart manager={manager} instanceWindows={windows}/></ThemeProvider>);}render();
`;
const compiled=await build({stdin:{contents:entry,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':JSON.stringify('production')}});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});let page;
try{
  page=await browser.newPage({viewport:{width:390,height:844}});
  await page.route('https://launch-fixture.test/**',route=>route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width,initial-scale=1"><main id="root"></main>'}));
  async function mount(width){await page.setViewportSize({width,height:844});await page.goto('https://launch-fixture.test/');await page.addStyleTag({content:readFileSync('src/app/globals.css','utf8')});await page.addScriptTag({content:compiled.outputFiles[0].text});await page.getByRole('button',{name:'Grade selected (0)',exact:true}).waitFor();assert.deepEqual(await page.evaluate(()=>window.launchEvents),[]);}
  async function pending(id){await page.waitForFunction(id=>window.launchEvents.some(event=>event.action==='workerPrepareQueue'&&event.instanceId===id),id);}
  for(const width of [390,1536]){
    await mount(width);await page.getByRole('heading',{name:/Grade submissions/}).waitFor();
    await page.getByRole('button',{name:'Start grading A',exact:true}).click();await pending('A');
    await page.locator('[data-worker-id="A"]').getByText('Starting',{exact:true}).waitFor();
    assert.equal((await page.evaluate(()=>window.launchEvents)).filter(event=>event.action==='workerStart').length,0);
    await page.evaluate(()=>window.releasePreparation('A'));await page.getByRole('button',{name:'Pause A',exact:true}).waitFor();await page.waitForFunction(()=>!window.launchManager.busy);
    await page.getByRole('button',{name:'Start grading 110',exact:true}).click();await pending('110');
    await page.evaluate(()=>window.releasePreparation('110'));await page.getByRole('button',{name:'Pause 110',exact:true}).waitFor();await page.waitForFunction(()=>!window.launchManager.busy);
    const events=await page.evaluate(()=>window.launchEvents);
    assert.deepEqual(events.map(event=>[event.action,event.instanceId]),[['workerPrepareQueue','A'],['bindInstance','A'],['workerStart','A'],['workerPrepareQueue','110'],['bindInstance','110'],['workerStart','110']]);
    assert.deepEqual(events.at(-1).recipe.queue.sections,['030','033']);assert.equal(events.at(-1).windowId,71);assert.equal(events.at(-1).tabId,81);
    assert.ok(await page.getByRole('button',{name:'Start grading B',exact:true}).isEnabled());assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await mount(1536);await page.getByRole('checkbox',{name:'Select A to start',exact:true}).check();await page.getByRole('checkbox',{name:'Select 110 to start',exact:true}).check();
  await page.getByRole('button',{name:'Grade selected (2)',exact:true}).press('Enter');await pending('A');
  await page.evaluate(()=>window.releasePreparation('A','Queue preparation temporarily unavailable'));
  await pending('110');await page.evaluate(()=>window.releasePreparation('110'));await page.getByRole('button',{name:'Pause 110',exact:true}).waitFor();await page.waitForFunction(()=>!window.launchManager.busy);
  await page.getByText('Queue preparation temporarily unavailable',{exact:true}).waitFor();
  const events=await page.evaluate(()=>window.launchEvents);
  assert.deepEqual(events.filter(event=>event.action==='workerStart').map(event=>event.instanceId),['110']);assert.equal(events.some(event=>event.action==='unexpected-open'),false);
  assert.ok(await page.getByRole('button',{name:'Start grading B',exact:true}).isEnabled());
  console.log('PASS: Start grading from two existing busy-preview windows, explicit preparing state, mandatory FAC preparation and binding, independent bulk failure, exact CIS110 sections, and idle B at390/1536.');
}catch(error){console.error(JSON.stringify({error:error.message,fixture:await page?.evaluate(()=>({text:document.body.innerText,events:window.launchEvents})).catch(()=>null)},null,2));throw error;}
finally{await browser.close();}
