// Exercise the shipped MUI controls in Chromium. Only the saved account and extension transport are fixtures.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import verifyRename from "./recorded-workflow-rename.browser.mjs";

const require = createRequire(import.meta.url);
const { build } = require("esbuild");
const { chromium } = require("playwright-core");
const entry = `
import {createRoot} from 'react-dom/client';
import WorkflowQuickStart from './src/app/components/recording-workflows/WorkflowQuickStart';
const url = 'https://fac.strayer.edu/grading/needs-grading';
const rows = [
  {id:'a', name:'CIS376 A', course:'CIS376', sections:'all'},
  {id:'d', name:'CIS110 30 and 33', course:'CIS110', sections:['030','033']},
  {id:'b', name:'CIS376 B', course:'CIS376', sections:'all'},
];
const ownerId = 'owner';
const events = window.observed = [];
const instances = rows.map((row,i)=>({id:row.id, name:row.name, workflowId:'w'+row.id, institutionId:'strayer', windowId:100+i, dedicatedWindowSession:'win'+row.id}));
const workflows = rows.map(row=>({id:'w'+row.id, title:row.course+' assignments', version:1, assignmentInstitutionIds:['strayer'], url,
  recipe:{title:'Draft feedback',steps:[{kind:'rubricFromReport',target:'Rubric',timeSec:0},{kind:'generateFeedback',target:'Generate feedback',timeSec:1}],
  queue:{source:'strayer-needs-grading',courseCode:row.course,sections:row.sections,assignment:'all-assignments',weeks:[],policy:'existing-and-new'}}}));
const tabs = instances.map((r,i)=>({id:200+i, key:url, title:'Needs Grading', origin:'https://fac.strayer.edu'}));
const chromeState = {version:'1.5.1',bindingToken:'session',queueAvailable:true,backlogAvailable:true,recordedQueueConfigurationAvailable:true,generalAssignmentAssessmentAvailable:true,selectedFacSectionsAvailable:true,
  windows:instances.map((r,i)=>({id:r.windowId,tabs:[tabs[i]]}))};
const data = {ownerId,instances,workflows,institutions:[{id:'strayer', label:'Strayer', origin:'https://canvas.strayer.edu'}]};
const manager = { ...chromeState,data,ownerId,busy:false,workers:[],current:()=>true,request:async()=>data,refreshBrowser:async()=>chromeState,refreshWorkers:async()=>{},perform:async action=>action() };
const instanceWindows = {action:async id=>{events.push({action:'open',id});}};
window.chrome = window.chrome || {};
window.chrome.runtime = {sendMessage:(_extension,command,reply)=>{
  const index=rows.findIndex(row=>row.id===command.instanceId);
  if (command.action==='workerPrepareQueue') { reply({queueTab:tabs[index]}); return; }
  if (command.action!=='workerStart' || index<0) throw Error('Unexpected synthetic action');
  events.push({action:'start',id:command.instanceId,sections:command.recipe.queue.sections});
  if (location.search==='?fail-first' && index===0) {reply({error:'Fixture window unavailable'});return;}
  reply({worker:{ownerId,instanceId:command.instanceId,state:'watching',mode:'queue',reason:'watching',status:'Watching'}});
}};
createRoot(document.getElementById('root')).render(<WorkflowQuickStart manager={manager} instanceWindows={instanceWindows}/>);
`;
const compiled = await build({ stdin: { contents: entry, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false,
  jsx: "automatic", define: { "process.env.NODE_ENV": JSON.stringify("production") } });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.route("https://fixture.test/**", route => route.fulfill({ contentType: "text/html", body: '<meta name="viewport" content="width=device-width,initial-scale=1"><main id="root"></main>' }));
  async function mount(query = "") {
    await page.goto("https://fixture.test/" + query);
    await page.addScriptTag({ content: compiled.outputFiles[0].text });
    await page.getByRole("button", { name: "Start selected (0)" }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.observed), []);
  }
  const checked = name => page.getByRole("checkbox", { name: "Select " + name + " to start", exact: true });
  const single = name => page.getByRole("button", { name: "Start " + name, exact: true });
  await mount();
  assert.ok(await page.getByRole("button", { name: "Start selected (0)" }).isDisabled());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await single("CIS110 30 and 33").click();
  await page.waitForFunction(() => window.observed.some(event => event.action === "start"));
  assert.deepEqual(await page.evaluate(() => window.observed), [{action:"open",id:"d"},{action:"start",id:"d",sections:["030","033"]}]);
  for (const query of ["", "?fail-first"]) {
    await mount(query);
    await checked("CIS376 A").focus();
    await checked("CIS376 A").press("Space");
    await checked("CIS110 30 and 33").check();
    assert.deepEqual(await page.evaluate(() => window.observed), []);
    await page.getByRole("button", { name: "Start selected (2)" }).press("Enter");
    await page.waitForFunction(() => window.observed.filter(event => event.action === "start").length === 2);
    const starts = await page.evaluate(() => window.observed.filter(event => event.action === "start"));
    assert.deepEqual(starts,[{action:"start",id:"a",sections:"all"},{action:"start",id:"d",sections:["030","033"]}]);
    assert.ok(await single("CIS376 B").isEnabled());
    if (query) await page.getByText("Fixture window unavailable", { exact: true }).waitFor();
  }
  console.log("PASS: mobile Quick start, one-click launch, keyboard bulk launch, partial failure, and untouched worker B");
  await verifyRename({browser,build});
} finally { await browser.close(); }
