import { spawnSync } from 'node:child_process';
import { canonical, digest } from './json';
import type { Candidate, Context, LoopState, Worker } from './types';
import { fullLinuxGate, testingProject } from './testing-linux';
import { commandEnvironment } from './candidate';

export const testingCategories = ['research','case-design','independent-testing','stress-edge','mutation','live-ui','linux-regression','retest','evidence'] as const;
export type TestingCategory = typeof testingCategories[number];
export type TestingRevision = { commit: string | null; diffDigest: string };
export type TestingCase = {
  id: string; category: TestingCategory; requirement: string; environment: 'local'|'linux'|'live'|'mock';
  phase: 'pre-release'|'post-deploy'; status: 'passed'|'failed'|'pending'; evidence: string[];
  rationale: string; research: string[]; retestOf?: string; observations?:string[];
};
export type TestingObservation = {schemaVersion:1;item:string;candidate:Candidate;revision:TestingRevision;observer:Worker;
  environment:'live'|'mock'|'local';status:'passed'|'failed'|'blocked';observedAt:number;
  provenance:{kind:'browser'|'human';target:string;method:string};attachments:{path:string;hash:string}[]};
export type TestingPhaseReport = {
  schemaVersion: 1; item: string; candidate: Candidate; revision: TestingRevision; worker: Worker;
  implementationAuthors?:Worker[];
  categories: Record<TestingCategory,{applicability:'required'|'not-applicable';rationale:string;cases:string[]}>;
  cases: TestingCase[];
};
export type TestingAssessment={complete:boolean;productionComplete:boolean;postDeployPending:string[];pendingRequirements:string[];artifact:string|null;problems:string[];limitations:string[]};
const requireThat = (value: unknown, message: string): void => { if (!value) throw new Error(`Testing phase: ${message}`); };
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(nonempty);
const same = (left: unknown, right: unknown) => canonical(left) === canonical(right);
// Automatic worker packets disclose only the owned manifest. The full digest
// and runtime/policy bindings still refer to the controller's complete candidate.
function candidateCorresponds(supplied:Candidate,observed:Candidate):boolean {
  return !!supplied && !!supplied.files && typeof supplied.files==='object' && !Array.isArray(supplied.files) &&
    same({...supplied,files:observed.files},observed) && Object.entries(supplied.files).every(([name,hash])=>Object.hasOwn(observed.files,name) && observed.files[name]===hash);
}
function checkedArtifact(state:LoopState,id:string,context:Context,kind:string,item:string) {
  const a=state.artifacts[id],activity=a && state.activities[a.activity];
  requireThat(a && activity?.item===item && activity.kind===kind && activity.status==='accepted' && a.acceptedHash===a.hash && context.artifacts[id]?.hash===a.hash,`${kind} artifact missing, unaccepted or stale`);
  requireThat(state.events.some(e=>e.type==='review.record' && e.payload.artifact===id && e.payload.hash===a.hash && e.payload.verdict==='clean' && (()=>{
    const reviewer=state.assignments[String(e.payload.assignment)];return reviewer?.role==='checker' && reviewer.status==='finished' && reviewer.worker.instance!==a.author.instance && reviewer.worker.context!==a.author.context;
  })()),`${kind} needs actual independent completed review`);
  return a;
}

/** Pins Git revision as well as candidate bytes; never fetches or writes Git. */
export function captureTestingRevision(workspace: string): TestingRevision {
  const run = (args:string[]) => spawnSync('git',args,{cwd:workspace,encoding:'buffer',windowsHide:true,maxBuffer:16*1024*1024,
    env:{...process.env,GIT_NO_REPLACE_OBJECTS:'1'}});
  const head=run(['rev-parse','--verify','HEAD']);
  if (head.status!==0) return {commit:null,diffDigest:digest('unversioned workspace; candidate files remain mandatory')};
  const commit=head.stdout.toString('utf8').trim();
  requireThat(/^[a-f0-9]{40,64}$/.test(commit),'Git HEAD is unavailable');
  const diff=run(['diff','--binary','HEAD','--']);
  requireThat(!diff.error && diff.status===0,'Git diff observation failed');
  // Candidate.files already pins untracked source names and bytes. Including
  // generated, excluded artifact names here would make a report stale merely
  // by writing its own source file before import.
  return {commit,diffDigest:digest(diff.stdout)};
}

