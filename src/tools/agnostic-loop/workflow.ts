import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { canonical, digest } from './json';
import { safePath, requireThat } from './engine';
import type { AcceptedBody, ActionContext, BacklogSelection, DispatchRole, PlanProposal, RoutingConfig, TaskSpec } from './dispatch-types';
import type { LoopState } from './types';
import type { LoopStore } from './store';
import { validateScopeProposal, validateCriteriaProposal, validatePlanProposal } from './routing-validation';
import { fullLinuxGate, testingProject } from './testing-linux';

export const stageRoles: Record<string, DispatchRole> = {scope:'specialist',criteria:'criteria',design:'architect',plan:'planner','test-design':'test-designer',implementation:'implementer','testing-phase':'verifier',verification:'verifier','whole-change-review':'specialist','final-report':'finalizer'};
export function artifactPath(config: RoutingConfig, item: string, kind: string, version: number): string {
  const filename = `${encodeURIComponent(item)}-${encodeURIComponent(kind)}-${version}.json`;
  const result = `${config.grant.artifactDirectory}/${filename}`; safePath(result); return result;
}
export function activityId(item: string, kind: string): string { return `${item}:${kind}`; }
export async function acceptedBodies(store: LoopStore, state: LoopState): Promise<Record<string,AcceptedBody>> {
  const result: Record<string,AcceptedBody> = Object.create(null);
  const current = await store.context(state);
  for (const a of Object.values(state.artifacts)) {
    if (a.acceptedHash !== a.hash || !current.artifacts[a.id]) continue;
    const kind = state.activities[a.activity].kind;
    if (!['scope','criteria','plan'].includes(kind)) continue;
    const value: unknown = JSON.parse((await store.verifiedBlob(path.join(store.directory,'blobs',a.hash),a.hash)).toString('utf8'));
    if (kind === 'scope') result[a.id] = {id:a.id,hash:a.hash,kind,value:validateScopeProposal(value)};
    else if (kind === 'criteria') result[a.id] = {id:a.id,hash:a.hash,kind,value:validateCriteriaProposal(value)};
    else result[a.id] = {id:a.id,hash:a.hash,kind:'plan',value:validatePlanProposal(value)};
  }
  return result;
}
export function checkedPlan(context: ActionContext, item: string): PlanProposal | null {
  const body = Object.values(context.acceptedBodies).find(b => b.kind === 'plan' && b.value.item === item);
  return body?.kind === 'plan' ? body.value : null;
}
export function validatePlanScope(plan: PlanProposal, state: LoopState, config: RoutingConfig): void {
  const item = state.items[plan.item]; requireThat(item,'plan item missing');
  const ids = new Set(plan.waves.map(w => w.id)); requireThat(ids.size === plan.waves.length && ids.size > 0,'plan needs unique nonempty waves');
  const visiting = new Set<string>(), visited = new Set<string>();
  function visit(id:string):void { if (visited.has(id)) return; requireThat(!visiting.has(id),'plan wave cycle'); const wave = plan.waves.find(w => w.id === id); requireThat(wave,'unknown plan wave dependency'); visiting.add(id); wave!.dependencies.forEach(visit); visiting.delete(id); visited.add(id); }
  for (const wave of plan.waves) {
    requireThat(wave.requirements.length && wave.requirements.every(id => item.criteria.includes(id)),'wave requirements outside criteria');
    requireThat(wave.writePaths.every(p => wave.affectedPaths.includes(p)) && wave.affectedPaths.every(p => item.affectedPaths.includes(p)),'wave source scope outside accepted item');
    [...wave.affectedPaths,...wave.writePaths].forEach(safePath);
    requireThat(wave.gateNames.every(g => item.requiredGates.includes(g) && config.grant.gateNames.includes(g)),'wave gates outside configured grant'); visit(wave.id);
  }
}

