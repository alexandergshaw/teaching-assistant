// Exercise the shipped MUI controls in Chromium. Only the saved account and extension transport are fixtures.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import verifyRename from "./recorded-workflow-rename.browser.mjs";

const require = createRequire(import.meta.url);
const { build } = require("esbuild");
const { chromium } = require("playwright-core");
const entry = `
import {createRoot} from 'react-dom/client';
import {ThemeProvider} from '@mui/material/styles';
import theme from './src/app/theme';
import WorkflowQuickStart from './src/app/components/recording-workflows/WorkflowQuickStart';
const url = 'https://fac.strayer.edu/grading/needs-grading';
const operations=new URLSearchParams(location.search).has('operations');
document.documentElement.dataset.theme=new URLSearchParams(location.search).has('dark')?'dark':'light';
const rows = [
  {id:'a', name:'CIS376 A', course:'CIS376', sections:'all'},
  {id:'d', name:'CIS110 30 and 33', course:'CIS110', sections:['030','033']},
  {id:'b', name:'CIS376 B', course:'CIS376', sections:'all'},
];
if(operations)rows.push({id:'old',name:'Previous CIS376',course:'CIS376',sections:'all'},{id:'done',name:'Completed CIS110',course:'CIS110',sections:['030','033']},{id:'blocked',name:'Blocked CIS110',course:'CIS110',sections:['030','033']},{id:'manual',name:'Review CIS376 long laboratory feedback worker',course:'CIS376',sections:'all'});
const ownerId = 'owner';
const events = window.observed = [];
const preparations = window.preparations = [];
const instances = rows.map((row,i)=>({id:row.id, name:row.name, workflowId:'w'+row.id, institutionId:'strayer', windowId:100+i, dedicatedWindowSession:'win'+row.id}));
const workflows = rows.map(row=>({id:'w'+row.id, title:row.course+' assignments', version:1, assignmentInstitutionIds:['strayer'], url,
  recipe:{title:'Draft feedback',steps:[{kind:'rubricFromReport',target:'Rubric',timeSec:0},{kind:'generateFeedback',target:'Generate feedback',timeSec:1}],
  queue:{source:'strayer-needs-grading',courseCode:row.course,sections:row.sections,assignment:'all-assignments',weeks:[],policy:'existing-and-new'}}}));
const tabs = instances.map((r,i)=>({id:200+i, key:url, title:'Needs Grading', origin:'https://fac.strayer.edu'}));
const chromeState = {version:'1.5.1',bindingToken:'session',queueAvailable:true,backlogAvailable:true,recordedQueueConfigurationAvailable:true,generalAssignmentAssessmentAvailable:true,selectedFacSectionsAvailable:true,
  windows:instances.map((r,i)=>({id:r.windowId,tabs:[tabs[i]]}))};
const data = {ownerId,instances,workflows,institutions:[{id:'strayer', label:'Strayer', origin:'https://canvas.strayer.edu'}]};
const initialWorkers=operations?[['a','watching'],['d','paused'],['old','stopped'],['done','completed'],['blocked','blocked'],['manual','manual']].map(([id,state])=>({ownerId,instanceId:id,workflowId:'w'+id,workflowVersion:1,state,mode:'queue',queuePolicy:'existing-and-new',reason:state==='blocked'?'session-restart':state,status:state==='blocked'?'Inspect the preserved queue before recovery':state==='paused'?'Paused at a safe boundary':'Watching saved queue',queueCounts:{pending:2,drafted:3,skipped:1,needsReview:4},windowId:instances.find(row=>row.id===id).windowId,tabId:tabs[rows.findIndex(row=>row.id===id)].id,key:url})):[];
const manager = window.fixtureManager = { ...chromeState,data,ownerId,busy:false,workers:initialWorkers,current:()=>true,request:async()=>data,refreshBrowser:async()=>chromeState,refreshWorkers:async()=>render(),perform:async action=>{if(manager.busy)return;manager.busy=true;render();try{await action();}finally{manager.busy=false;render();}} };
const instanceWindows = {action:async id=>{events.push({action:'open',id});}};
window.chrome = window.chrome || {};
window.chrome.runtime = {sendMessage:(_extension,command,reply)=>{
  const index=rows.findIndex(row=>row.id===command.instanceId);
  if(command.action==='workerStatus'){reply({workers:manager.workers.filter(row=>row.instanceId===command.instanceId)});return;}
  if(command.action==='workerPause'){
    events.push({action:'pause',id:command.instanceId,ownerId:command.ownerId});
    manager.workers=manager.workers.map(row=>row.instanceId===command.instanceId?{...row,state:'paused',status:'Paused at a safe boundary'}:row);
    reply({worker:manager.workers.find(row=>row.instanceId===command.instanceId)});return;
  }
  if (command.action==='workerPrepareQueue') { preparations.push(structuredClone(command)); reply({queueTab:tabs[index]}); return; }
  if (command.action!=='workerStart' || index<0) throw Error('Unexpected synthetic action');
  events.push({action:'start',id:command.instanceId,sections:command.recipe.queue.sections});
  if(operations)window.resumeCommand=structuredClone(command);
  if (location.search==='?fail-first' && index===0) {reply({error:'Fixture window unavailable'});return;}
  const worker={ownerId,instanceId:command.instanceId,state:'watching',mode:'queue',queuePolicy:'existing-and-new',reason:'watching',status:'Watching'};
  if(operations)manager.workers=manager.workers.map(row=>row.instanceId===command.instanceId?{...row,...worker}:row);
  reply({worker});
}};
const root=createRoot(document.getElementById('root'));
function render(){root.render(<ThemeProvider theme={theme} colorSchemeNode={null}><WorkflowQuickStart manager={manager} instanceWindows={instanceWindows} onManageInstance={id=>events.push({action:'manage',id})}/></ThemeProvider>);}render();
`;
const compiled = await build({ stdin: { contents: entry, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false,
  jsx: "automatic", define: { "process.env.NODE_ENV": JSON.stringify("production") } });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"] });
let page,stage='mount';const browserErrors=[];
try {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror',error=>browserErrors.push(error.message));
  await page.route("https://fixture.test/**", route => route.fulfill({ contentType: "text/html", body: '<meta name="viewport" content="width=device-width,initial-scale=1"><main id="root"></main>' }));
  async function mount(query = "") {
    stage='mount '+(query||'single-start');
    await page.goto("https://fixture.test/" + query);
    await page.addStyleTag({content:readFileSync('src/app/globals.css','utf8')});
    await page.addScriptTag({ content: compiled.outputFiles[0].text });
    await page.getByRole("button", { name: "Grade selected (0)" }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.observed), []);
  }
  const checked = name => page.getByRole("checkbox", { name: "Select " + name + " to start", exact: true });
  const single = name => page.getByRole("button", { name: "Start grading " + name, exact: true });
  await mount();
  assert.ok(await page.getByRole("button", { name: "Grade selected (0)" }).isDisabled());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await single("CIS110 30 and 33").click();
  await page.waitForFunction(() => window.observed.some(event => event.action === "start"));
  assert.deepEqual(await page.evaluate(() => window.observed), [{action:"start",id:"d",sections:["030","033"]}]);
  assert.deepEqual(await page.evaluate(() => window.preparations.map(({instanceId,windowId})=>({instanceId,windowId}))), [{instanceId:"d",windowId:101}]);
  for (const query of ["", "?fail-first"]) {
    await mount(query);
    await checked("CIS376 A").focus();
    await checked("CIS376 A").press("Space");
    await checked("CIS110 30 and 33").check();
    assert.deepEqual(await page.evaluate(() => window.observed), []);
    await page.getByRole("button", { name: "Grade selected (2)" }).press("Enter");
    await page.waitForFunction(() => window.observed.filter(event => event.action === "start").length === 2);
    await page.waitForFunction(()=>!window.fixtureManager.busy);
    const starts = await page.evaluate(() => window.observed.filter(event => event.action === "start"));
    assert.deepEqual(starts,[{action:"start",id:"a",sections:"all"},{action:"start",id:"d",sections:["030","033"]}]);
    assert.deepEqual(await page.evaluate(() => window.observed), starts, "Listed dedicated FAC windows must not invoke preview Open");
    assert.deepEqual(await page.evaluate(() => window.preparations.map(({instanceId,windowId})=>({instanceId,windowId}))), [{instanceId:"a",windowId:100},{instanceId:"d",windowId:101}]);
    assert.ok(await single("CIS376 B").isEnabled());
    if (query) await page.getByText("Fixture window unavailable", { exact: true }).waitFor();
  }
  const geometry=[];
  for(const [width,dark] of [[1536,false],[390,false],[1536,true]]){
    await page.setViewportSize({width,height:960});await mount('?operations'+(dark?'&dark':''));
    stage='operations '+width+' '+(dark?'dark':'light');
    const panel=page.getByRole('region',{name:'Quick start workflows'});
    // Named sections have region semantics; measure the real shipped panel.
    const operational=page.getByRole('button',{name:/^Rename worker /});
    assert.equal(await operational.count(),3,'Only live, paused and ready workers belong in the initial operational list');
    assert.equal(await page.getByRole('button',{name:'Manage Blocked CIS110',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Manage Previous CIS376',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Needs attention (2) · 8 need review',exact:true}).getAttribute('aria-expanded'),'false');
    assert.equal(await page.getByRole('button',{name:'Previous runs (2) · 8 need review',exact:true}).getAttribute('aria-expanded'),'false');
    const bounds=await panel.boundingBox();assert.ok(bounds);
    const nameBounds=await page.getByRole('button',{name:'Rename worker CIS376 A',exact:true}).boundingBox();
    const actionBounds=await page.getByRole('button',{name:'Pause CIS376 A',exact:true}).boundingBox();
    const horizontalTravel=Math.abs(nameBounds.x+nameBounds.width/2-actionBounds.x-actionBounds.width/2);
    geometry.push({width,dark,height:Math.round(bounds.height),visibleRows:3,horizontalTravel:Math.round(horizontalTravel)});
    if(width===1536)assert.ok(horizontalTravel<=600,'Primary worker action must be near its name and rename cluster: '+horizontalTravel+'px');
    if(width===1536)assert.ok(bounds.height<=320,'Seven saved workers must fit in a compact default operational panel: '+bounds.height+'px');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(dark){
      const contrast=await page.evaluate(()=>{
        const parse=value=>{const parts=value.match(/[\d.]+/g)?.map(Number)||[];return parts.length>=3?[...parts.slice(0,3),parts[3]??1]:[0,0,0,0];};
        const blend=(fg,bg)=>fg.slice(0,3).map((value,index)=>value*fg[3]+bg[index]*(1-fg[3]));
        const luminance=color=>color.map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
        return [['Rename worker CIS376 A','[aria-label="Rename worker CIS376 A"]'],['Pause CIS376 A','[aria-label="Pause CIS376 A"]'],['Active worker state','[data-worker-id="a"] [role="status"] span']].map(([name,selector])=>{
          const element=document.querySelector(selector);const chain=[];for(let node=element;node;node=node.parentElement)chain.unshift(node);
          let background=[255,255,255];for(const node of chain)background=blend(parse(getComputedStyle(node).backgroundColor),background);
          const foreground=blend(parse(getComputedStyle(element).color),background);const values=[luminance(foreground),luminance(background)].sort((a,b)=>a-b);
          return {name,ratio:(values[1]+.05)/(values[0]+.05),foreground,background};
        });
      });
      for(const sample of contrast)assert.ok(sample.ratio>=4.5,'Dark-mode small action text must remain legible: '+JSON.stringify(sample));
      geometry.at(-1).contrast=contrast.map(({name,ratio})=>({name,ratio:Number(ratio.toFixed(2))}));
    }
    if(process.env.WORKFLOW_ARTIFACT_DIR){mkdirSync(process.env.WORKFLOW_ARTIFACT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.WORKFLOW_ARTIFACT_DIR,'workers-'+width+'-'+(dark?'dark':'light')+'.png'),fullPage:true});}
    for(const name of ['Pause CIS376 A','Resume CIS110 30 and 33','Start grading CIS376 B']){
      const target=page.getByRole('button',{name,exact:true});assert.ok(await target.isEnabled());const rect=await target.boundingBox();
      assert.ok(rect&&rect.width>=24&&rect.height>=24&&rect.x>=0&&rect.x+rect.width<=width,name+' must be a visible usable target');
    }
    assert.match(await panel.innerText(),/3 drafted/);assert.match(await panel.innerText(),/4 (?:need review|review)/);
    stage='direct Pause '+width+' '+dark;
    const pause=page.getByRole('button',{name:'Pause CIS376 A',exact:true});const hit=await pause.boundingBox();await page.mouse.click(hit.x+hit.width/2,hit.y+hit.height/2);
    await page.getByRole('button',{name:'Resume CIS376 A',exact:true}).waitFor();
    await page.waitForFunction(()=>!window.fixtureManager.busy);
    assert.deepEqual(await page.evaluate(()=>window.observed),[{action:'pause',id:'a',ownerId:'owner'}]);
    stage='exact-scope Resume '+width+' '+dark;
    await page.getByRole('button',{name:'Resume CIS110 30 and 33',exact:true}).press('Enter');
    await page.getByRole('button',{name:'Pause CIS110 30 and 33',exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.observed),[{action:'pause',id:'a',ownerId:'owner'},{action:'start',id:'d',sections:['030','033']}]);
    const resumed=await page.evaluate(()=>window.resumeCommand);
    assert.equal(resumed.ownerId,'owner');assert.equal(resumed.instanceId,'d');assert.equal(resumed.mode,'queue');assert.equal(resumed.queuePolicy,'existing-and-new');
    assert.equal(resumed.windowId,101);assert.equal(resumed.tabId,201);assert.deepEqual(resumed.recipe.queue.sections,['030','033']);
    await page.getByRole('button',{name:/Needs attention \(2\)/}).click();
    await page.getByRole('button',{name:'Manage Blocked CIS110',exact:true}).click();
    await page.getByRole('button',{name:/Previous runs \(2\)/}).click();
    await page.getByRole('button',{name:'Manage Previous CIS376',exact:true}).click();
    assert.deepEqual((await page.evaluate(()=>window.observed)).slice(2),[{action:'manage',id:'blocked'},{action:'manage',id:'old'}]);
    assert.ok(await page.getByRole('button',{name:'Start grading CIS376 B',exact:true}).isEnabled());
    stage='expanded grid alignment '+width+' '+dark;
    const alignment=await page.evaluate(()=>[...document.querySelectorAll('[data-worker-id]')].map(row=>{
      const columns=['checkbox','name','actions','scope','status'].map(key=>{
        const node=row.querySelector('[data-worker-column="'+(key==='checkbox'?'selection':key)+'"]');if(!node)throw Error('Missing semantic worker grid slot '+key);
        const rect=node.getBoundingClientRect();return {key,x:rect.x,width:rect.width,right:rect.right,scrollWidth:node.scrollWidth,clientWidth:node.clientWidth};
      });
      const label=row.querySelector('[data-worker-column="name"] .MuiTypography-body2');const range=document.createRange();range.selectNodeContents(label);
      return {id:row.getAttribute('data-worker-id'),display:getComputedStyle(row).display,columns,nameLines:[...range.getClientRects()].filter(rect=>rect.width>0&&rect.height>0).length};
    }));
    assert.equal(alignment.length,7,'Expanded sections must participate in the same alignment check');
    const starts={};
    for(const key of ['checkbox','name','actions','scope','status']){
      const values=alignment.map(row=>row.columns.find(column=>column.key===key).x);const spread=Math.max(...values)-Math.min(...values);
      starts[key]={min:Math.min(...values),max:Math.max(...values),spread};
      assert.ok(spread<=1,key+' start positions differ across heterogeneous worker rows: '+JSON.stringify(alignment));
    }
    const groupLabels=await panel.evaluate(element=>[...element.querySelectorAll('[data-worker-title],[data-worker-disclosure-label]')].map(label=>({text:label.textContent,x:label.getBoundingClientRect().x})));
    assert.equal(groupLabels.length,3);
    for(const label of groupLabels)assert.ok(Math.abs(label.x-starts.name.min)<=1,'Panel title and disclosure text must align with the worker-name column: '+JSON.stringify({label,name:starts.name}));
    if(width===390){
      for(const row of alignment){
        const indented=row.columns.filter(column=>column.key!=='checkbox');
        assert.ok(Math.max(...indented.map(column=>column.x))-Math.min(...indented.map(column=>column.x))<=1,'Mobile name, action, scope and status must share an indentation: '+JSON.stringify(row));
        assert.ok(row.columns.every(column=>column.x>=0&&column.right<=width+1),'Mobile grid slot overflows: '+JSON.stringify(row));
        assert.ok(indented.filter(column=>column.key!=='actions').every(column=>column.scrollWidth<=column.clientWidth+1),'Mobile text must wrap within its slot: '+JSON.stringify(row));
      }
      assert.ok(alignment.find(row=>row.id==='manual').nameLines>=2,'The long worker label must wrap rather than overflow or truncate');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    geometry.at(-1).grid={starts,groupLabels,rows:alignment.map(({id,nameLines})=>({id,nameLines}))};
    console.log(JSON.stringify({check:'shared worker grid coordinates',width,dark,starts,groupLabels,rows:alignment},null,2));
    if(process.env.WORKFLOW_ARTIFACT_DIR)await page.screenshot({path:path.join(process.env.WORKFLOW_ARTIFACT_DIR,'workers-expanded-'+width+'-'+(dark?'dark':'light')+'.png'),fullPage:true});
  }
  console.log(JSON.stringify({check:'operational panel geometry and real controls',geometry,zeroAutomaticDispatch:true,exactPausedScope:true,untouchedB:true}));
  console.log("PASS: mobile Quick start, one-click launch, keyboard bulk launch, partial failure, and untouched worker B");
  stage='production manager rename and library';
  await verifyRename({browser,build});
} catch(error) {
  const diagnostics=page&&!page.isClosed()?await page.evaluate(()=>({viewport:{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth},events:window.observed,workers:window.fixtureManager?.workers,buttons:[...document.querySelectorAll('button')].filter(node=>node.getClientRects().length).map(node=>({name:node.getAttribute('aria-label')||node.textContent,disabled:node.disabled,expanded:node.getAttribute('aria-expanded')})),text:document.body.innerText.slice(0,12000)})).catch(()=>null):null;
  console.error(JSON.stringify({check:'workflow browser failure',stage,error:error.message,browserErrors,diagnostics},null,2));
  if(page&&!page.isClosed()&&process.env.WORKFLOW_ARTIFACT_DIR){mkdirSync(process.env.WORKFLOW_ARTIFACT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.WORKFLOW_ARTIFACT_DIR,'workflow-failure.png'),fullPage:true}).catch(()=>{});}
  throw error;
} finally { await browser.close(); }