function evaluate(state:LoopState,itemId:string,context:Context,phase:'pre-release'|'post-deploy') {
  requireThat(['pre-release','post-deploy'].includes(phase),'unknown completion phase');
  const item=state.items[itemId];requireThat(item,'unknown item; name every requested item');
  const artifacts=Object.values(state.artifacts).filter(a=>state.activities[a.activity]?.item===itemId && state.activities[a.activity]?.kind==='testing-phase');
  requireThat(artifacts.length,'mandatory independently checked testing-phase artifact missing; legacy state is not evidence');
  const artifact=artifacts.sort((a,b)=>b.version-a.version)[0],activity=state.activities[artifact.activity];
  requireThat(artifact.acceptedHash===artifact.hash && context.artifacts[artifact.id]?.hash===artifact.hash,'testing artifact is unaccepted or source bytes stale');
  requireThat(artifact.version===Math.max(...artifacts.filter(a=>a.activity===artifact.activity).map(a=>a.version)),'testing artifact superseded');
  const reviewEvents=state.events.filter(e=>e.type==='review.record' && e.payload.artifact===artifact.id && e.payload.hash===artifact.hash && e.payload.verdict==='clean');
  requireThat(activity.status==='accepted' && reviewEvents.some(e=>{
    const checker=state.assignments[String(e.payload.assignment)];
    return checker?.role==='checker' && checker.status==='finished' && checker.worker.instance!==artifact.author.instance && checker.worker.context!==artifact.author.context;
  }),'actual independent testing review and finished checker required');
  const report=context.testingReports?.[artifact.id] as TestingPhaseReport | undefined;
  requireThat(report?.schemaVersion===1 && report.item===itemId,'observed testing report missing or wrong item');
  requireThat(candidateCorresponds(report!.candidate,context.candidate) && same(artifact.candidate,context.candidate),'testing candidate is stale');
  requireThat(context.testingRevision && same(report!.revision,context.testingRevision),'testing commit or diff is stale');
  requireThat(same(report!.worker,artifact.author),'testing report author mismatch');
  requireThat(report!.implementationAuthors===undefined || Array.isArray(report!.implementationAuthors),'implementation author mapping invalid');
  const implementers=[...Object.values(state.assignments).filter(a=>a.item===itemId && a.role==='implementer').map(a=>a.worker),...(report!.implementationAuthors??[])];
  requireThat(implementers.length>0,'record actual implementation authors, including when the implementation loop was skipped');
  requireThat(implementers.every(w=>w.instance!==artifact.author.instance && w.context!==artifact.author.context),'testing executor must be independent of implementation');
  requireThat(report!.categories && same(Object.keys(report!.categories).sort(),[...testingCategories].sort()),'all testing categories must be explicitly scoped');
  requireThat(Array.isArray(report!.cases) && report!.cases.length>0,'executed case inventory missing');
  const cases=report!.cases;
  requireThat(cases.every(c=>nonempty(c.id)) && new Set(cases.map(c=>c.id)).size===cases.length,'case IDs must be unique');
  const mandatory=new Set<TestingCategory>(['research','case-design','independent-testing','evidence']);
  const scopedPaths=[...item.affectedPaths,...Object.keys(context.candidate.files).filter(file=>item.affectedPaths.some(p=>file===p || file.startsWith(p.replace(/\/$/,'')+'/')))];
  if(scopedPaths.some(p=>/\.(?:tsx?|jsx?|mjs|cjs|html|css|py|sql)$/.test(p)))mandatory.add('linux-regression');
  if(scopedPaths.some(p=>/\.(?:tsx|jsx|html|css)$/.test(p) || /^tools\/strayer-companion\/.*\.js$/.test(p)))mandatory.add('live-ui');
  const assigned=new Set<string>();
  for(const category of testingCategories){
    const scope=report!.categories[category];
    requireThat(scope && ['required','not-applicable'].includes(scope.applicability) && nonempty(scope.rationale) && strings(scope.cases),`${category} needs applicability, rationale and case IDs`);
    if(scope.applicability==='not-applicable'){
      requireThat(!mandatory.has(category) && scope.cases.length===0,`${category} cannot be silently omitted for this scope`);
      requireThat(!/^(?:n\/?a|not applicable|none|skip|skipped|not needed)[.! ]*$/i.test(scope.rationale.trim()),`${category} inapplicability needs a concrete scoped reason`);
    }else{
      requireThat(scope.cases.length>0,`${category} requires planned cases`);
      for(const id of scope.cases){requireThat(!assigned.has(id) && cases.some(c=>c.id===id && c.category===category),`${category} has duplicate or missing planned case ${id}`);assigned.add(id);}
    }
  }
  requireThat(assigned.size===cases.length,'unmapped cases cannot disappear from category coverage');
  const executions=Object.values(state.evidence).filter(e=>state.assignments[e.assignment]?.item===itemId);
  for(const failed of executions.filter(e=>e.exitCode!==0))requireThat(cases.some(c=>c.status==='failed' && c.evidence.includes(failed.id)),`failed execution ${failed.id} must remain visible with its retest`);
  for(const gate of new Set(executions.map(e=>e.gate))){
    const latest=executions.filter(e=>e.gate===gate && same(e.candidate,context.candidate)).sort((a,b)=>b.finished-a.finished)[0];
    requireThat(!latest || latest.exitCode===0,`latest execution of ${gate} failed or is uncertain; repair and retest before completion`);
  }
  const pending:string[]=[];
  for(const test of cases){
    requireThat(item.criteria.includes(test.requirement) && nonempty(test.rationale) && strings(test.evidence) && strings(test.research),'case requirement or evidence mapping invalid');
    requireThat(['local','linux','live','mock'].includes(test.environment) && ['pre-release','post-deploy'].includes(test.phase) && ['passed','failed','pending'].includes(test.status),'case execution status/environment missing');
    if(test.category==='research' || test.category==='live-ui')requireThat(test.research.length>0,'research sources required for research and live UI');
    if(test.category==='live-ui')requireThat(test.environment==='live','mocked UI evidence cannot establish live UI');
    if(test.phase==='post-deploy' && test.status==='pending'){
      requireThat(test.environment==='live','only an explicitly scoped post-deploy live check may remain pending');pending.push(test.id);continue;
    }
    requireThat(test.observations===undefined || strings(test.observations),'invalid observation IDs');
    requireThat(test.status!=='pending' && test.evidence.length+(test.observations?.length??0)>0,`required case ${test.id} was not executed`);
    const observations=test.evidence.map(id=>{const e=state.evidence[id];requireThat(e && same(context.evidence[id],e) && state.assignments[e.assignment]?.item===itemId &&
      state.events.some(event=>event.type==='evidence.record' && same(event.payload.evidence,e)),`case ${test.id} lacks actual runner evidence ${id}`);return e;});
    const observed=(test.observations??[]).map(id=>{
      const a=checkedArtifact(state,id,context,'testing-observation',itemId),o=context.testingObservations?.[id] as TestingObservation|undefined;
      requireThat(o?.schemaVersion===1 && o.item===itemId && same(o.observer,a.author) && (test.status==='failed' || same(a.candidate,context.candidate)) && candidateCorresponds(o.candidate,test.status==='failed'?a.candidate:context.candidate) &&
        (test.status==='failed' || same(o.revision,context.testingRevision)),'browser/human observation identity or candidate stale');
      requireThat(['browser','human'].includes(o!.provenance?.kind) && nonempty(o!.provenance.target) && nonempty(o!.provenance.method) && Number.isSafeInteger(o!.observedAt) && o!.observedAt<=context.now,'observed browser provenance missing');
      requireThat(o!.environment===test.environment && ['passed','failed','blocked'].includes(o!.status),'live and synthetic observations cannot substitute for each other');
      requireThat(Array.isArray(o!.attachments) && o!.attachments.length>0,'actual immutable observation attachments required');
      requireThat(implementers.every(w=>w.instance!==o!.observer.instance && w.context!==o!.observer.context),'observation must be independent of implementation');
      return o!;
    });
    if(test.status==='failed'){
      requireThat(observations.some(e=>e.exitCode!==0) || observed.some(o=>o.status!=='passed'),'failed case needs its actual failed execution');
      requireThat(cases.some(r=>r.retestOf===test.id && r.status==='passed' && (r.category===test.category || r.category==='retest') && r.requirement===test.requirement),'failed check needs an explicit successful retest');continue;
    }
    requireThat(observations.every(e=>e.exitCode===0 && same(e.candidate,context.candidate)),`case ${test.id} has failed or stale checks`);
    requireThat(observations.every(e=>implementers.every(w=>w.instance!==e.worker.instance && w.context!==e.worker.context)),'testing execution must be independent of implementation');
    requireThat(observed.every(o=>o.status==='passed'),'failed/blocked browser observation cannot establish a pass');
    if(test.category==='linux-regression' || test.environment==='linux')requireThat(observations.length>0 && !observed.length && observations.every(e=>e.execution?.platform==='linux'),'Linux regression needs observed Linux execution');
    if(test.environment==='live')requireThat(observations.every(e=>e.execution?.environment==='live'),'live evidence requires a trusted live policy gate; local/mock output cannot substitute');
    if(test.environment==='mock')requireThat(observations.every(e=>e.execution?.environment==='mock'),'mock evidence provenance missing');
    if(test.retestOf){
      const original=cases.find(c=>c.id===test.retestOf);requireThat(original?.status==='failed','retest must reference a retained failed case');
      const failedAt=Math.max(...original!.evidence.map(id=>state.evidence[id]?.finished??Infinity),...(original!.observations??[]).map(id=>(context.testingObservations?.[id] as TestingObservation)?.observedAt??Infinity));
      requireThat(observations.every(e=>e.started>=failedAt) && observed.every(o=>o.observedAt>=failedAt),'retest must execute after the recorded failure');
    }
  }
  requireThat(item.criteria.every(id=>cases.some(c=>c.requirement===id && (c.status==='passed' || c.status==='pending' && c.phase==='post-deploy' && c.environment==='live'))),'every requirement needs executed coverage or explicit post-deploy live pending coverage');
  if(cases.some(c=>c.status==='failed'))requireThat(report!.categories.retest.applicability==='required','failure/retest coverage must remain explicit');
  if(testingProject(state.policy.workspace).fullLinuxRequired){
    const ids=cases.filter(test=>test.status==='passed').flatMap(test=>test.evidence);
    const full=new Set(ids.map(id=>state.evidence[id]).filter(e=>e?.exitCode===0 && e.execution?.platform==='linux' && same(e.candidate,context.candidate))
      .map(e=>e.execution?.fullLinuxGate && fullLinuxGate(e.executable,e.args,state.policy.workspace,commandEnvironment(state.policy))===e.execution.fullLinuxGate?e.execution.fullLinuxGate:null));
    requireThat(['lint','typecheck','test','build'].every(g=>full.has(g as 'lint'|'typecheck'|'test'|'build')),'all full Linux gates are required: unfiltered lint, TypeScript, test suite and Next build on this candidate');
  }
  requireThat(phase!=='post-deploy' || pending.length===0,'post-deploy live testing remains pending');
  return {complete:true,productionComplete:pending.length===0,postDeployPending:pending,pendingRequirements:[...new Set(cases.filter(c=>pending.includes(c.id)).map(c=>c.requirement))],artifact:artifact.id,limitations:[
    'Same-user operator policy and worker identities are attested, not cryptographically authenticated.',
    'Recorded commands and independent review cannot prove research quality or browser semantics without inspecting their outputs.',
  ]};
}
export function assessTestingPhase(state:LoopState,item:string,context:Context,phase:'pre-release'|'post-deploy'='pre-release'):TestingAssessment {
  try{return {...evaluate(state,item,context,phase),problems:[]};}catch(error){return {complete:false,productionComplete:false,postDeployPending:[] as string[],pendingRequirements:[],artifact:null,
    problems:[error instanceof Error?error.message:String(error)],limitations:['Missing or legacy testing records are never retroactively fabricated.']};}
}
export function assertTestingPhase(state:LoopState,item:string,context:Context,phase:'pre-release'|'post-deploy'='pre-release') {
  const result=assessTestingPhase(state,item,context,phase);if(!result.complete)throw new Error(result.problems?.join('; '));return result;
}
