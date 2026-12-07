import assert from 'node:assert/strict';

// Render the production manager and rows. Only account persistence, authentication
// and the extension transport are replaced; no rename markup is recreated here.
export default async function verifyRename({browser,build}) {
  const entry = `
import {createRoot} from 'react-dom/client';
import RecordedWorkflowManager from './src/app/components/recording-workflows/RecordedWorkflowManager';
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
    }else throw Error('Rename attempted an unrelated command: '+command.action);
    changed();return manager.data;
  }
};
window.renameWindows={views:{},visible:true,action:async(...args)=>{events.push({action:'unexpected-window-action',args});throw Error('Rename must not operate a browser window');}};
window.chrome={runtime:{sendMessage:()=>{events.push({action:'unexpected-extension-command'});throw Error('Rename must not dispatch extension commands');}}};
window.renameInvariant=()=>({workflows:manager.data.workflows.map(({title,executionTitle,recipe,...rest})=>({...rest,recipe:{...recipe,title:undefined}})),instances:manager.data.instances.map(({name,...rest})=>rest),workers:manager.workers});
createRoot(document.getElementById('root')).render(<RecordedWorkflowManager recipe={null} sourceFile={null} sourceReference={null} draftBusy={false} onReview={()=>{throw Error('Rename must not review or run');}}/>);
`;
  const compiled=await build({stdin:{contents:entry,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':JSON.stringify('production')},plugins:[{
    name:'synthetic-account-and-browser-state',setup(builder){
      builder.onLoad({filter:/[\\/]useWorkflowManager\.ts$/},()=>({contents:"import {useSyncExternalStore} from 'react';export function useWorkflowManager(){useSyncExternalStore(window.renameStore.subscribe,window.renameStore.snapshot);return window.renameManager;}",loader:'ts'}));
      builder.onLoad({filter:/[\\/]useWorkflowWindowPreviews\.ts$/},()=>({contents:'export function useWorkflowWindowPreviews(){return window.renameWindows;}',loader:'ts'}));
    }
  }]});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  try{
    await page.route('https://rename-fixture.test/**',route=>route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width,initial-scale=1"><main id="root"></main>'}));
    await page.goto('https://rename-fixture.test/');await page.addScriptTag({content:compiled.outputFiles[0].text});
    const library=page.getByRole('region',{name:'Workflow management table'});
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
    assert.equal(await page.getByRole('button',{name:'Resume',exact:true}).count(),1);
    assert.equal((await page.evaluate(()=>window.renameManager.data.workflows[0])).executionTitle,'Original execution title');
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Rename controls must fit the normal responsive manager');
    }
    console.log('PASS: production workflow and worker rename controls, Enter save, Escape and button cancel, conflict retry, focus, responsive layout, active/paused state and execution scope preserved');
  }finally{await page.close();}
}
