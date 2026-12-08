import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import path from 'node:path';

// Render the production manager and rows. Only account persistence, authentication
// and the extension transport are replaced; no rename markup is recreated here.
export default async function verifyRename({browser,build}) {
  const entry = `
import {createRoot} from 'react-dom/client';
import {ThemeProvider} from '@mui/material/styles';
import theme from './src/app/theme';
import RecordingWorkflowCompanion from './src/app/components/RecordingWorkflowCompanion';
const url='https://fac.strayer.edu/grading/needs-grading';
const events=window.renameEvents=[];
const recipe={title:'Original execution title',steps:[{kind:'rubricFromReport',target:'Rubric',timeSec:0},{kind:'generateFeedback',target:'Feedback',timeSec:1}],queue:{source:'strayer-needs-grading',courseCode:'CIS110',sections:['030','033'],assignment:'all-assignments',weeks:[],policy:'existing-and-new'}};
const workflow={id:'workflow-110',title:'CIS110 assignments',version:7,url,recipe,assignmentInstitutionIds:['strayer'],sourceRecordingId:null,sourceRecordingName:null};
const instances=['active','paused','idle'].map((id,i)=>({id,workflowId:workflow.id,name:id==='active'?'CIS110 active':id==='paused'?'CIS110 paused':'CIS110 idle',institutionId:'strayer',institutionRevision:2,windowId:100+i,bindingToken:'session',dedicatedWindowSession:'window-'+id}));
const workers=instances.slice(0,2).map((row,i)=>({ownerId:'owner',instanceId:row.id,workflowId:workflow.id,workflowVersion:7,institutionId:'strayer',windowId:row.windowId,tabId:200+i,key:url,bindingToken:'session',state:i?'paused':'watching',mode:'queue',queuePolicy:'existing-and-new',reason:i?'operator-paused':'grading-queue',status:i?'Paused at safe boundary':'Watching verified course sections',queueCounts:{pending:2,drafted:3,skipped:1,needsReview:0},updatedAt:1700000000000}));
const data={ownerId:'owner',workflows:[workflow],instances,institutions:[{id:'strayer',label:'Strayer',origin:'https://canvas.strayer.edu'}]};
const listeners=new Set();let revision=0;
const changed=()=>{revision++;for(const listener of listeners)listener();};
window.renameStore={subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn)},snapshot:()=>revision};
const manager=window.renameManager={data,ownerId:'owner',workers,busy:false,error:'',notice:'',bindingToken:'session',windows:instances.map((row,i)=>({id:row.windowId,tabs:[{id:200+i,key:url,title:'Needs Grading',origin:'https://fac.strayer.edu'}]})),queueAvailable:true,backlogAvailable:true,recordedQueueConfigurationAvailable:true,generalAssignmentAssessmentAvailable:true,selectedFacSectionsAvailable:true,current:()=>true,closePreview:()=>{},setNotice:value=>{manager.notice=value;changed();},setError:value=>{manager.error=value;changed();},refreshBrowser:async()=>manager,refreshWorkers:async()=>{},
  perform:async action=>{if(manager.busy)return;manager.busy=true;changed();try{await action();}catch(error){manager.error=error.message;}finally{manager.busy=false;changed();}},
  request:async command=>{
    if(!command)return manager.data;
    events.push(structuredClone(command));
    if(window.renameFailure)throw Error('Synthetic rename conflict. Refresh and retry.');
    if(command.workflowId!==workflow.id)throw Error('Unexpected workflow');
    if(command.action==='renameWorkflow'){
      const prior=manager.data.workflows[0];if(command.previousName!==prior.title)throw Error('Stale workflow name');
      manager.data={...manager.data,workflows:[{...prior,title:command.name,executionTitle:prior.executionTitle||prior.recipe.title,recipe:{...prior.recipe,title:command.name}}]};
    }else if(command.action==='renameInstance'){
      const prior=manager.data.instances.find(row=>row.id===command.instanceId);if(!prior||command.previousName!==prior.name)throw Error('Stale worker name');
      manager.data={...manager.data,instances:manager.data.instances.map(row=>row.id===prior.id?{...row,name:command.name}:row)};
    }else if(command.action==='createInstance'){
      if(command.institutionId!=='strayer'||command.windowId!==null)throw Error('New worker scope must use the one assigned school and no implicit window');
      manager.data={...manager.data,instances:[...manager.data.instances,{id:command.id,workflowId:command.workflowId,name:command.name,institutionId:command.institutionId,institutionRevision:0,windowId:null}]};
    }else throw Error('Rename attempted an unrelated command: '+command.action);
    changed();return manager.data;
  }
};
window.renameWindows={views:{},visible:true,action:async(...args)=>{events.push({action:'unexpected-window-action',args});throw Error('Rename must not operate a browser window');}};
window.chrome={runtime:{sendMessage:(_extension,command,reply)=>{
  if(window.allowWorkerControl&&command.action==='workerStatus'){reply({workers:manager.workers.filter(row=>row.instanceId===command.instanceId)});return;}
  if(window.allowWorkerControl&&command.action==='workerPause'&&command.ownerId==='owner'&&command.instanceId==='active'){
    events.push(structuredClone(command));manager.workers=manager.workers.map(row=>row.instanceId==='active'?{...row,state:'paused',status:'Paused at a safe boundary'}:row);changed();reply({worker:manager.workers.find(row=>row.instanceId==='active')});return;
  }
  events.push({action:'unexpected-extension-command'});throw Error('Rename must not dispatch extension commands');
}}};
window.renameInvariant=()=>({workflows:manager.data.workflows.map(({title,executionTitle,recipe,...rest})=>({...rest,recipe:{...recipe,title:undefined}})),instances:manager.data.instances.map(({name,...rest})=>rest),workers:manager.workers});
document.documentElement.dataset.theme='light';
createRoot(document.getElementById('root')).render(<ThemeProvider theme={theme} colorSchemeNode={null}><RecordingWorkflowCompanion/></ThemeProvider>);
`;
  const compiled=await build({stdin:{contents:entry,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':JSON.stringify('production')},plugins:[{
    name:'synthetic-account-and-browser-state',setup(builder){
      builder.onLoad({filter:/[\\/]useWorkflowManager\.ts$/},()=>({contents:"import {useSyncExternalStore} from 'react';export function useWorkflowManager(){useSyncExternalStore(window.renameStore.subscribe,window.renameStore.snapshot);return window.renameManager;}",loader:'ts'}));
      builder.onLoad({filter:/[\\/]useWorkflowWindowPreviews\.ts$/},()=>({contents:'export function useWorkflowWindowPreviews(){return window.renameWindows;}',loader:'ts'}));
    }
  }]});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const browserErrors=[];page.on('pageerror',error=>browserErrors.push(error.message));
  try{
    await page.route('https://rename-fixture.test/**',route=>route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width,initial-scale=1"><main id="root"></main>'}));
    await page.goto('https://rename-fixture.test/');await page.addStyleTag({content:readFileSync('src/app/globals.css','utf8')});await page.addScriptTag({content:compiled.outputFiles[0].text});
    const library=page.getByRole('region',{name:'Workflow management table'});
    const authoring=page.locator('#workflow-authoring');const createWorkflow=page.getByRole('button',{name:'Create workflow',exact:true});
    assert.ok(await createWorkflow.isVisible());assert.equal(await authoring.isVisible(),false);
    await createWorkflow.press('Enter');assert.ok(await authoring.isVisible());
    await createWorkflow.press('Enter');assert.equal(await authoring.isVisible(),false);
    const before=await page.evaluate(()=>window.renameInvariant());
    await page.getByRole('button',{name:'Show instances for CIS110 assignments',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>window.renameEvents),[]);
    const workflowButton=()=>library.getByRole('button',{name:'Rename workflow CIS110 assignments',exact:true});
    await workflowButton().focus();await workflowButton().press('Enter');
    await page.getByRole('textbox',{name:'Workflow name',exact:true}).fill('Cancelled title');
    await page.getByRole('textbox',{name:'Workflow name',exact:true}).press('Escape');
    assert.ok(await workflowButton().evaluate(node=>node===document.activeElement));
    assert.deepEqual(await page.evaluate(()=>window.renameEvents),[]);
    await workflowButton().press('Enter');
    const workflowName=page.getByRole('textbox',{name:'Workflow name',exact:true});
    await workflowName.fill('   ');await workflowName.press('Enter');
    assert.deepEqual(await page.evaluate(()=>window.renameEvents),[]);
    assert.equal(await workflowName.inputValue(),'   ');
    await workflowName.fill('  CIS110 laboratory drafts  ');await workflowName.press('Enter');
    const renamed=library.getByRole('button',{name:'Rename workflow CIS110 laboratory drafts',exact:true});await renamed.waitFor();
    assert.ok(await renamed.evaluate(node=>node===document.activeElement));
    assert.deepEqual(await page.evaluate(()=>window.renameEvents),[{action:'renameWorkflow',workflowId:'workflow-110',previousName:'CIS110 assignments',name:'CIS110 laboratory drafts'}]);
    for(const [id,prior,next] of [['active','CIS110 active','CIS110 morning'],['paused','CIS110 paused','CIS110 afternoon']]){
      const trigger=library.getByRole('button',{name:'Rename worker '+prior,exact:true});assert.ok(await trigger.isEnabled());
      await trigger.press('Enter');const input=page.getByRole('textbox',{name:'Worker name',exact:true});
      await input.fill('Discard this');await page.getByRole('button',{name:'Cancel rename',exact:true}).click();
      assert.ok(await trigger.evaluate(node=>node===document.activeElement));
      await trigger.press('Enter');await input.fill(next);
      if(id==='active'){
        await page.evaluate(()=>window.renameFailure=true);await input.press('Enter');
        await page.getByText(/Synthetic rename conflict/).first().waitFor();assert.equal(await input.inputValue(),next);
        assert.ok(await input.evaluate(node=>node===document.activeElement));await page.evaluate(()=>window.renameFailure=false);
      }
      await input.press('Enter');const saved=library.getByRole('button',{name:'Rename worker '+next,exact:true});await saved.waitFor();
      assert.ok(await saved.evaluate(node=>node===document.activeElement));
      assert.deepEqual(await page.evaluate(()=>window.renameInvariant()),before);
      assert.equal(await page.getByRole('button',{name:'Rename worker '+next,exact:true}).count(),2,'Quick start and table must display the same saved worker name');
    }
    const commands=await page.evaluate(()=>window.renameEvents);
    assert.deepEqual(commands.slice(1),[
      {action:'renameInstance',workflowId:'workflow-110',instanceId:'active',previousName:'CIS110 active',name:'CIS110 morning'},
      {action:'renameInstance',workflowId:'workflow-110',instanceId:'active',previousName:'CIS110 active',name:'CIS110 morning'},
      {action:'renameInstance',workflowId:'workflow-110',instanceId:'paused',previousName:'CIS110 paused',name:'CIS110 afternoon'},
    ]);
    assert.equal(await library.getByRole('button',{name:'Resume CIS110 afternoon',exact:true}).count(),1);
    assert.equal((await page.evaluate(()=>window.renameManager.data.workflows[0])).executionTitle,'Original execution title');
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Rename controls must fit the normal responsive manager');
      const tableBounds=await library.boundingBox();assert.ok(tableBounds);
      assert.ok(tableBounds.height<=(width===390?1600:1000),'Three expanded production worker rows must stay compact: '+tableBounds.height+'px');
      const columns=await library.evaluate(region=>{
        const table=region.querySelector('table');
        const read=cell=>({label:cell.getAttribute('data-label')||cell.textContent.trim().slice(0,48),x:cell.getBoundingClientRect().x,width:cell.getBoundingClientRect().width});
        const headers=[...table.tHead.rows[0].cells].map(read);
        const rows=[...table.tBodies].flatMap(body=>[...body.rows]).filter(row=>row.cells.length===headers.length&&[...row.cells].every(cell=>cell.colSpan===1)&&!row.closest('[hidden]')&&row.getBoundingClientRect().height>0).map(row=>({id:row.id||'workflow',display:getComputedStyle(row).display,cells:[...row.cells].map(read)}));
        const headBounds = table.tHead.getBoundingClientRect();
        return {headers,rows,headWidth:headBounds.width,headHeight:headBounds.height};
      });
      assert.deepEqual(columns.headers.map(header=>header.label),['Workflow / browser','Institution','Activity','Controls']);
      assert.equal(columns.rows.length,4,'Workflow and all three browser rows must participate in the column comparison');
      for(const row of columns.rows){
        assert.equal(row.cells[1].label,'Institution');assert.equal(row.cells[2].label,'Activity');
        if(width===1280)row.cells.forEach((cell,index)=>assert.ok(Math.abs(cell.x-columns.headers[index].x)<=1,'Library data must start beneath its semantic header: '+JSON.stringify({headers:columns.headers,row})));
        else assert.ok(Math.abs(row.cells[0].x-row.cells[3].x)<=1,'Mobile first and action cells must share full-row indentation: '+JSON.stringify(row));
      }
      if(width===390)assert.ok(columns.headWidth<=1&&columns.headHeight<=1,'The semantic table header must take at most one pixel on mobile');
      if(width===390)for(let index=0;index<4;index++){
        const values=columns.rows.map(row=>row.cells[index].x);assert.ok(Math.max(...values)-Math.min(...values)<=1,'Mobile library column '+index+' is inconsistent: '+JSON.stringify(columns.rows));
      }
      console.log(JSON.stringify({check:'semantic library column coordinates',width,...columns},null,2));
      console.log(JSON.stringify({check:'production expanded workflow table',width,height:Math.round(tableBounds.height),rows:3}));
      if(process.env.WORKFLOW_ARTIFACT_DIR){mkdirSync(process.env.WORKFLOW_ARTIFACT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.WORKFLOW_ARTIFACT_DIR,'workflow-library-'+width+'-light.png'),fullPage:true});}
    }
    const search=page.getByRole('textbox',{name:'Search workflows, institutions or instances',exact:true});
    await search.fill('CIS110 morning');
    assert.equal(await library.getByRole('button',{name:'Rename worker CIS110 morning',exact:true}).count(),1);
    assert.equal(await library.getByRole('button',{name:'Rename worker CIS110 afternoon',exact:true}).count(),0);
    await search.fill('nothing matches this synthetic row');await page.getByText('No workflows match this search.',{exact:true}).waitFor();
    await search.fill('');await page.getByRole('button',{name:'By institution',exact:true}).click();
    await page.getByRole('button',{name:'Strayer',exact:true}).click();
    await page.getByRole('button',{name:'Show instances for CIS110 laboratory drafts',exact:true}).click();
    assert.equal(await library.getByRole('button',{name:'Rename worker CIS110 morning',exact:true}).count(),1);
    await page.getByRole('button',{name:'By workflow',exact:true}).click();
    await page.getByRole('button',{name:'Add instance',exact:true}).click();
    const institution=page.getByRole('combobox',{name:'Institution for new instance',exact:true});
    assert.match(await institution.innerText(),/Strayer/);
    const create=page.getByRole('button',{name:'Create instance',exact:true});assert.ok(await create.isEnabled(),'The sole assigned institution must be selected without an extra choice');
    await page.getByRole('textbox',{name:'Instance name (optional)',exact:true}).fill('CIS110 newly created');await create.click();
    await library.getByRole('button',{name:'Rename worker CIS110 newly created',exact:true}).waitFor();
    const created=(await page.evaluate(()=>window.renameEvents)).at(-1);
    assert.equal(created.action,'createInstance');assert.equal(created.institutionId,'strayer');assert.equal(created.name,'CIS110 newly created');assert.equal(created.windowId,null);
    assert.deepEqual((await page.evaluate(()=>window.renameInvariant())).workers,before.workers);
    assert.equal((await page.evaluate(()=>window.renameEvents)).filter(event=>event.action.startsWith('unexpected')).length,0);
    const settings=page.getByRole('button',{name:'Settings for workflow CIS110 laboratory drafts',exact:true});
    assert.equal(await page.getByRole('button',{name:'Review steps',exact:true}).count(),0);
    await settings.click();await page.getByRole('button',{name:'Review steps',exact:true}).click();
    const title=page.getByRole('textbox',{name:'Workflow title',exact:true});await title.waitFor();
    assert.ok(await authoring.isVisible());assert.ok(await title.evaluate(node=>node===document.activeElement));
    assert.equal(await title.inputValue(),'CIS110 laboratory drafts');
    await title.fill('Unsaved authoring edit remains');await createWorkflow.click();assert.equal(await authoring.isVisible(),false);
    await createWorkflow.click();assert.equal(await title.inputValue(),'Unsaved authoring edit remains');
    await createWorkflow.click();await page.getByRole('button',{name:'Review steps',exact:true}).click();
    assert.equal(await title.inputValue(),'CIS110 laboratory drafts');
    await page.getByRole('button',{name:'Return to draft',exact:true}).click();
    assert.equal(await title.inputValue(),'Unsaved authoring edit remains');assert.ok(await title.evaluate(node=>node===document.activeElement));
    assert.deepEqual((await page.evaluate(()=>window.renameInvariant())).workers,before.workers);
    assert.equal((await page.evaluate(()=>window.renameEvents)).length,commands.length+1,'Search, grouping, disclosure and review must not dispatch run or persistence commands');
    await createWorkflow.click();await settings.click();
    const workerSettings=page.getByRole('button',{name:'Settings for CIS110 morning',exact:true});
    assert.equal(await workerSettings.getAttribute('aria-expanded'),'false');
    assert.equal(await page.getByRole('combobox',{name:'Institution for CIS110 morning',exact:true}).count(),0);
    await page.getByRole('button',{name:'Manage CIS110 morning',exact:true}).click();
    assert.equal(await workerSettings.getAttribute('aria-expanded'),'true');
    assert.ok(await workerSettings.evaluate(node=>node===document.activeElement));
    assert.ok(await page.getByRole('combobox',{name:'Institution for CIS110 morning',exact:true}).isDisabled());
    assert.ok(await page.getByRole('combobox',{name:'Chrome window for CIS110 morning',exact:true}).isDisabled());
    await workerSettings.press('Enter');assert.equal(await workerSettings.getAttribute('aria-expanded'),'false');
    assert.equal((await page.evaluate(()=>window.renameEvents)).length,commands.length+1);
    await page.setViewportSize({width:390,height:844});
    const pause=library.getByRole('button',{name:'Pause CIS110 morning',exact:true});await pause.scrollIntoViewIfNeeded();
    const pauseBounds=await pause.boundingBox();assert.ok(pauseBounds&&pauseBounds.x>=0&&pauseBounds.x+pauseBounds.width<=390&&pauseBounds.height>=24);
    await page.evaluate(()=>window.allowWorkerControl=true);await pause.click();
    await library.getByRole('button',{name:'Resume CIS110 morning',exact:true}).waitFor();
    const afterControl=await page.evaluate(()=>window.renameManager.workers);
    assert.equal(afterControl[0].state,'paused');assert.deepEqual(afterControl[0].queueCounts,before.workers[0].queueCounts);assert.deepEqual(afterControl[1],before.workers[1]);
    assert.deepEqual((await page.evaluate(()=>window.renameEvents)).at(-1),{action:'workerPause',ownerId:'owner',instanceId:'active'});
    console.log('PASS: production workflow and worker rename controls, Enter save, Escape and button cancel, conflict retry, focus, responsive layout, active/paused state and execution scope preserved');
  }catch(error){
    console.error(JSON.stringify({check:'production workflow manager failure',error:error.message,browserErrors,diagnostics:await page.evaluate(()=>({viewport:{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth},events:window.renameEvents,focused:document.activeElement?.outerHTML,inputs:[...document.querySelectorAll('input')].filter(node=>node.getClientRects().length).map(node=>({label:node.labels?.[0]?.textContent,value:node.value,disabled:node.disabled})),text:document.body.innerText.slice(0,16000)})).catch(()=>null)},null,2));
    if(process.env.WORKFLOW_ARTIFACT_DIR){mkdirSync(process.env.WORKFLOW_ARTIFACT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.WORKFLOW_ARTIFACT_DIR,'workflow-library-failure.png'),fullPage:true}).catch(()=>{});}throw error;
  }finally{await page.close();}
}