function taskInstructions(kind: string, purpose: TaskSpec['purpose']): string {
  const base = `Perform ${purpose} for ${kind}. Return the exact structured outcome. Preserve accepted inputs, role independence, source ownership and the substantive review budget.`;
  if(kind==='testing-phase')return `${base} The testing phase is mandatory even when the rest of the workflow is skipped. Follow docs/AGNOSTIC_LOOP_USAGE.md#mandatory-testing-phase and TestingPhaseReport in src/tools/agnostic-loop/testing-phase.ts. Retain all nine category applicability decisions, actual runner/independently reviewed browser observations, failures and retests. Missing access remains an explicit post-deploy pending live case; never relabel synthetic evidence as live or fabricate provider identity.`;
  if (purpose === 'transcription') return base;

  const edgeCard = 'Apply docs/loop/change-stress-testing.md#edge-case-research-and-execution.';
  const edgeCases = ['plan', 'design', 'test-design'].includes(kind)
    ? `${edgeCard} Research failure modes and enumerate bounded combinations. Assign each case an ID, independent oracle, execution method and evidence to capture.`
    : `${edgeCard} Reconcile planned case IDs with executed cases. Record each first outcome, recovery and evidence or an explicit gap.`;
  const alignmentCard = 'docs/loop/web-positioning.md#plan-and-test-alignment';
  const readingAlignment = 'Use logical inline-start for reading text, labels, lists and multiline controls; align their containers to a shared reading edge. Record justified exceptions for comparable numbers, icons and media. Check wrapped text and RTL.';
  if (kind === 'plan') {
    return `${base} ${edgeCases} For layout changes, apply ${alignmentCard}. Identify research-backed shared edges, text baselines, data columns and intentional insets. Name the element pairs and expected alignment after wrapping. ${readingAlignment}`;
  }

  let brief: string;
  if (kind === 'design' || kind === 'test-design') {
    brief = purpose === 'review'
      ? 'Check that the proposed cases exercise the affected entry points and callers and that the source-based expected results can expose a plausible failure.'
      : 'Plan representative inputs, boundary cases and plausible failures for affected callers, dependencies and state. Define independently observable expected results.';
  } else if (kind === 'verification' && purpose !== 'review') {
    brief = 'Run selected cases through the normal entry points. Inspect outputs and side effects against expected invariants. Record first attempts and recovery separately.';
  } else if (kind === 'whole-change-review' || (purpose === 'review' && (kind === 'verification' || kind === 'implementation' || kind.startsWith('implementation-wave:')))) {
    brief = 'Independently check the case coverage and inspect the source and output evidence available at this stage. Challenge coverage against the diff and flag unsupported claims and untested failure modes.';
  } else if (kind === 'final-report') {
    brief = 'Report executed and unverified cases, observed failures, recovery and remaining risks.';
  } else {
    return base;
  }
  const relevantCases = kind === 'final-report' ? '' :
    ' For rendered workflows, map user-task research to the affected view inventory, including conditional states. Verify screenshot identity and loaded content, responsive layout, theme contrast, keyboard focus and selection. Cover relevant loading states, independent jobs, progress semantics, reduced motion and measured timing boundaries. For authentication or shared request dependencies, check access decisions and count repeated no-op reads. Use synthetic cases where live work is unsafe and record gaps and post-fix retests.';
  const alignment = ['test-design', 'verification', 'whole-change-review'].includes(kind)
    ? ` For layout changes, use ${alignmentCard} to check planned element pairs in the rendered workflow. Cover text baselines and shared column edges at wide and narrow widths with wrapped content. Record measured offsets or annotated screenshots. ${readingAlignment}` : '';
  return `${base} For every code change, follow docs/loop/change-stress-testing.md. ${brief} ${edgeCases}${relevantCases}${alignment} Keep live services and spending within existing authorization and report any unverified cases.`;
}

export function taskFor(state:LoopState, context:ActionContext, kind:string, purpose:TaskSpec['purpose']='author', wave:string|null=null): TaskSpec {
  const item = state.items[context.selection.id], activity = activityId(item.id,kind), a = state.activities[activity];
  const versions = Object.values(state.artifacts).filter(x => x.activity === activity);
  const version = versions.length ? Math.max(...versions.map(x => x.version)) + (purpose === 'review' ? 0 : 1) : 1;
  const id = `${activity}:v${version}`;
  const artifactIds = purpose === 'review' || purpose === 'transcription' ? [] : [id];
  const files = artifactIds.map(() => artifactPath(context.config,item.id,kind,version));
  const inputs: Record<string,string> = Object.create(null);
  for (const artifact of Object.values(state.artifacts)) if (artifact.acceptedHash === artifact.hash && state.activities[artifact.activity].item === item.id && artifact.activity !== activity) inputs[artifact.id] = artifact.hash;
  const plan = checkedPlan(context,item.id), build = wave ? plan?.waves.find(w => w.id === wave) : null;
  const sourceAffected = purpose === 'review' || purpose === 'transcription' ? [] : build?.affectedPaths ?? [];
  const sourceWrites = purpose === 'review' || purpose === 'transcription' ? [] : build?.writePaths ?? [];
  const gateNames = purpose === 'review' ? [] : kind === 'verification' || kind === 'testing-phase' || kind === 'final-report' ? item.requiredGates : build?.gateNames ?? [];
  const selectedGates=[...gateNames];
  if(kind==='testing-phase' && purpose!=='review' && testingProject(state.policy.workspace).fullLinuxRequired){
    const classify=(name:string)=>{const gate=state.policy.gates[name];return gate && fullLinuxGate(gate.executable,gate.args,state.policy.workspace);};
    const covered=new Set(selectedGates.map(classify));
    for(const name of context.config.grant.gateNames){const classification=classify(name);if(classification && !covered.has(classification)){selectedGates.push(name);covered.add(classification);}}
  }
  return { id:`${activity}:${purpose}:${version}:round${a?.rounds ?? 0}`,item:item.id,activity,kind,role:purpose === 'review' ? 'checker' : purpose === 'transcription' ? 'transcriber' : kind.startsWith('implementation-wave:') ? 'implementer' : stageRoles[kind] ?? 'specialist',purpose,requirementIds:build?.requirements ?? item.criteria,acceptedInputs:inputs,affectedPaths:[...sourceAffected,...files],writePaths:[...sourceWrites,...files],resources:[...new Set(['dispatch-workspace',...selectedGates.flatMap(g => state.policy.gates[g]?.resources ?? [])])],artifactIds,gateNames:selectedGates,wave,instructions:taskInstructions(kind, purpose) };
}
export async function verifySelection(selection:BacklogSelection):Promise<void> {
  requireThat(digest(await readFile(selection.sourcePath)) === selection.sourceHash,'selection source changed');
}
export function actionKey(value:unknown,config:RoutingConfig):string { return digest(canonical({value,configHash:digest(canonical(config))})); }
